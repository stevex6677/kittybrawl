import { KitchenModel } from './kitchenItems3d';
import * as THREE from 'three';
import { findLickContact, lickBeat, SkinSurface, type LickBeat, type LickQuery } from './allyLick';
import { BackFit, restSkin, type RestSkin } from './backFit';
import { CatCoat } from './catCoat';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
  BUNNY_KICK,
  HAIRBALL_HEAVE_TIMES,
  HAIRBALL_STORM,
  heaterPlaceBeats,
  hissBeats,
  SCARE_PEE,
  yowlBeats,
} from '../skills';
import { BunnyKickPhase } from '../types';
import type { PaddleMode } from '../waterpark';
import { BoneClipLayer } from './clipLayer';
import { ChainFollow, PoseInertia } from './poseInertia';
import { ScratcherProp } from './scratcherProp';

export type LegKey = 'FL' | 'FR' | 'HL' | 'HR';

export interface QuadrupedLegDef {
  key: LegKey;
  front: boolean;
  /** -1 = cat's left (-Z), +1 = cat's right (+Z) */
  side: -1 | 1;
  /**
   * Front: [scapula, shoulder, elbow, wrist, toe] (or 4-bone [scapula, shoulder, elbow, wrist] with `virtualTipOffset`,
   * or 4-bone [shoulder, elbow, wrist, toe]).
   * Hind: [hip, knee, hock, toe] (or 3-bone [hip, knee, hock] with `virtualTipOffset`).
   */
  chain: readonly string[];
  /**
   * Optional model-space offset from the last bone (`c`) to synthesize a leaf toe marker
   * when an auto-rigged limb omits its terminal toe bone (e.g., 3-bone hind chain).
   */
  virtualTipOffset?: readonly [number, number, number];
  /** Gait phase offsets (cycles) for [walk, trot, gallop]. */
  offsets: readonly [number, number, number];
  /** Optional multiplier on sit-pose ankle/hock flex (use <1 when a 3-bone hind chain ends at the knee). */
  sitFlexScale?: number;
}

export interface QuadrupedSitUpright {
  /** Half spacing between the two front paws, measured from the chest midline (model units). */
  frontPawHalfGap: number;
  /** Front paws land this far ahead of the shoulder joint, so the front legs stand straight (default 0.04). */
  frontPawAhead?: number;
  /** Forward travel of the hind paws while sitting (model units; the default sit uses 0.095). */
  hindForward: number;
  /**
   * Optional gap from the front edge of the front paws back to the front edge of the hind paws
   * (model units), measured on the skin. A sitting cat's hind paws stand right beside her front
   * ones. Replaces `hindForward`, and also lines up the left and right paw of each pair.
   */
  hindBehind?: number;
  /**
   * Optional center line of the seat (model units, + = her right) for a lopsided auto-rig: both paw
   * pairs are then placed evenly either side of it by the middle of their skin, not by their bones.
   */
  seatMidZ?: number;
  /** Half spacing between the hind paws (model units). Needs `seatMidZ`; default: the modeled stance. */
  hindPawHalfGap?: number;
  /** Optional outward turn of the knees while sitting (0 = straight ahead), for round haunches. */
  kneeOut?: number;
  /** Optional downward swing of the shoulder blades while sitting (radians, default 0.72). */
  scapDrop?: number;
  /**
   * Optional forward curl of the lumbar spine while sitting (radians, default 0). A sitting cat's
   * back is curved, not a straight plank tipped back about the hips: curling it brings the chest
   * and head forward over the front paws instead of leaving a puffed-out chest with the head
   * thrown back.
   */
  spineCurl?: number;
  /** Optional head lowering while sitting (radians, default 0), countering the idle chin-up. */
  headDown?: number;
  /** Radius of the tail's floor wrap around the hip midpoint (model units). */
  tailRadius: number;
  /** Height of the tail's center line above the floor (about the tail's own radius). */
  tailFloorY: number;
  /** Optional forward shift of the wrap center from the hip midpoint (default 0.05). */
  tailCenterX?: number;
  /**
   * Optional angle (degrees, default 40) where the tail first touches the floor, measured from
   * straight behind the hips toward the curl side. Larger values drop the tail diagonally to the
   * side so a short tail still reaches around to the front paws.
   */
  tailStartDeg?: number;
}

/**
 * Seated Hairball Storm. The cast sits the cat down (see `cat3d.ts`), and the heave plays as a
 * hunched sit: body leaning forward, back rounded, neck stretched out low, head pushed forward.
 */
export interface QuadrupedVomitSit {
  /**
   * Forward (nose-down) lean of the sitting body (rad, default 0). Keep it small: lowering the
   * shoulders past what the straight-arm sit fit absorbs folds the front elbows.
   */
  lean?: number;
  /** Extra forward curl of the lumbar spine (rad, default 0); lowers the shoulders like `lean`. */
  hunch?: number;
  /** Pitch of the head bone's parent (the neck root); negative tips the neck forward and down (rad, default -1.4). */
  neckPitch?: number;
  /**
   * The head bone's offset from its parent is scaled by `1 + reach` (default 1.6), so the neck
   * stretches and the head pushes forward. Each heave stretches it a little further.
   */
  reach?: number;
  /**
   * Nose tilt on top of gaze stabilization; the head already undoes `neckPitch` (rad, default
   * -0.2, negative is nose down).
   */
  headPitch?: number;
}

/**
 * Keyframed clips baked into the GLB (see `clipLayer.ts`), layered over the procedural pose:
 * a seated idle loop, distance-locked locomotion loops and a paw swat per side.
 */
export interface QuadrupedClipSet {
  /** Looping seated idle, blended in by the sit amount. */
  sit?: string;
  /** Optional stand-to-sit clip, scrubbed in either direction by the sit amount. */
  sitDown?: string;
  /**
   * Locomotion loops in ascending speed. `stride` is the ground distance one cycle covers and `speed`
   * the speed it was authored at (model units, model units / s). Playback advances by distance
   * travelled / stride, so planted paws never skate.
   */
  gaits?: readonly { name: string; stride: number; speed: number }[];
  /** Paw swats (cat's left = -Z / right = +Z front paw), scrubbed by the 0.36 s scratch progress. */
  swat?: { left: string; right: string };
}

export interface QuadrupedBoneMap {
  root: string;
  spine0: string;
  spine1: string;
  neck: string;
  head: string;
  nose: string;
  /** Optional individual ear bones (left = -Z, right = +Z) for expressive airplane-ear flattening */
  earL?: string;
  earR?: string;
  /** Tail chain from base toward tip (at least 1 bone; up to 5 animated segments). */
  tail: readonly string[];
}

export interface QuadrupedFaceRoundConfig {
  /** Model-space center of the skull sphere `(centerX, centerY, 0)`. */
  centerX: number;
  centerY: number;
  /** Slanted neck cutoff Y at back of skull (`x ≈ 0.22`) and under chin (`x ≈ 0.45`). */
  neckYBack: number;
  neckYFront: number;
  /** Upper Y fade-out so ear tips stay crisp and unstretched. */
  earFadeY0: number;
  earFadeY1: number;
  /** Whole-head depth scale along X around `centerX` (e.g. 1.24 turns a flat head into a sphere). */
  headScaleX: number;
  /** Subtle head width scale along Z (e.g. 0.93 trims wide flat cheeks into a round silhouette). */
  headScaleZ: number;
  /** Front-hemisphere spherical cap radii (Y, Z). */
  radiusY: number;
  radiusZ: number;
  /** Broad spherical dome bulge (+X) across forehead/eyes/bridge. */
  domeForward: number;
  /** Outer cheek/temple pullback (-X) to round the front-to-side corners. */
  cheekPullback: number;
  /** Muzzle center Y, forward/back offset, and radius so the nose blends softly with the round dome. */
  muzzleY: number;
  muzzleOffset: number;
  muzzleRadius: number;
}

export interface QuadrupedGlbProfile {
  id: string;
  /** Path relative to Vite BASE_URL, e.g. 'models/milky.glb'. */
  modelFile: string;
  /** Scale inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31). */
  localScale: number;
  /** poseRoot Y-lift (in poseRoot-local units) when rolled 90 degrees onto flank during KO. */
  koLift: number;
  /** Optional Y rotation (radians) to align the GLB's forward direction with +X. */
  rotY?: number;
  /** Optional Z translation (model units) applied in rest pose to center an off-axis GLB on Z = 0. */
  offsetZ?: number;
  /**
   * Optional rest-pose yaw correction (radians about +Y, + turns toward -Z / cat's left)
   * applied once to `bones.head` on template init to straighten a baked head turn in the GLB.
   */
  headRestYaw?: number;
  /**
   * Fraction (0..1, default 0) of `headRestYaw` applied to `bones.neck` instead of the head, when
   * they are different bones. Spreading a large correction over both joints avoids a visible
   * "collar" seam where the fully-weighted skull mesh meets the neck.
   */
  headRestYawNeckShare?: number;
  /**
   * Optional torso lengthening for a long, lithe body. `bones` lists the spine from the pelvis to
   * the chest bridge (parent first; not the root). Their rest positions are spread along X by
   * `scale` about their midpoint, so the hind legs and tail move back with the pelvis, the front
   * legs and head move forward with the chest, and only the waist skin stretches. Applied while
   * standing and moving; it eases back to the modeled length as the cat sits down or is knocked
   * out, since a sitting cat's back is curled up anyway.
   */
  torsoStretch?: { bones: readonly string[]; scale: number };
  /** Linear RGB multiplier on albedo texture to match the bright diorama lighting. */
  albedoLift?: readonly [number, number, number];
  /** Optional roughness override (default 0.82). */
  roughness?: number;
  /** Retain authored roughness differences between matte fur and glossy eyes. */
  useRoughnessMap?: boolean;
  /** Optional normalScale override (default 0.55). */
  normalScale?: number;
  /**
   * Disable mipmaps on albedo & normal maps (uses LinearFilter). Prevents cross-island UV
   * gutter bleeding (e.g. bright cream seams showing across dark brown fur on Smart Mesh atlases).
   */
  disableMipmaps?: boolean;
  /** Optional smooth 3D head/face dome rounding applied once to the template mesh. */
  faceRound?: QuadrupedFaceRoundConfig;
  /**
   * Optional skin-weight sanitizer for auto-rigged meshes where a bone accidentally captures
   * distant vertices on another body part (e.g. tail tip capturing an ear edge). Zeros out
   * that bone's weight beyond `maxDistance` (model units) in rest pose and renormalizes.
   */
  stripRemoteBoneWeights?: readonly { bone: string; maxDistance: number }[];
  /**
   * Optional sit front-leg reach elongation factor (default 0.17). Ignored with `sitUpright`,
   * which fits the arm length so the front legs stand straight.
   */
  sitFrontReach?: number;
  /** Optional vertical hip drop in model units while sitting upright (default 0.255). */
  sitDrop?: number;
  /**
   * Optional nose-up body pitch (radians) about the hips while sitting (default 0.86). Lower it
   * when the shoulders end up higher than the front legs can reach and the front paws float.
   */
  sitPitch?: number;
  /** Resting pitch offsets in radians, from tail base to tip in bones.tail order. */
  idleTailPitch?: readonly number[];
  /**
   * Optional lift (model units, default 0) of the hind paw targets while sitting. A sitting cat's
   * hind feet lie flat, so raise this when the foot/heel mesh sinks into the floor (or use a
   * negative value when the hind paws hover above it).
   */
  sitHindLift?: number;
  /**
   * Opt-in natural upright sit, like a real cat sitting tall: front paws drawn together under
   * the chest, hind paws tucked forward beside them under the haunches, and the tail laid on
   * the floor, wrapped around the haunch toward the front paws.
   */
  sitUpright?: QuadrupedSitUpright;
  /** Optional hunched seated pose for the Hairball Storm (otherwise the heave is played standing). */
  vomitSit?: QuadrupedVomitSit;
  /** Optional model-space Y of the locomotion rocking pivot (default 0.34). */
  bodyPivotY?: number;
  /**
   * Optional body drop (model units, default 0.09) while Coco's Bunny Kick has her rolled onto her
   * side/back, so the rolled torso rests on the floor. Larger for rigs with a high `bodyPivotY`.
   */
  bunnyRollDrop?: number;
  /** Optional KO torso-center drop in model units (default 0.3). */
  koPivotDrop?: number;
  /** Optional drop (model units) onto the floor when curled up asleep; measured from the belly by default. */
  sleepDrop?: number;
  /** Optional model-space X for the dorsal back accessory anchor (e.g. Healing Pack). */
  backAnchorX?: number;
  /**
   * Optional places where the Healing Pack's front and rear strap cross the spine, in
   * poseRoot-local units from the middle of the bag (default 3.4 and -3.2).
   */
  packStrapX?: readonly [number, number];
  /** Optional model-space offset from `bones.nose` to the interior muzzle/mouth anchor. */
  noseOffset?: readonly [number, number, number];
  /** Optional keyframed clips in the GLB that take over sitting, locomotion and the claw swipe. */
  clips?: QuadrupedClipSet;
  bones: QuadrupedBoneMap;
  legDefs: readonly QuadrupedLegDef[];
}

const UNIT_SCALE = new THREE.Vector3(1, 1, 1);

// -----------------------------------------------------------------------------
// Gait tuning (model units, 1.0 = nose-to-tail-tip)
// -----------------------------------------------------------------------------
/** Fraction of each cycle a paw is planted, for [walk, trot, gallop]. */
const GAIT_DUTY: readonly [number, number, number] = [0.62, 0.45, 0.27];
/** Peak paw lift during swing, for [walk, trot, gallop]. */
const GAIT_LIFT_FRONT: readonly [number, number, number] = [0.034, 0.05, 0.062];
const GAIT_LIFT_HIND: readonly [number, number, number] = [0.03, 0.045, 0.056];
/** Max extra front-arm stretch (fraction) used only when a sitting front paw can't reach the floor. */
const SIT_FRONT_REACH_TOPUP = 0.08;
/** Longest stance sweep a leg can cover without over-extending. */
const MAX_STANCE_SWEEP = 0.26;
/** Walk -> trot and trot -> gallop blend windows (model units / s). */
const TROT_BLEND: readonly [number, number] = [0.55, 1.1];
const GALLOP_BLEND: readonly [number, number] = [1.7, 2.5];

/**
 * Vine-ladder climbing (model units). A cat goes up a ladder in a slow bound: the front paws reach
 * up one after the other and hook over a rung two rungs higher, then the hind paws gather up
 * together under the belly (back rounding) and push off, which drives the body up the ladder.
 */
const CLIMB = {
  /** Hip -> shoulder line above horizontal (nearly upright, parallel to the ladder). */
  bodyAngle: 1.45,
  /** Hip pivot behind the rung axis, so the belly hugs the rungs without poking through. */
  hug: 0.24,
  /** Hip pivot height above the rig origin, as a fraction of the hind leg length. */
  hipHeight: 0.85,
  /** Body surge amplitude: lags while the front paws reach, shoots up on the hind push. */
  surge: 0.03,
  /** Fraction of each cycle a paw holds its rung. */
  duty: 0.6,
  /** Front paws' mid-hold height above the shoulders, as a fraction of the arm length. */
  frontReach: 0.68,
  /** Hind paws' mid-hold depth below the hips, as a fraction of the hind leg length. */
  hindDrop: 0.6,
  /** How far a paw swings back off the ladder to clear the rung in between. */
  pull: 0.085,
  /** Shoulders never rise further than this above the deck: the body tips over the lip instead. */
  deckClear: 0.14,
  /** Belly line kept this far above the deck's front corner while hauling over it. */
  lipClear: 0.13,
  /** Deck front edge beyond the rung axis (world units). */
  lipAhead: 6.5,
  /** Max extra limb stretch when a rung is just out of reach. */
  reachTopup: 0.12,
} as const;
/** Cycle offsets (swing starts at cycle phase `duty - offset`): left reach, right reach, hind pair. */
const CLIMB_OFFSETS: Readonly<Record<LegKey, number>> = { FL: 0.6, FR: 0.4, HL: 0.05, HR: 0 };

/** Stride frequency (Hz) of each gait at model speed `v` (model units / s). */
function gaitFrequency(v: number, wTrot: number, wGallop: number): number {
  const fWalk = 1.25 + 0.9 * v;
  const fTrot = 1.7 + 0.7 * v;
  const fGallop = 2.3 + 0.48 * v;
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(fWalk, fTrot, wTrot), fGallop, wGallop);
}

/**
 * Relative weights of speed-sorted gait clips at model speed `v`: each pair cross-fades over the stretch
 * from 15% to 55% of the way between their authored speeds.
 */
function gaitClipWeights(gaits: readonly { speed: number }[], v: number): number[] {
  const w = gaits.map(() => 0);
  let i = 0;
  while (i < gaits.length - 1 && v > gaits[i].speed + 0.55 * (gaits[i + 1].speed - gaits[i].speed)) i++;
  if (i === gaits.length - 1) {
    w[i] = 1;
    return w;
  }
  const a = gaits[i].speed;
  const b = gaits[i + 1].speed;
  const k = smoothstep(a + 0.15 * (b - a), a + 0.55 * (b - a), v);
  w[i] = 1 - k;
  w[i + 1] = k;
  return w;
}

function blend3(v: readonly [number, number, number], wTrot: number, wGallop: number): number {
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(v[0], v[1], wTrot), v[2], wGallop);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function computeFaceRoundDelta(
  x: number,
  y: number,
  z: number,
  cfg: QuadrupedFaceRoundConfig,
  out: THREE.Vector3
): boolean {
  // Smooth whole-head mask above the slanted neck/chin plane and ahead of the shoulders
  const tNeck = THREE.MathUtils.clamp((x - 0.22) / 0.23, 0, 1);
  const neckCut = THREE.MathUtils.lerp(cfg.neckYBack, cfg.neckYFront, tNeck);
  const wNeck = smoothstep(neckCut - 0.03, neckCut + 0.055, y);
  if (wNeck <= 1e-5) {
    out.set(0, 0, 0);
    return false;
  }
  const wBack = smoothstep(0.18, 0.25, x);
  if (wBack <= 1e-5) {
    out.set(0, 0, 0);
    return false;
  }
  const wEar = 1 - smoothstep(cfg.earFadeY0, cfg.earFadeY1, y);
  const wHead = wNeck * wBack * (0.25 + 0.75 * wEar);

  // 1. Whole-head depth expansion (+X/-X around skull center) + subtle cheek slimming (Z)
  let dx = wHead * (x - cfg.centerX) * (cfg.headScaleX - 1);
  const dz = wHead * z * (cfg.headScaleZ - 1);

  // 2. Front-hemisphere spherical cap rounding (turns a flat front face plane into a round dome)
  const wFront = wNeck * wEar * smoothstep(cfg.centerX - 0.02, cfg.centerX + 0.08, x);
  if (wFront > 1e-5) {
    const ny = (y - cfg.centerY) / cfg.radiusY;
    const nz = z / cfg.radiusZ;
    const r2 = ny * ny + nz * nz;
    const sphere = r2 < 1 ? Math.pow(1 - r2, 0.55) : 0;
    const cheekWrap =
      smoothstep(0.42, 0.95, Math.abs(nz)) * Math.exp(-ny * ny * 1.0);

    const my = (y - cfg.muzzleY) / cfg.muzzleRadius;
    const mz = z / (cfg.muzzleRadius * 1.15);
    const muzzle = Math.exp(-(my * my + mz * mz) * 1.4);

    dx +=
      wFront *
      (cfg.domeForward * sphere -
        cfg.cheekPullback * cheekWrap +
        cfg.muzzleOffset * muzzle);
  }

  out.set(dx, 0, dz);
  return Math.abs(dx) > 1e-6 || Math.abs(dz) > 1e-6;
}

/**
 * Strips stray skin weights from vertices located farther than `maxDistance` from a bone
 * in rest pose (e.g. an auto-rig tail tip accidentally grabbing ear vertices) and renormalizes
 * each affected vertex's remaining influences. Runs once per shared template geometry.
 */
function stripRemoteBoneWeightsOnMesh(
  mesh: THREE.Mesh,
  rules: readonly { bone: string; maxDistance: number }[]
): void {
  const skinned = mesh as THREE.SkinnedMesh;
  if (!skinned.isSkinnedMesh || !skinned.skeleton) return;
  const geo = skinned.geometry;
  if (geo.userData.__remoteWeightsStripped) return;
  geo.userData.__remoteWeightsStripped = true;

  const posAttr = geo.attributes.position;
  const skinIdx = geo.attributes.skinIndex;
  const srcW = geo.attributes.skinWeight;
  if (!posAttr || !skinIdx || !srcW) return;

  const bones = skinned.skeleton.bones;
  const boneWorldPos = bones.map((b) => b.getWorldPosition(new THREE.Vector3()));
  const excludedBones = new Set<number>();
  const checks: { boneIndex: number; pos: THREE.Vector3; maxDistSq: number }[] = [];
  for (const r of rules) {
    const bi = bones.findIndex((b) => b.name === r.bone);
    if (bi >= 0) {
      excludedBones.add(bi);
      checks.push({
        boneIndex: bi,
        pos: boneWorldPos[bi],
        maxDistSq: r.maxDistance * r.maxDistance,
      });
    }
  }
  if (checks.length === 0) return;

  // Ensure skinIndex & skinWeight are writable BufferAttributes (Meshopt GLBs often quantize weights)
  let indexAttr: THREE.BufferAttribute;
  if (skinIdx instanceof THREE.BufferAttribute && !skinIdx.normalized) {
    indexAttr = skinIdx;
  } else {
    const arr = new Uint16Array(skinIdx.count * 4);
    for (let i = 0; i < skinIdx.count; i++) {
      arr[i * 4] = skinIdx.getX(i);
      arr[i * 4 + 1] = skinIdx.getY(i);
      arr[i * 4 + 2] = skinIdx.getZ(i);
      arr[i * 4 + 3] = skinIdx.getW(i);
    }
    indexAttr = new THREE.BufferAttribute(arr, 4);
    geo.setAttribute('skinIndex', indexAttr);
  }

  let weightAttr: THREE.BufferAttribute;
  if (
    srcW instanceof THREE.BufferAttribute &&
    srcW.array instanceof Float32Array &&
    !srcW.normalized
  ) {
    weightAttr = srcW;
  } else {
    const arr = new Float32Array(srcW.count * 4);
    for (let i = 0; i < srcW.count; i++) {
      arr[i * 4] = srcW.getX(i);
      arr[i * 4 + 1] = srcW.getY(i);
      arr[i * 4 + 2] = srcW.getZ(i);
      arr[i * 4 + 3] = srcW.getW(i);
    }
    weightAttr = new THREE.BufferAttribute(arr, 4);
    geo.setAttribute('skinWeight', weightAttr);
  }

  const v = new THREE.Vector3();
  const ws = [0, 0, 0, 0];
  let modified = false;
  let indexModified = false;
  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(skinned.matrixWorld);
    let dirty = false;
    for (let k = 0; k < 4; k++) {
      ws[k] = weightAttr.getComponent(i, k);
    }
    for (const c of checks) {
      if (v.distanceToSquared(c.pos) <= c.maxDistSq) continue;
      for (let k = 0; k < 4; k++) {
        if (indexAttr.getComponent(i, k) === c.boneIndex && ws[k] > 0) {
          ws[k] = 0;
          dirty = true;
        }
      }
    }
    if (!dirty) continue;
    const sum = ws[0] + ws[1] + ws[2] + ws[3];
    if (sum > 1e-6) {
      const inv = 1 / sum;
      weightAttr.setXYZW(i, ws[0] * inv, ws[1] * inv, ws[2] * inv, ws[3] * inv);
      modified = true;
    } else {
      // Orphaned vertex (100% bound to the excluded bone): bind to nearest valid rest-pose bone
      let bestBone = -1;
      let bestD2 = Infinity;
      for (let bi = 0; bi < bones.length; bi++) {
        if (excludedBones.has(bi)) continue;
        const d2 = v.distanceToSquared(boneWorldPos[bi]);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestBone = bi;
        }
      }
      if (bestBone >= 0) {
        indexAttr.setXYZW(i, bestBone, 0, 0, 0);
        weightAttr.setXYZW(i, 1, 0, 0, 0);
        indexModified = true;
        modified = true;
      }
    }
  }
  if (modified) {
    weightAttr.needsUpdate = true;
  }
  if (indexModified) {
    indexAttr.needsUpdate = true;
  }
}

/**
 * Smoothly rounds a flat front-facing cat head into a plump 3D sphere in rest pose
 * and recomputes welded smooth vertex normals across UV-seam duplicates.
 */
function applyFaceRoundingToMesh(
  mesh: THREE.Mesh,
  cfg: QuadrupedFaceRoundConfig
): void {
  const geo = mesh.geometry;
  if (geo.userData.__faceRounded) return;
  geo.userData.__faceRounded = true;

  const srcPos = geo.attributes.position as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined;
  if (!srcPos) return;

  // Ensure position is a writable non-normalized Float32 BufferAttribute
  let posAttr: THREE.BufferAttribute;
  if (
    srcPos instanceof THREE.BufferAttribute &&
    srcPos.array instanceof Float32Array &&
    !srcPos.normalized
  ) {
    posAttr = srcPos;
  } else {
    const arr = new Float32Array(srcPos.count * 3);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < srcPos.count; i++) {
      tmp.fromBufferAttribute(srcPos, i);
      arr[i * 3] = tmp.x;
      arr[i * 3 + 1] = tmp.y;
      arr[i * 3 + 2] = tmp.z;
    }
    posAttr = new THREE.BufferAttribute(arr, 3);
    geo.setAttribute('position', posAttr);
  }

  const toModel = mesh.matrixWorld;
  const toLocal = toModel.clone().invert();
  const v = new THREE.Vector3();
  const delta = new THREE.Vector3();
  const touched = new Uint8Array(posAttr.count);
  let anyTouched = false;

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(toModel);
    if (computeFaceRoundDelta(v.x, v.y, v.z, cfg, delta)) {
      v.add(delta);
      v.applyMatrix4(toLocal);
      posAttr.setXYZ(i, v.x, v.y, v.z);
      touched[i] = 1;
      anyTouched = true;
    }
  }
  if (!anyTouched) return;
  posAttr.needsUpdate = true;

  // Recompute welded smooth normals for touched vertices (unpacking quantized/interleaved normals to Float32)
  const srcNorm = geo.attributes.normal as
    | THREE.BufferAttribute
    | THREE.InterleavedBufferAttribute
    | undefined;
  const index = geo.index;
  if (srcNorm && index) {
    let normAttr: THREE.BufferAttribute;
    if (
      srcNorm instanceof THREE.BufferAttribute &&
      srcNorm.array instanceof Float32Array &&
      !srcNorm.normalized
    ) {
      normAttr = srcNorm;
    } else {
      const nArr = new Float32Array(srcNorm.count * 3);
      const tmp = new THREE.Vector3();
      for (let i = 0; i < srcNorm.count; i++) {
        tmp.fromBufferAttribute(srcNorm, i).normalize();
        nArr[i * 3] = tmp.x;
        nArr[i * 3 + 1] = tmp.y;
        nArr[i * 3 + 2] = tmp.z;
      }
      normAttr = new THREE.BufferAttribute(nArr, 3);
      geo.setAttribute('normal', normAttr);
    }

    const accum = new Map<string, [number, number, number]>();
    const keys = new Array<string>(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      if (!touched[i]) continue;
      const k = `${Math.round(posAttr.getX(i) * 10000)},${Math.round(
        posAttr.getY(i) * 10000
      )},${Math.round(posAttr.getZ(i) * 10000)}`;
      keys[i] = k;
      if (!accum.has(k)) accum.set(k, [0, 0, 0]);
    }

    const pA = new THREE.Vector3();
    const pB = new THREE.Vector3();
    const pC = new THREE.Vector3();
    const ab = new THREE.Vector3();
    const ac = new THREE.Vector3();
    const fn = new THREE.Vector3();

    for (let t = 0; t < index.count; t += 3) {
      const a = index.getX(t);
      const b = index.getX(t + 1);
      const c = index.getX(t + 2);
      if (!touched[a] && !touched[b] && !touched[c]) continue;
      pA.fromBufferAttribute(posAttr, a);
      pB.fromBufferAttribute(posAttr, b);
      pC.fromBufferAttribute(posAttr, c);
      ab.subVectors(pB, pA);
      ac.subVectors(pC, pA);
      fn.crossVectors(ab, ac);
      for (const idx of [a, b, c]) {
        if (!touched[idx]) continue;
        const acc = accum.get(keys[idx]);
        if (acc) {
          acc[0] += fn.x;
          acc[1] += fn.y;
          acc[2] += fn.z;
        }
      }
    }

    for (let i = 0; i < posAttr.count; i++) {
      if (!touched[i]) continue;
      const acc = accum.get(keys[i]);
      if (!acc) continue;
      const len = Math.hypot(acc[0], acc[1], acc[2]);
      if (len > 1e-8) {
        normAttr.setXYZ(i, acc[0] / len, acc[1] / len, acc[2] / len);
      }
    }
    normAttr.needsUpdate = true;
  }
}

/** Eased piecewise interpolation of `vals` over ascending `keys` (clamped at both ends). */
/** Every heave of the Hairball Storm, including the final mega heave */
const VOMIT_EVENTS: readonly number[] = [...HAIRBALL_HEAVE_TIMES, HAIRBALL_STORM.megaHeave];

/** Smooth bump centred on `c` with half-width `w` */
function bump(t: number, c: number, w: number): number {
  const d = Math.abs(t - c) / w;
  return d >= 1 ? 0 : 0.5 + 0.5 * Math.cos(d * Math.PI);
}

/**
 * Body beats of a cat bringing up a hairball, from the skill timer:
 * hunch and gulp, then rhythmic heaves (back humps up, then the neck thrusts forward/down with the
 * mouth open), a deeper wind-up for the final big one, then a smug head shake and lip lick.
 */
export interface VomitBeats {
  /** 0..1 back hump (builds before each heave, releases on the thrust) */
  arch: number;
  /** 0..1 neck thrust with open mouth (snaps on the heave, decays quickly) */
  thrust: number;
  /** 0..1 warning-phase gulps */
  gulp: number;
  /** 0..1 lip lick (warning gulps and after the finale) */
  lick: number;
  /** -1..1 head shake after the finale */
  shake: number;
  /** True while the final mega heave dominates */
  mega: boolean;
}

export function vomitBeats(t: number): VomitBeats {
  const H = HAIRBALL_STORM;
  const out: VomitBeats = { arch: 0, thrust: 0, gulp: 0, lick: 0, shake: 0, mega: false };
  if (t < H.warnEnd) {
    out.arch = 0.55 * smoothstep(0, 0.3, t) + 0.35 * smoothstep(0.32, H.warnEnd, t);
    out.gulp = bump(t, 0.2, 0.08) + bump(t, 0.4, 0.08);
    out.lick = bump(t, 0.1, 0.07);
    return out;
  }
  let i = 0;
  while (i + 1 < VOMIT_EVENTS.length && t >= VOMIT_EVENTS[i + 1]) i++;
  const prev = VOMIT_EVENTS[i];
  const age = t - prev;
  const isMegaPrev = i === VOMIT_EVENTS.length - 1;
  const next = isMegaPrev ? Infinity : VOMIT_EVENTS[i + 1];
  const nextIsMega = i + 1 === VOMIT_EVENTS.length - 1;
  const thrustRaw = age < 0.06 ? smoothstep(0, 0.06, age) : Math.exp(-(age - 0.06) / (isMegaPrev ? 0.16 : 0.09));
  // Wind-up for the next heave: the back humps up over the second half of the gap
  const gap = next - prev;
  const wind = Number.isFinite(gap) ? smoothstep(gap * 0.35, gap, age) * (nextIsMega ? 1.45 : 1) : 0;
  out.thrust = thrustRaw * (isMegaPrev ? 1.35 : 1);
  out.arch = Math.max(0, 0.5 + 0.5 * wind - 0.75 * thrustRaw);
  out.mega = isMegaPrev || nextIsMega;
  if (isMegaPrev) {
    // Smug recovery: settle, shake the head, lick the lips
    const rec = smoothstep(0.15, 0.4, age);
    out.arch *= 1 - rec;
    const sh = THREE.MathUtils.clamp((age - 0.28) / 0.22, 0, 1);
    out.shake = sh > 0 && sh < 1 ? Math.sin(sh * Math.PI * 5) * Math.sin(sh * Math.PI) : 0;
    out.lick = bump(age, 0.2, 0.08);
  }
  return out;
}

/**
 * Maki's scared-pee beats over the seconds since the scare (see SCARE_PEE in skills.ts):
 * a Halloween-cat startle (arched back, stiff legs, bottle-brush tail), then a deep squat with
 * the tail straight up and quivering, then the classic backward "bury it" hind-paw kicks.
 */
export interface PeeBeats {
  /** 0..1 startle jolt: back arched, legs stiff, tail shooting up */
  startle: number;
  /** 0..1 hind-leg squat while the stream runs */
  squat: number;
  /** 0..1 hind-paw scratch-back kicks after peeing */
  kick: number;
}

export function peeBeats(t: number): PeeBeats {
  const P = SCARE_PEE;
  if (t >= P.poseDuration) return { startle: 0, squat: 0, kick: 0 };
  const startle =
    t < P.startleEnd ? smoothstep(0, 0.05, t) : 1 - smoothstep(P.startleEnd, P.startleEnd + 0.2, t);
  const squat = smoothstep(P.startleEnd - 0.04, P.startleEnd + 0.14, t) * (1 - smoothstep(P.streamEnd, P.streamEnd + 0.22, t));
  const k = THREE.MathUtils.clamp((t - P.streamEnd) / (P.poseDuration - P.streamEnd), 0, 1);
  const kick = k > 0 && k < 1 ? Math.pow(Math.sin(k * Math.PI * 3), 2) * Math.sin(k * Math.PI) : 0;
  return { startle, squat, kick };
}

/** 1 = still rolled on her back, 0 = back on all fours, `t` seconds into Coco's recovery. */
function bunnyUnroll(t: number): number {
  return 1 - smoothstep(0, 0.62, THREE.MathUtils.clamp(t / BUNNY_KICK.recoverDur, 0, 1));
}
/** Rolled back far enough for the paws to be planted on the floor again. */
const BUNNY_PLANT_AT = 0.45;

function keyed(u: number, keys: readonly number[], vals: readonly number[]): number {
  if (u <= keys[0]) return vals[0];
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i]) {
      return THREE.MathUtils.lerp(vals[i - 1], vals[i], smoothstep(keys[i - 1], keys[i], u));
    }
  }
  return vals[vals.length - 1];
}

/**
 * Flight keyframes over normalized airtime u (0 = lift-off, 1 = touchdown), as paw offsets
 * (dx, dy) from the rest toe in the body frame plus paw flex:
 * still coiled at lift-off -> push-off (hinds driving back, fronts folded to the chest) -> reach (fronts swing forward,
 * hinds gather) -> descent (fronts extend down to the landing, hinds tucked under the belly)
 * -> touchdown (fronts braced first, hinds dropping in behind).
 */
const AIR_KEYS = [0, 0.14, 0.36, 0.7, 1] as const;
const AIR_FRONT = {
  dx: [0.01, 0.02, 0.09, 0.165, 0.11],
  dy: [0.05, 0.155, 0.125, 0.02, -0.03],
  flex: [-0.4, -1.35, -1.0, -0.2, 0.08],
} as const;
const AIR_HIND = {
  dx: [-0.07, -0.21, -0.12, 0.0, 0.025],
  dy: [-0.02, -0.03, 0.04, 0.11, 0.05],
  flex: [0.45, -1.05, -0.7, -0.45, -0.05],
} as const;

/**
 * Smooth curve through keyframes without stopping at them (non-uniform Catmull-Rom), for motions
 * that have to flow, like an arm whipping through a throw.
 */
function flow(t: number, keys: readonly number[], vals: readonly number[]): number {
  const n = keys.length;
  if (t <= keys[0]) return vals[0];
  if (t >= keys[n - 1]) return vals[n - 1];
  let i = 0;
  while (t > keys[i + 1]) i++;
  const h = keys[i + 1] - keys[i];
  const slope = (k: number): number =>
    k <= 0 || k >= n - 1 ? 0 : (vals[k + 1] - vals[k - 1]) / (keys[k + 1] - keys[k - 1]);
  const u = (t - keys[i]) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * vals[i] +
    (u3 - 2 * u2 + u) * h * slope(i) +
    (3 * u2 - 2 * u3) * vals[i + 1] +
    (u3 - u2) * h * slope(i + 1)
  );
}

/** Seated throw length (s), from the release to both paws back on the floor. */
export const PITCH_DURATION = 0.5;
/**
 * Seated throw keyframes by seconds since the release: drawn back behind the ear -> over the top
 * -> paw at full stretch as the spring leaves it -> down across the chest -> back to the floor.
 * Offsets are from the shoulder in arm lengths (x ahead, y up, z out to the throwing side).
 */
const PITCH_KEYS = [0, 0.024, 0.055, 0.13, 0.26, PITCH_DURATION] as const;
const PITCH = {
  wrist: { x: [-0.56, -0.02, 0.76, 0.66, 0.3, 0.1], y: [0.5, 0.86, 0.46, -0.32, -0.8, -0.95], z: [0.3, 0.26, 0.05, -0.24, -0.1, 0] },
  elbow: { x: [-0.35, -0.3, 0, -0.2, -0.5, -0.5], y: [-0.35, 0.1, -0.5, -0.3, 0, 0], z: [0.85, 0.7, 0.5, 0.6, 0.4, 0.3] },
  paw: { x: [-0.75, -0.45, 0.85, 0.6, 0.4, 0.3], y: [0.6, 0.9, 0.35, -0.75, -0.9, -0.95] },
  /** Chest turn: negative = throwing shoulder drawn back. */
  twist: [-0.62, -0.2, 0.34, 0.42, 0.22, 0],
  /** Chest pitch: positive = leaning back. */
  lean: [0.14, 0.04, -0.14, -0.2, -0.1, 0],
  /** Throwing shoulder raised. */
  tilt: [0.12, 0.14, 0.04, -0.08, -0.04, 0],
  arm: [1, 1, 1, 1, 0.8, 0],
  /** The other paw: pointing at the target while aiming, tucking in as the throw comes round. */
  guard: [1, 0.95, 0.7, 0.35, 0.1, 0],
} as const;

/** Mocha's Scratcher Rampage pose drivers (see `rampageBeats` in skills.ts) */
export interface RampagePoseInputs {
  kitchen?: KitchenModel['kind'];
  kitchenVariant?: number;
  recoil?: number;
  waterCharge?: number;
  waterHold?: number;
  readyShake?: number;
  toss?: number;
  stand: number;
  draw: number;
  hold: number;
  raise: number;
  slam: number;
  sinceSlam: number;
  broken: boolean;
  roar: number;
  /** 0..1 progress of the current scratcher swing, or null */
  swingU: number | null;
  /** +1 = forehand (wound up on the right), -1 = backhand */
  swingSide: -1 | 1;
}

export interface QuadrupedGlbTemplate {
  scene: THREE.Group;
  /** Clips baked into the GLB (empty for the procedurally animated models). */
  animations?: THREE.AnimationClip[];
}

const templateCache = new Map<string, Promise<QuadrupedGlbTemplate>>();

let modelFolder = 'models/';
/** Frames between two fittings of a pack's straps to the moving fur. In between they keep their shape. */
let strapInterval = 1;

/**
 * For phones, before creating cats: loads the light copies made by `scripts/build-mobile-models.mjs`, and
 * fits straps less often. A strap is a pixel or two wide there, yet took a quarter of a frame's work.
 */
export function useMobileCats(): void {
  modelFolder = 'models/mobile/';
  strapInterval = 4;
}

export function resolveModelUrl(modelFile: string): string {
  const base =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ??
    '/';
  return `${base}${modelFile.replace(/^models\//, modelFolder)}`;
}

export function loadQuadrupedTemplate(
  modelFile: string,
  customUrl?: string
): Promise<QuadrupedGlbTemplate> {
  const url = customUrl ?? resolveModelUrl(modelFile);
  let promise = templateCache.get(url);
  if (!promise) {
    promise = (async () => {
      await MeshoptDecoder.ready;
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(url);
      return { scene: gltf.scene, animations: gltf.animations };
    })();
    templateCache.set(url, promise);
    promise.catch(() => templateCache.delete(url)); // a dropped connection must not stick
  }
  return promise;
}

/** For Node unit verification where buffer is parsed directly without XHR. */
export async function parseQuadrupedTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<QuadrupedGlbTemplate> {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
    (resolve, reject) => {
      loader.parse(arrayBuffer, '', resolve as (g: unknown) => void, reject);
    }
  );
  return { scene: gltf.scene, animations: gltf.animations };
}

export interface ClimbPoseInputs {
  /** 0..1 blend into the climbing pose (rears up onto the ladder, hands back over the deck lip). */
  active: number;
  rootY: number;
  ladderDist: number;
  firstRungY: number;
  rungSpacing: number;
  /** Deck surface at the top of the ladder (paws reaching past the last rung land on it). */
  topY: number;
}

/**
 * Throwing like a person, but sitting: the paw is drawn back behind the ear with the chest turned
 * away, then whips overhead and follows through across the body.
 */
export interface PitchPoseInputs {
  /** Throwing paw: -1 = left, +1 = right. */
  side: -1 | 1;
  /** 0..1 wind-up, held while aiming. */
  cock: number;
  /** 0..1 throw charge: the paw is drawn further back and starts to strain. */
  charge: number;
  /** Seconds since the release, or null while aiming. */
  t: number | null;
}

export interface QuadrupedPoseInputs {
  alive: boolean;
  koProgress: number;
  /** Plant all four paws while the body still travels across wet tile. */
  coasting?: boolean;
  /** Walking speed in world units / s (drives stride-locked gait). */
  speed: number;
  /** PlushCat3D.poseRoot scale (baseS) so world speed converts to model units. */
  worldScale: number;
  speedRatio: number;
  sit: number;
  midSitTrans: number;
  sitBreath: number;
  loaf: number;
  eat: number;
  eatPhase: number;
  /** 0..1 smoothed self-licking (Healing Pack) grooming blend */
  heal?: number;
  /** Continuous grooming phase (~2.8 beats/sec: 3 paw licks + 1 cheek/ear wash) */
  healPhase?: number;
  /** Which front paw (-1 = left, +1 = right) is raised for self-grooming */
  healSide?: -1 | 1;
  /** True when licking a teammate (stays on all fours leaning forward instead of sitting/paw-washing) */
  healAlly?: boolean;
  /**
   * 0..1: bow the ally-licking pose right down to floor level (victory grooming of a curled-up
   * sleeping cat) instead of licking a standing teammate's head.
   */
  healAllyLow?: number;
  /** The cat being licked: the muzzle is placed on its fur from the outside (see `allyLick.ts`). */
  lickTarget?: AllyLickTarget | null;
  /** 0..1 pulse on the sleeping cat each time a lick drags through its fur. */
  lickedNudge?: number;
  /** 0..1 smoothed Hairball Storm (vomiting) blend */
  vomit?: number;
  /** Seconds since the Hairball Storm started (drives heave beats) */
  vomitT?: number;
  /** Seconds since Maki's last scared pee (>= SCARE_PEE.poseDuration = no pee pose) */
  peeT?: number;
  /** 0..1 extra startle jolt (Scaredy Pee activation) */
  scareJolt?: number;
  /** 0..1 smoothed Scaredy Pee aura: nervous trembling, tail tucked low */
  scared?: number;
  /** Seconds since a Hissteria cast started (< 0 or past its duration = not hissing) */
  hissT?: number;
  /** Seconds since Pico's Zoomies Yowl started (< 0 = not yowling) */
  yowlT?: number;
  /** Seconds since Didi's Space Heater placement started (< 0 = not placing) */
  heaterPlaceT?: number;
  /** 0..1 cozy warmth glow when basking inside a friendly Space Heater circle */
  heaterWarm?: number;
  /** 0..1 smoothed "controls reversed" daze: head wobbling, body swaying */
  confused?: number;
  /** Scratcher Rampage: standing up, holding and swinging the cardboard scratcher */
  rampage?: RampagePoseInputs | null;
  /**
   * Hana's Laser Pointer: sitting up on the haunches (`sit`), pointer held in both front paws
   * (`hold`), the switch `click` pulse, and how far down (`lookDown`, 0..1) the dot is.
   */
  laser?: { sit: number; hold: number; click: number; lookDown: number } | null;
  /**
   * Chasing Hana's red dot: low stalk (`stalk`), the pre-pounce butt `wiggle`, the `leap`, and
   * the two-paw `slap` down onto the dot.
   */
  hunt?: { stalk: number; wiggle: number; leap: number; slap: number } | null;
  /** Coco's Bunny Kick caster pose inputs */
  bunnyKick?: { phase: BunnyKickPhase; t: number } | null;
  /** Grabbed victim state when pinned by Coco's Bunny Kick */
  bunnyGrabbed?: { hitAge: number } | null;
  /** Water Park kayak driver: seated upright gripping & stroking the double-bladed paddle with both front paws */
  kayakPaddle?: { active: number; mode: PaddleMode; phase: number } | null;
  /** Water Park kayak gunner: seated upright gripping the bow high-pressure water gun */
  kayakGunner?: { active: number; recoil: number; charge: number } | null;
  /**
   * Treehouse vine-ladder climb. Heights are absolute world Y (the rung meshes' space): `rootY` is
   * the rig origin's world Y and `ladderDist` the world distance straight ahead to the rung axis.
   */
  climb?: ClimbPoseInputs | null;
  hurt: number;
  wind?: boolean;
  wet: number;
  turnLean: number;
  actionTwistY: number;
  scratchU: number | null;
  scratchSide: -1 | 1;
  /** Immediately finish any bone crossfade (used on dramatic KO impact frames so the strike pose lands crisply on contact). */
  snapCrossfade?: boolean;
  throwU: number | null;
  throwSide: -1 | 1;
  /** Seated overhand throw of a spring or snowball (replaces `throwU`, the flick on the run). */
  pitch?: PitchPoseInputs | null;
  /** 0..1 smoothed airborne blend (jump flight). */
  airborne: number;
  /** 0..1 pre-jump coil crouch. */
  jumpCrouch: number;
  /** 0..1 landing shock compression. */
  jumpLand: number;
  /** 0..1 progress through the current flight arc (0 at lift-off, 1 at touchdown). */
  jumpAirU: number;
  /** Height change of the current jump, (targetZ - z) / 50 clamped to -1..1 (+ = leaping up). */
  jumpRise: number;
  animSimDt: number;
  time: number;
  playerId: number;
}

/** What a licking cat needs to know about the cat it licks. */
export interface AllyLickTarget {
  surface: SkinSurface;
  /** Skull position, world space. */
  head: THREE.Vector3;
  /** Curled up on the floor (licked from above) instead of sitting or standing (from the side). */
  asleep: boolean;
}

/** Ally-licking pose, in model units (one cat is about 1 unit long). */
const ALLY_LICK = {
  /**
   * Licking a curled-up cat: the muzzle comes down onto the top of its back, but the head itself is
   * only half tipped (neck stretched out over the sleeper, not chin to chest).
   */
  asleepPitch: -1.12,
  asleepHeadTilt: 0.46,
  /** Same for a big sleeper whose back is as high as the licker's own chin. */
  tallPitch: -0.5,
  tallHeadTilt: 0.12,
  /** Half width of the licker's muzzle and cheeks. */
  halfWidth: 0.085,
  /** Furthest turn of the head toward the other cat's head. */
  maxYaw: 0.42,
  /** Nose-to-fur gap the tongue bridges, and how far the muzzle lifts off between licks. */
  gap: 0.024,
  lift: 0.03,
  /** Half length of one tongue stroke along the fur. */
  stroke: 0.034,
  /** How far the body leans to bring the muzzle there, back/forward, down/up and sideways. */
  lean: { back: -0.07, forward: 0.13, down: -0.12, up: 0.03, side: 0.04 },
  /** Forward lean at which the cat is happy where it stands (else it shuffles closer or back). */
  comfyLean: { min: 0.025, max: 0.1 },
  /** How far the neck may lift or lower from its standing angle (radians) before it looks broken. */
  neckLift: 0.35,
  neckLower: 1.2,
  /** Furthest contact from the neck root. */
  reach: 0.66,
} as const;

interface LegRig {
  def: QuadrupedLegDef;
  scap: THREE.Bone | null;
  a: THREE.Bone;
  b: THREE.Bone;
  c: THREE.Bone;
  tip: THREE.Bone;
  /** Rest local positions of elbow/knee (`b`) and wrist/hock (`c`) for gentle sit reach. */
  restBPos: THREE.Vector3;
  restCPos: THREE.Vector3;
  /** Rest toe position in model space (+X forward, +Y up, +Z right). */
  restTip: THREE.Vector3;
  /** Rest wrist/hock -> toe vector in model space. */
  restFoot: THREE.Vector3;
  /** Per-frame model-space toe target. */
  target: THREE.Vector3;
  /** Per-frame paw flex (radians about +Z) applied to restFoot. */
  flex: number;
  /** Per-frame horizontal offset from rest (drives scapula swing). */
  dx: number;
  /** Rest toe position at the modeled torso length; `restTip` = this + torso stretch offset. */
  restTipBase: THREE.Vector3;
  /** X shift of this leg's rest toe when the torso is fully stretched (`torsoStretch`). */
  stretchDx: number;
  /** Rest distance from the toe marker to the front edge of the paw's skin (X). */
  pawFront: number;
  /** How far the middle of the paw's skin sits to the side of the toe marker (+ = her right). */
  pawSide: number;
  /** Toe bone orientation while standing, in model space: toes flat on the floor. */
  toeRest: THREE.Quaternion;
  /**
   * Per-frame toe counter-rotation (radians about +Z) for flat-footed postures: the hind paw's
   * posture flex lays the metatarsus flat, so the toes are turned back by the same amount to
   * stay flat on the floor instead of curling up and showing their pads.
   */
  toeFlat: number;
}

/**
 * Stylized Tripo Smart Mesh quadruped cat with a fully procedural, stride-locked gait:
 * - Walk (lateral sequence) -> trot (diagonal pairs) -> gallop (bound) blended by speed
 * - Gait phase advances by distance travelled / stride length, so planted paws never skate
 * - Analytic 2-bone leg IK (+ scapula swing, wrist/hock paw flex) keeps all 4 paws on y = 0
 *   through sitting, braking crouch, treat-eating, jump coil/landing and turn leans
 * - Spine flex & pitch rocking at the gallop, stabilized head, streaming/wagging tail
 * - 0.36s front-leg claw swipe & 0.34s toy-spring throw layered on top of the planted leg
 * - Live world-space 4-claw tip emitters, paw release point and nose-anchored lick tongue
 */
export class QuadrupedGlbRig {
  public readonly profile: QuadrupedGlbProfile;
  public readonly group = new THREE.Group();
  private readonly modelPivot = new THREE.Group();
  /** Holds the cloned scene rotated so model space is always +X forward, +Y up, +Z right. */
  private readonly alignedRoot = new THREE.Group();

  private ready = false;
  private failed = false;
  private disposed = false;

  private clonedScene: THREE.Object3D | null = null;
  private readonly poseMorphs: THREE.Mesh[] = [];
  private readonly coats: CatCoat[] = [];
  private materials: {
    mat: THREE.MeshStandardMaterial;
    baseRoughness: number;
  }[] = [];

  private readonly bones = new Map<string, THREE.Bone>();
  private readonly restQuats = new Map<THREE.Bone, THREE.Quaternion>();
  private rootBone: THREE.Bone | null = null;
  private readonly rootRestPos = new THREE.Vector3();
  private readonly rootRestQuat = new THREE.Quaternion();
  /** Static transform: root's parent space <- aligned model space (+X forward, +Y up, +Z right). */
  private readonly rootParentFromModel = new THREE.Matrix4();
  private readonly qRootParentFromModel = new THREE.Quaternion();
  private rootParentScale = 1;
  /** Model-space hip midpoint (sit/eat pivot) and body center (gait rocking pivot). */
  private readonly hipPivot = new THREE.Vector3(-0.2, 0.35, 0);
  /** `torsoStretch` spine bones with their modeled and stretched local rest positions. */
  private torsoBones: { bone: THREE.Bone; compact: THREE.Vector3; long: THREE.Vector3; dx: number }[] = [];
  /** Full spine, neck, and tail bone chains discovered from the skeleton for smooth circular KO curls. */
  private koTorsoSpine: THREE.Bone[] = [];
  private koNeckChain: THREE.Bone[] = [];
  private koTailChain: THREE.Bone[] = [];
  private readonly koTailBaseM = new THREE.Vector3();
  private readonly koMidBackM = new THREE.Vector3();
  private readonly koHeadM = new THREE.Vector3();
  private readonly koSkullM = new THREE.Vector3();
  /**
   * Model-space heading (yaw, +X = 0, +yaw turns toward -Z) the sleeping cat's face points in
   * once curled up, measured live from the posed skull -> nose. Lets the renderer turn the whole
   * curled circle so the sleeping face looks out toward the camera.
   */
  private koFaceYaw: number | null = null;
  /** Rest chest midline (Z) between the shoulders, for `sitUpright` paw gathering. */
  private frontMidZ = 0;
  /** Head bone and its rest offset from the neck root, for the seated-vomit neck stretch */
  private headReach: { bone: THREE.Bone; rest: THREE.Vector3 } | null = null;
  /** Tracked skin points, so another cat can lick this one without clipping into it. */
  private skinSurface: SkinSurface | null = null;
  private readonly lickTargetInfo: { head: THREE.Vector3 } = { head: new THREE.Vector3() };
  /** Muzzle front (just under the nose) from the head joint, and the head's rest rotation (model space). */
  private readonly muzzleRest = new THREE.Vector3(0.2, 0, 0);
  private readonly headRestModelQ = new THREE.Quaternion();
  /** Standing angle of the neck above the horizontal. */
  private neckRestElev = 0.6;
  /** Ally licking: 0..1 muzzle on the fur, the spot (world space) and the smoothed head direction. */
  private lickTouch = 0;
  private lickSpotValid = false;
  private readonly lickSpot = new THREE.Vector3();
  private lickYaw = 0;
  private lickPitch = 0;
  private lickHeadTilt = 0;
  /** How much closer (+) or further (-) the whole cat should stand, world units. */
  private lickMiss = 0;
  private readonly lickBeatNow: LickBeat = { stroke: 0, lift: 0, tongue: 0 };
  private readonly lickQuery: LickQuery = {
    toModel: new THREE.Matrix4(),
    from: new THREE.Vector3(),
    approach: new THREE.Vector3(1, 0, 0),
    halfWidth: ALLY_LICK.halfWidth,
    minY: 0,
    maxY: 2,
    reach: ALLY_LICK.reach,
    bodyFront: 0.36,
    top: 0,
    room: 1,
  };
  private readonly vLickSkull = new THREE.Vector3();
  private readonly vLickSpot = new THREE.Vector3();
  private readonly vLickHead = new THREE.Vector3();
  private readonly vLickLean = new THREE.Vector3();
  private readonly qLick = new THREE.Quaternion();
  private readonly qLickKeep = new THREE.Quaternion();
  /** Tail tip marker on the last tail bone (only built for `sitUpright`). */
  private tailTip: THREE.Object3D | null = null;
  /** Scratch polyline (world space) of the sitting tail's floor wrap. */
  private readonly tailPath: THREE.Vector3[] = Array.from({ length: 48 }, () => new THREE.Vector3());
  private readonly qTailFrom = new THREE.Quaternion();
  private readonly bodyPivot = new THREE.Vector3(0, 0.34, 0);
  /** Bone-parented dorsal back surface anchor for wearable accessories (e.g. Healing Pack). */
  private backAnchor: THREE.Object3D | null = null;
  private noseAnchor: THREE.Object3D | null = null;
  /** Measured rest-pose torso half-width & belly clearance (model units). */
  private backHalfWidth = 0.13;
  private backFit: BackFit | null = null;
  private readonly strapFrame = new THREE.Matrix4();
  private strapAge = 0;
  private sleepDropY = 0.22;
  private legs: LegRig[] = [];
  private singleBoneLegs: { def: QuadrupedLegDef; hip: THREE.Bone }[] = [];

  /** Keyframed clips layered over the procedural pose (profiles with `clips` only). */
  private clipLayer: BoneClipLayer | null = null;
  /** Shared normalized phase of the locomotion clips (advanced by distance / stride). */
  private clipGaitPhase = 0;

  // Gait state
  private gaitPhase = 0;
  private vSmooth = 0;
  private gaitAmp = 0;
  /** Jump height change, held from the coil through the whole flight. */
  private jumpRiseLatched = 0;
  private airULatched = 1;

  /** Carries the body's motion across every action change, so no pose ever jumps. */
  private inertia: PoseInertia | null = null;
  private tailFollow: ChainFollow | null = null;
  private lastActionKey = '';
  private lastCock = 0;
  /** Tail wag clock, advanced by the current wag speed (so a speed change never jumps the phase). */
  private wagPhase = 0;
  private wagAmpSmooth = 0.1;

  // Glossy wet-pink licking tongue placed in poseRoot space at the cat's muzzle when eating treats
  private readonly lickTongueGroup = new THREE.Group();
  private readonly lickTongueTipPivot = new THREE.Group();
  private readonly lickTongueDisposables: { dispose: () => void }[] = [];
  /** Dark open-mouth shape shown during hairball heaves (the model has no jaw bone) */
  private readonly vomitMouth: THREE.Mesh;
  /** Two big upper fangs + two small lower ones, shown in the hissing mouth */
  private readonly hissFangs = new THREE.Group();
  /** Scratcher Rampage club (created on first use) */
  private carried: KitchenModel | null = null;
  private scratcher: ScratcherProp | null = null;
  /** Model-space grip point and scratcher axis for this frame */
  private readonly gripModel = new THREE.Vector3();
  private readonly laserGripWorld = new THREE.Vector3();
  private laserGripValid = false;
  /** Smoothed biomechanical state for seated kayak hand-paddling & gunner water-gun grip */
  private paddleGripValid = false;
  private gunGripValid = false;
  private paddleWasActive = false;
  /** Per-frame vine-ladder climb frame (model units unless noted). */
  private readonly climbF = {
    /** World units per model unit. */
    U: 1,
    /** Rig origin world Y and the derived cycle phase (stride = two rungs). */
    rootY: 0,
    phase: 0,
    /** Rung axis X, first rung / rung spacing / stride / deck (world Y). */
    lx: 0,
    first: 0,
    spacing: 1,
    stride: 1,
    topY: 0,
    /** Hip pivot height and the front / hind paws' mid-hold heights above the origin. */
    hipY: 0,
    frontMid: 0,
    hindMid: 0,
    /** How far the climbing body trails below the engine height. */
    trail: 0,
    /** 1 at the foot of the ladder, where the hanging tail would drag on the ground. */
    nearGround: 0,
    /** Current (deck-limited) body angle and shoulder X. */
    angle: 0,
    shoulderX: 0,
  };
  private readonly climbHip = new THREE.Vector3();
  private climbPitch = 0;
  private climbScapDx = 0;
  private readonly climbRestShoulder = new THREE.Vector3();
  private paddleTiltSmooth = 0;
  private paddleSweepSmooth = 0;
  private paddleShiftX = 0;
  private paddleShiftY = 0;
  private paddleShiftZ = 0;
  private paddleTorsoYaw = 0;
  private paddleTorsoRoll = 0;
  private paddleTorsoPitch = 0;
  private paddleHeadLook = 0;
  private readonly paddleShaftAxis = new THREE.Vector3(0, 0, 1);
  private readonly paddleCenterModel = new THREE.Vector3();
  private readonly gripDir = new THREE.Vector3(0, 1, 0);
  private readonly gripFace = new THREE.Vector3(0, 0, 1);
  /** Snapped pieces tumbling to the floor after the slam (group-local units) */
  private readonly debris: {
    piece: 'upper' | 'lower';
    launched: boolean;
    vel: THREE.Vector3;
    spin: THREE.Vector3;
  }[] = [
    { piece: 'upper', launched: false, vel: new THREE.Vector3(), spin: new THREE.Vector3() },
    { piece: 'lower', launched: false, vel: new THREE.Vector3(), spin: new THREE.Vector3() },
  ];
  private readonly mInv = new THREE.Matrix4();
  private readonly mBasis = new THREE.Matrix4();
  private readonly vX = new THREE.Vector3();

  // Scratch vectors/quaternions to keep per-frame allocations at zero
  private readonly qSceneInv = new THREE.Quaternion();
  private readonly qParentWorld = new THREE.Quaternion();
  private readonly qParentModel = new THREE.Quaternion();
  private readonly qModelDelta = new THREE.Quaternion();
  private readonly qLocalDelta = new THREE.Quaternion();
  private readonly qWorld = new THREE.Quaternion();
  private readonly qAim = new THREE.Quaternion();
  private readonly eulerScratch = new THREE.Euler();
  private readonly mSceneWorld = new THREE.Matrix4();
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly vT = new THREE.Vector3();
  private readonly vDir = new THREE.Vector3();
  private readonly vPerp = new THREE.Vector3();
  private readonly vPole = new THREE.Vector3();
  private readonly vTmp = new THREE.Vector3();
  private readonly vTmp2 = new THREE.Vector3();
  private readonly vFoot = new THREE.Vector3();
  private readonly vPawWorld = new THREE.Vector3();
  private readonly vShoulderWorld = new THREE.Vector3();
  private readonly vReachDir = new THREE.Vector3();
  private readonly vFanAxis = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3(0, 1, 0);
  private readonly zAxis = new THREE.Vector3(0, 0, 1);
  private readonly qHeadKeep = new THREE.Quaternion();
  private readonly qSceneWorld = new THREE.Quaternion();
  private readonly qArmA = new THREE.Quaternion();
  private readonly qArmB = new THREE.Quaternion();
  private readonly qArmC = new THREE.Quaternion();
  private readonly vPitchA = new THREE.Vector3();
  private readonly vPitchB = new THREE.Vector3();
  private readonly vPitchC = new THREE.Vector3();
  private readonly bodyDq = new THREE.Quaternion();
  private readonly bodyPivotNow = new THREE.Vector3();
  private readonly bodyOffset = new THREE.Vector3();

  constructor(
    profile: QuadrupedGlbProfile,
    preloadedTemplate?: QuadrupedGlbTemplate
  ) {
    this.profile = profile;
    this.group.visible = false;
    this.modelPivot.scale.setScalar(profile.localScale);
    this.modelPivot.add(this.alignedRoot);
    this.group.add(this.modelPivot);

    // Build glossy wet-pink articulated licking tongue for treat-stick eating
    const tGeo = new THREE.SphereGeometry(1, 14, 10);
    const tMat = new THREE.MeshPhysicalMaterial({
      color: '#ff6d94',
      emissive: '#6e1934',
      emissiveIntensity: 0.14,
      roughness: 0.2,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    this.lickTongueDisposables.push(tGeo, tMat);

    const tRoot = new THREE.Mesh(tGeo, tMat);
    tRoot.scale.set(2.1, 0.55, 1.35);
    tRoot.position.set(1.4, 0, 0);
    this.lickTongueGroup.add(tRoot);

    this.lickTongueTipPivot.position.set(2.8, 0, 0);
    const tTip = new THREE.Mesh(tGeo, tMat);
    tTip.scale.set(1.9, 0.45, 1.2);
    tTip.position.set(1.3, 0, 0);
    this.lickTongueTipPivot.add(tTip);
    this.lickTongueGroup.add(this.lickTongueTipPivot);
    this.lickTongueGroup.visible = false;
    this.group.add(this.lickTongueGroup);

    const mouthMat = new THREE.MeshStandardMaterial({ color: '#3b1620', roughness: 0.55 });
    this.lickTongueDisposables.push(mouthMat);
    this.vomitMouth = new THREE.Mesh(tGeo, mouthMat);
    this.vomitMouth.visible = false;
    this.group.add(this.vomitMouth);

    const fangGeo = new THREE.ConeGeometry(0.3, 1, 6);
    const fangMat = new THREE.MeshStandardMaterial({ color: '#fffaf0', roughness: 0.3 });
    this.lickTongueDisposables.push(fangGeo, fangMat);
    for (const [z, upper] of [[-0.85, true], [0.85, true], [-0.62, false], [0.62, false]] as const) {
      const fang = new THREE.Mesh(fangGeo, fangMat);
      // Upper fangs point down, lower ones point up
      fang.rotation.z = upper ? Math.PI : 0;
      fang.userData = { z, upper };
      this.hissFangs.add(fang);
    }
    this.hissFangs.visible = false;
    this.group.add(this.hissFangs);

    if (preloadedTemplate) {
      this.initFromTemplate(preloadedTemplate);
    } else {
      loadQuadrupedTemplate(profile.modelFile)
        .then((tpl) => {
          if (!this.disposed) {
            this.initFromTemplate(tpl);
          }
        })
        .catch((err) => {
          this.failed = true;
          console.warn(
            `[QuadrupedGlbRig:${profile.id}] Failed to load ${profile.modelFile}:`,
            err
          );
        });
    }
  }

  private initFromTemplate(tpl: QuadrupedGlbTemplate): void {
    const cloned = SkeletonUtils.clone(tpl.scene);
    this.clonedScene = cloned;

    const [lr, lg, lb] = this.profile.albedoLift ?? [1.32, 1.32, 1.32];
    const roughness = this.profile.roughness ?? 0.82;
    const normalScale = this.profile.normalScale ?? 0.55;
    const disableMipmaps = this.profile.disableMipmaps ?? false;

    const meshes: THREE.Mesh[] = [];
    cloned.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        const bone = obj as THREE.Bone;
        this.bones.set(bone.name, bone);
        this.restQuats.set(bone, bone.quaternion.clone());
      }
      if ((obj as THREE.Mesh).isMesh) {
        meshes.push(obj as THREE.Mesh);
      }
    });
    if (this.profile.clips && tpl.animations?.length) {
      this.clipLayer = new BoneClipLayer(this.bones, tpl.animations);
    }
    this.inertia = new PoseInertia([...this.restQuats.keys()]);

    // Capture rest-pose data in aligned model space (+X forward, +Y up, +Z right)
    // before attaching to modelPivot (whose scale is localScale).
    const restFrame = new THREE.Group();
    cloned.position.set(0, 0, this.profile.offsetZ ?? 0);
    cloned.quaternion.identity();
    if (this.profile.rotY) {
      cloned.rotation.y = this.profile.rotY;
    }
    cloned.scale.setScalar(1);
    restFrame.add(cloned);
    restFrame.updateMatrixWorld(true);

    if (this.profile.headRestYaw) {
      const headBone = this.bones.get(this.profile.bones.head);
      const neckBone = this.bones.get(this.profile.bones.neck);
      const neckShare =
        neckBone && neckBone !== headBone
          ? THREE.MathUtils.clamp(this.profile.headRestYawNeckShare ?? 0, 0, 1)
          : 0;
      this.qSceneInv.identity();
      if (neckBone && neckBone.parent && neckShare > 0) {
        this.rotModel(neckBone, 0, this.profile.headRestYaw * neckShare, 0);
        this.restQuats.set(neckBone, neckBone.quaternion.clone());
        restFrame.updateMatrixWorld(true);
      }
      if (headBone && headBone.parent) {
        this.rotModel(headBone, 0, this.profile.headRestYaw * (1 - neckShare), 0);
        this.restQuats.set(headBone, headBone.quaternion.clone());
        restFrame.updateMatrixWorld(true);
      }
    }

    for (const mesh of meshes) {
      const targets = mesh.morphTargetDictionary;
      if (targets && (targets.Blink !== undefined || targets.SitRelax !== undefined)) {
        this.poseMorphs.push(mesh);
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;

      const srcMats = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      const clonedMats = srcMats.map((m) => {
        const cm = m.clone() as THREE.MeshStandardMaterial;
        if (cm.map) {
          cm.map.colorSpace = THREE.SRGBColorSpace;
          if (disableMipmaps) {
            cm.map.generateMipmaps = false;
            cm.map.minFilter = THREE.LinearFilter;
            cm.map.needsUpdate = true;
          }
        }
        if (cm.normalMap) {
          if (normalScale <= 0) {
            cm.normalMap = null;
          } else if (disableMipmaps) {
            cm.normalMap.generateMipmaps = false;
            cm.normalMap.minFilter = THREE.LinearFilter;
            cm.normalMap.needsUpdate = true;
          }
        }
        // Plush fur is fully dielectric (glTF omits metallicFactor -> defaults to 1, which darkens it)
        cm.metalness = 0.0;
        cm.metalnessMap = null;
        if (!this.profile.useRoughnessMap) cm.roughnessMap = null;
        cm.roughness = roughness;
        cm.color.setRGB(lr, lg, lb);
        cm.envMapIntensity = 1.0;
        if (cm.normalScale) {
          cm.normalScale.set(normalScale, normalScale);
        }
        this.materials.push({ mat: cm, baseRoughness: roughness });
        return cm;
      });
      mesh.material = Array.isArray(mesh.material)
        ? clonedMats
        : clonedMats[0];
    }

    if (this.profile.stripRemoteBoneWeights?.length) {
      for (const mesh of meshes) {
        stripRemoteBoneWeightsOnMesh(mesh, this.profile.stripRemoteBoneWeights);
      }
    }

    if (this.profile.faceRound) {
      for (const mesh of meshes) {
        applyFaceRoundingToMesh(mesh, this.profile.faceRound);
      }
      // Keep the nose marker bone aligned with the rounded snout for treat-licking tongue placement
      const noseBone = this.bones.get(this.profile.bones.nose);
      if (noseBone && noseBone.parent) {
        const noseWorld = noseBone.getWorldPosition(new THREE.Vector3());
        const delta = new THREE.Vector3();
        if (
          computeFaceRoundDelta(
            noseWorld.x,
            noseWorld.y,
            noseWorld.z,
            this.profile.faceRound,
            delta
          )
        ) {
          noseWorld.add(delta);
          noseBone.position.copy(noseBone.parent.worldToLocal(noseWorld));
          noseBone.updateMatrixWorld(true);
        }
      }
    }

    const baseNoseBone = this.bones.get(this.profile.bones.nose) ?? null;
    if (baseNoseBone && this.profile.noseOffset) {
      const [ox, oy, oz] = this.profile.noseOffset;
      const worldPt = baseNoseBone.getWorldPosition(new THREE.Vector3());
      worldPt.x += ox;
      worldPt.y += oy;
      worldPt.z += oz;
      const anchor = new THREE.Object3D();
      anchor.position.copy(baseNoseBone.worldToLocal(worldPt));
      baseNoseBone.add(anchor);
      anchor.updateMatrixWorld(true);
      this.noseAnchor = anchor;
    } else {
      this.noseAnchor = baseNoseBone;
    }

    const root = this.bones.get(this.profile.bones.root) ?? null;
    this.rootBone = root;
    if (root) {
      this.rootRestPos.copy(root.position);
      this.rootRestQuat.copy(root.quaternion);
      const parentWorld = root.parent ? root.parent.matrixWorld : new THREE.Matrix4();
      this.rootParentFromModel.copy(parentWorld).invert();
      const pos = new THREE.Vector3();
      const scl = new THREE.Vector3();
      this.rootParentFromModel.decompose(pos, this.qRootParentFromModel, scl);
      this.rootParentScale = scl.x;
    }

    const hlDef = this.profile.legDefs.find((d) => d.key === 'HL');
    const hrDef = this.profile.legDefs.find((d) => d.key === 'HR');
    const hipL = hlDef ? this.bones.get(hlDef.chain[0]) : undefined;
    const hipR = hrDef ? this.bones.get(hrDef.chain[0]) : undefined;
    if (hipL && hipR) {
      this.hipPivot
        .copy(hipL.getWorldPosition(this.vA))
        .add(hipR.getWorldPosition(this.vB))
        .multiplyScalar(0.5);
    }

    if (this.profile.bodyPivotY !== undefined) {
      this.bodyPivot.set(0, this.profile.bodyPivotY, 0);
    }

    this.legs = [];
    this.singleBoneLegs = [];
    for (const def of this.profile.legDefs) {
      if (def.chain.length === 1) {
        const hip = this.bones.get(def.chain[0]);
        if (hip) this.singleBoneLegs.push({ def, hip });
        continue;
      }
      const hasScap =
        def.front &&
        (def.chain.length >= 5 ||
          (def.chain.length === 4 && Boolean(def.virtualTipOffset)));
      const names = hasScap ? def.chain.slice(1) : def.chain;
      const a = this.bones.get(names[0]);
      const b = this.bones.get(names[1]);
      const c = this.bones.get(names[2]);
      let tip = names[3] ? this.bones.get(names[3]) : undefined;
      if (!a || !b || !c) continue;
      if (!tip && def.virtualTipOffset) {
        const vTip = new THREE.Bone();
        vTip.name = `${def.key}_virtualTip`;
        const tipModelPos = c
          .getWorldPosition(new THREE.Vector3())
          .add(
            new THREE.Vector3(
              def.virtualTipOffset[0],
              def.virtualTipOffset[1],
              def.virtualTipOffset[2]
            )
          );
        vTip.position.copy(c.worldToLocal(tipModelPos));
        c.add(vTip);
        vTip.updateMatrixWorld(true);
        tip = vTip;
      }
      if (!tip) continue;
      const restTip = tip.getWorldPosition(new THREE.Vector3());
      const restFoot = restTip.clone().sub(c.getWorldPosition(new THREE.Vector3()));
      this.legs.push({
        def,
        scap: hasScap ? (this.bones.get(def.chain[0]) ?? null) : null,
        a,
        b,
        c,
        tip,
        restBPos: b.position.clone(),
        restCPos: c.position.clone(),
        restTip,
        restTipBase: restTip.clone(),
        stretchDx: 0,
        pawFront: 0,
        pawSide: 0,
        toeRest: new THREE.Quaternion(),
        restFoot,
        target: new THREE.Vector3(),
        flex: 0,
        dx: 0,
        toeFlat: 0,
      });
    }

    // Measure dorsal mid-back surface, torso half-width, and belly clearance in restFrame
    // so wearable accessories (Healing Pack) sit flush on every breed's fur and the curled
    // sleeping KO pose settles right on y = 0.
    const spine0Bone = this.bones.get(this.profile.bones.spine0) ?? null;
    const spine1Bone = this.bones.get(this.profile.bones.spine1) ?? null;
    let anchorBone: THREE.Bone | null = spine0Bone ?? spine1Bone ?? root;
    if (spine0Bone && spine1Bone) {
      const s0x = spine0Bone.getWorldPosition(this.vA).x;
      const s1x = spine1Bone.getWorldPosition(this.vB).x;
      anchorBone = Math.abs(s1x - 0.01) < Math.abs(s0x - 0.01) ? spine1Bone : spine0Bone;
    }

    const anchorBoneWorld = anchorBone
      ? anchorBone.getWorldPosition(this.vA)
      : this.vA.set(0, 0.36, 0);
    const rawAnchorX =
      this.profile.backAnchorX !== undefined
        ? this.profile.backAnchorX
        : anchorBone
          ? THREE.MathUtils.clamp(anchorBoneWorld.x, -0.07, 0.06)
          : 0;
    const anchorBoneY = anchorBoneWorld.y;
    // Scale the dorsal scan window to the spine bone's height so taller models (like Maki v2,
    // whose spine sits at y ≈ 0.47 and back at y ≈ 0.70) measure their true dorsal surface
    // instead of clipping below 0.62 and falling onto belly vertices.
    const backMinY = Math.max(0.24, anchorBoneY);
    const backMaxY = Math.max(0.62, anchorBoneY + 0.3);
    const torsoMaxY = Math.max(0.56, backMaxY - 0.02);

    let minTorsoZ = Infinity;
    let maxTorsoZ = -Infinity;
    let minBellyY = Infinity;
    const vScan = new THREE.Vector3();
    const skins = restSkin(meshes);

    for (const { pos } of skins) {
      for (let i = 0; i < pos.length; i += 3) {
        vScan.fromArray(pos, i);
        if (Math.abs(vScan.x - rawAnchorX) <= 0.075 && vScan.y > 0.2 && vScan.y < torsoMaxY) {
          if (vScan.z < minTorsoZ) minTorsoZ = vScan.z;
          if (vScan.z > maxTorsoZ) maxTorsoZ = vScan.z;
        }
        if (Math.abs(vScan.x) <= 0.065 && Math.abs(vScan.z) <= 0.055 && vScan.y > 0.09) {
          if (vScan.y < minBellyY) minBellyY = vScan.y;
        }
      }
    }

    if (this.profile.sitUpright?.hindBehind !== undefined) this.measurePaws(skins);

    const hasTorsoZ =
      Number.isFinite(minTorsoZ) && Number.isFinite(maxTorsoZ) && maxTorsoZ > minTorsoZ;
    const backCenterZ = hasTorsoZ ? (minTorsoZ + maxTorsoZ) * 0.5 : 0;
    const measuredHalfZ = hasTorsoZ ? (maxTorsoZ - minTorsoZ) * 0.5 : 0;

    let backTopY = 0;
    for (const { pos } of skins) {
      for (let i = 0; i < pos.length; i += 3) {
        vScan.fromArray(pos, i);
        if (
          Math.abs(vScan.x - rawAnchorX) <= 0.075 &&
          Math.abs(vScan.z - backCenterZ) <= 0.06 &&
          vScan.y > backMinY &&
          vScan.y < backMaxY
        ) {
          if (vScan.y > backTopY) backTopY = vScan.y;
        }
      }
    }

    const resolvedBackY = backTopY > backMinY ? backTopY - 0.008 : Math.max(0.48, anchorBoneY + 0.14);
    this.backHalfWidth =
      measuredHalfZ > 0.06 ? THREE.MathUtils.clamp(measuredHalfZ, 0.095, 0.21) : 0.13;
    this.sleepDropY =
      this.profile.sleepDrop ??
      (Number.isFinite(minBellyY) && minBellyY > 0.1
        ? THREE.MathUtils.clamp(minBellyY * 0.9, 0.15, 0.26)
        : 0.21);

    if (anchorBone) {
      const anchor = new THREE.Object3D();
      anchor.name = 'backAccessoryAnchor';
      const worldPoint = new THREE.Vector3(rawAnchorX, resolvedBackY, backCenterZ);
      anchor.position.copy(anchorBone.worldToLocal(worldPoint));
      anchorBone.getWorldQuaternion(this.qWorld);
      anchor.quaternion.copy(this.qWorld).invert();
      anchorBone.add(anchor);
      anchor.updateMatrixWorld(true);
      this.backAnchor = anchor;
    }

    const frontLegs = this.legs.filter((l) => l.def.front);
    if (frontLegs.length === 2) {
      // Chest midline between the shoulders (auto-rigged front legs aren't always centered)
      this.frontMidZ =
        0.5 * (frontLegs[0].a.getWorldPosition(this.vA).z + frontLegs[1].a.getWorldPosition(this.vB).z);
    }
    this.initKoChains();
    this.skinSurface = new SkinSurface(meshes, new Set(this.koTailChain.map((b) => b.name)));
    this.measureMuzzle(skins);
    if (this.backAnchor) {
      const tail = new Set(this.koTailChain.map((b) => b.name));
      const frontLegs = new Set<string>();
      const hindLegs = new Set<string>();
      const lowerLegs = new Set<string>();
      for (const leg of this.legs) {
        leg.a.traverse((o) => (leg.def.front ? frontLegs : hindLegs).add(o.name));
        leg.b.traverse((o) => lowerLegs.add(o.name));
      }
      this.backFit = new BackFit(
        skins, this.backAnchor.getWorldPosition(new THREE.Vector3()), this.profile.localScale,
        { tail, frontLegs, hindLegs, lowerLegs }, this.profile.packStrapX
      );
    }
    this.lickQuery.bodyFront =
      Math.max(0.24, ...this.legs.filter((l) => l.def.front).map((l) => l.restTipBase.x)) + 0.045;
    this.tailFollow = new ChainFollow(this.koTailChain);
    this.tailTip = this.buildTailTip(meshes);
    this.initTorsoStretch();
    const headBone = this.profile.vomitSit ? this.bones.get(this.profile.bones.head) : undefined;
    if (headBone) this.headReach = { bone: headBone, rest: headBone.position.clone() };

    restFrame.updateMatrixWorld(true);
    const furHeadBone = this.bones.get(this.profile.bones.head);
    const furHeadPos = furHeadBone ? furHeadBone.getWorldPosition(new THREE.Vector3()) : null;
    const furHeadBones = [this.profile.bones.head, this.profile.bones.nose].filter(
      (name): name is string => Boolean(name)
    );
    for (const mesh of meshes) {
      if (!(mesh instanceof THREE.SkinnedMesh) || !mesh.geometry.attributes.uv ||
          !(mesh.material instanceof THREE.MeshStandardMaterial) || !mesh.material.map) continue;
      const dailyCoat = this.profile.id === 'milky' && mesh.name === 'Milky' &&
        mesh.morphTargetDictionary?.SitRelax !== undefined;
      this.coats.push(new CatCoat(mesh, mesh.material, dailyCoat ? undefined : {
        localScale: this.profile.localScale,
        tailBones: this.profile.bones.tail,
        headBones: furHeadBones,
        backX: rawAnchorX,
        backY: resolvedBackY,
        halfWidth: this.backHalfWidth,
        headPos: furHeadPos,
      }));
    }

    // Move cloned scene into alignedRoot inside modelPivot
    this.alignedRoot.add(cloned);
    if (this.profile.id === 'mocha') {
      // Pre-create Mocha's cardboard scratcher prop during rig init so its CanvasTextures &
      // materials are shader-prewarmed before match start instead of stalling on first Rampage.
      this.ensureScratcher().group.visible = false;
    }

    this.ready = true;
  }

  /** Find the mouth (just under the nose tip) on the rest-pose mesh; nose anchors sit inside the snout. */
  private measureMuzzle(skins: readonly RestSkin[]): void {
    const head = this.bones.get(this.profile.bones.head);
    if (!head) return;
    const joint = head.getWorldPosition(new THREE.Vector3());
    head.getWorldQuaternion(this.headRestModelQ);
    const neck = this.bones.get(this.profile.bones.neck);
    if (neck && neck !== head) {
      const n = neck.getWorldPosition(new THREE.Vector3());
      this.neckRestElev = Math.atan2(joint.y - n.y, joint.x - n.x);
    }
    const nose = (this.noseAnchor ?? head).getWorldPosition(new THREE.Vector3());
    const face: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    let front = -Infinity;
    for (const { pos } of skins) {
      for (let i = 0; i < pos.length; i += 3) {
        v.fromArray(pos, i);
        if (v.x < nose.x - 0.04 || v.y < nose.y - 0.07 || v.y > nose.y + 0.1 || Math.abs(v.z - joint.z) > 0.11) continue;
        face.push(v.clone());
        if (v.x > front) front = v.x;
      }
    }
    const tip = new THREE.Vector3();
    let n = 0;
    for (const f of face) {
      if (f.x < front - 0.012) continue;
      tip.add(f);
      n++;
    }
    if (n > 0) tip.divideScalar(n);
    else tip.copy(nose);
    this.muzzleRest.set(n > 0 ? front : tip.x, tip.y - 0.03, tip.z).sub(joint);
  }

  /** Precompute the stretched spine rest positions and each leg's resulting toe shift. */
  private initTorsoStretch(): void {
    this.torsoBones = [];
    const ts = this.profile.torsoStretch;
    if (!ts || ts.scale === 1) return;
    const bones = ts.bones
      .map((n) => this.bones.get(n))
      .filter((b): b is THREE.Bone => Boolean(b && b.parent && b !== this.rootBone));
    if (bones.length < 2) return;
    const worldX = bones.map((b) => b.getWorldPosition(this.vA).x);
    const xc = 0.5 * (Math.min(...worldX) + Math.max(...worldX));
    const compact = bones.map((b) => b.position.clone());
    // Parent first: place each bone at its stretched world X (Y/Z unchanged)
    bones.forEach((b, i) => {
      const w = b.getWorldPosition(this.vA);
      w.x = xc + ts.scale * (worldX[i] - xc);
      b.position.copy(b.parent!.worldToLocal(w));
      b.updateMatrixWorld(true);
    });
    this.torsoBones = bones.map((b, i) => ({
      bone: b,
      compact: compact[i],
      long: b.position.clone(),
      dx: (ts.scale - 1) * (worldX[i] - xc),
    }));
    for (const b of bones.slice().reverse()) {
      b.position.copy(this.torsoBones.find((t) => t.bone === b)!.compact);
    }
    bones[0].updateMatrixWorld(true);
    // Each leg rides on its nearest spine ancestor
    for (const leg of this.legs) {
      let p: THREE.Object3D | null = leg.a.parent;
      while (p && !this.torsoBones.some((t) => t.bone === p)) p = p.parent;
      const t = this.torsoBones.find((tb) => tb.bone === p);
      leg.stretchDx = t ? t.dx : 0;
    }
  }

  /** Find where each paw's skin lies around its toe marker (`LegRig.pawFront`, `LegRig.pawSide`). */
  private measurePaws(skins: readonly RestSkin[]): void {
    const inv = this.alignedRoot.getWorldQuaternion(new THREE.Quaternion()).invert();
    for (const leg of this.legs) {
      leg.toeRest.copy(inv).multiply(leg.tip.getWorldQuaternion(new THREE.Quaternion()));
      const paw = new Set<THREE.Object3D>();
      leg.c.traverse((o) => paw.add(o));
      let front = -Infinity;
      let left = Infinity;
      let right = -Infinity;
      for (const { mesh, pos } of skins) {
        const { skinIndex, skinWeight } = mesh.geometry.attributes;
        if (!(mesh instanceof THREE.SkinnedMesh) || !skinIndex || !skinWeight) continue;
        const isPaw = mesh.skeleton.bones.map((b) => paw.has(b));
        for (let i = 0; i < skinIndex.count; i++) {
          let w = 0;
          for (let k = 0; k < 4; k++) if (isPaw[skinIndex.getComponent(i, k)]) w += skinWeight.getComponent(i, k);
          if (w <= 0.6) continue;
          front = Math.max(front, pos[i * 3]);
          if (pos[i * 3 + 1] > leg.restTip.y + 0.05) continue;
          left = Math.min(left, pos[i * 3 + 2]);
          right = Math.max(right, pos[i * 3 + 2]);
        }
      }
      leg.pawFront = Number.isFinite(front) ? front - leg.restTip.x : 0;
      leg.pawSide = right > left ? (left + right) / 2 - leg.restTip.z : 0;
    }
  }

  /**
   * Discover every intermediate spine, neck, and tail bone on this skeleton so the KO sleeping
   * curl (curled up in a circle sleeping) bends smoothly across the entire back and tail with zero kinks.
   */
  private initKoChains(): void {
    const B = this.profile.bones;
    const headBone = this.bones.get(B.head) ?? null;
    const neckBone = this.bones.get(B.neck) ?? null;
    const spine0Bone = this.bones.get(B.spine0) ?? null;
    const spine1Bone = this.bones.get(B.spine1) ?? null;
    const tail0Bone = B.tail.length > 0 ? (this.bones.get(B.tail[0]) ?? null) : null;

    // Collect ancestors from head back to root
    const headAncestors: THREE.Bone[] = [];
    if (headBone) {
      let cur: THREE.Object3D | null = headBone;
      while (cur) {
        if (cur instanceof THREE.Bone) headAncestors.push(cur);
        if (cur === this.rootBone) break;
        cur = cur.parent;
      }
      headAncestors.reverse();
    }

    const hindParents = new Set<THREE.Object3D>();
    for (const leg of this.legs) {
      if (!leg.def.front && leg.a.parent) hindParents.add(leg.a.parent);
    }
    if (tail0Bone?.parent) hindParents.add(tail0Bone.parent);

    this.koTorsoSpine = [];
    this.koNeckChain = [];
    const s0Idx = spine0Bone ? headAncestors.indexOf(spine0Bone) : -1;
    const neckIdx = neckBone && neckBone !== headBone ? headAncestors.indexOf(neckBone) : -1;
    const headIdx = headBone ? headAncestors.indexOf(headBone) : -1;

    if (s0Idx >= 0 && headIdx > s0Idx) {
      // Include one lumbar parent before spine0 (e.g. spine_01) if it is pure spine (not pelvis/root)
      let startIdx = s0Idx;
      if (startIdx > 0) {
        const prev = headAncestors[startIdx - 1];
        if (
          prev !== this.rootBone &&
          !hindParents.has(prev) &&
          !/pelvis|hip|root/i.test(prev.name)
        ) {
          startIdx -= 1;
        }
      }
      const torsoEnd = neckIdx > startIdx ? neckIdx : headIdx;
      for (let i = startIdx; i < torsoEnd; i++) {
        this.koTorsoSpine.push(headAncestors[i]);
      }
      if (neckIdx >= torsoEnd && headIdx > neckIdx) {
        for (let i = neckIdx; i < headIdx; i++) {
          this.koNeckChain.push(headAncestors[i]);
        }
      }
    } else {
      if (spine0Bone) this.koTorsoSpine.push(spine0Bone);
      if (spine1Bone && spine1Bone !== spine0Bone) this.koTorsoSpine.push(spine1Bone);
      if (neckBone && neckBone !== headBone) this.koNeckChain.push(neckBone);
    }

    // Collect full tail bone chain (recovering any unmapped intermediate bones like tail_04, tail_06)
    this.koTailChain = [];
    if (tail0Bone) {
      const lastProfileTail = this.bones.get(B.tail[B.tail.length - 1]) ?? tail0Bone;
      const tailWalk: THREE.Bone[] = [];
      let cur: THREE.Object3D | null = lastProfileTail;
      let hitStart = false;
      while (cur) {
        if (cur instanceof THREE.Bone) tailWalk.push(cur);
        if (cur === tail0Bone) {
          hitStart = true;
          break;
        }
        cur = cur.parent;
      }
      if (hitStart) {
        tailWalk.reverse();
        this.koTailChain.push(...tailWalk);
      } else {
        for (const n of B.tail) {
          const tb = this.bones.get(n);
          if (tb && !this.koTailChain.includes(tb)) this.koTailChain.push(tb);
        }
      }
      // Also append any trailing single-child tail bones past the last mapped bone
      let tip = this.koTailChain[this.koTailChain.length - 1];
      while (tip) {
        const childBones = tip.children.filter((c): c is THREE.Bone => c instanceof THREE.Bone);
        if (childBones.length === 1 && !this.koTailChain.includes(childBones[0])) {
          this.koTailChain.push(childBones[0]);
          tip = childBones[0];
        } else {
          break;
        }
      }
    }
  }

  /**
   * Marker at the tip of the last tail bone: the farthest rest-pose vertex it mainly drives,
   * so the floor-wrap solver knows that segment's length.
   */
  private buildTailTip(meshes: THREE.Mesh[]): THREE.Object3D | null {
    const tail = this.profile.bones.tail;
    const last =
      this.koTailChain[this.koTailChain.length - 1] ??
      this.bones.get(tail[tail.length - 1]);
    if (!last) return null;
    const origin = last.getWorldPosition(new THREE.Vector3());
    const best = new THREE.Vector3();
    let bestD = 0;
    const v = new THREE.Vector3();
    for (const mesh of meshes) {
      const sm = mesh as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) continue;
      const boneIdx = sm.skeleton.bones.indexOf(last);
      const pos = sm.geometry.attributes.position;
      const si = sm.geometry.attributes.skinIndex;
      const sw = sm.geometry.attributes.skinWeight;
      if (boneIdx < 0 || !si || !sw) continue;
      for (let i = 0; i < pos.count; i++) {
        let dom = -1;
        let domW = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w > domW) {
            domW = w;
            dom = si.getComponent(i, k);
          }
        }
        if (dom !== boneIdx) continue;
        v.fromBufferAttribute(pos, i).applyMatrix4(sm.matrixWorld);
        const d = v.distanceTo(origin);
        if (d > bestD) {
          bestD = d;
          best.copy(v);
        }
      }
    }
    if (bestD < 0.02) return null;
    const tip = new THREE.Object3D();
    tip.name = 'tailTip';
    // Stop a little short of the very tip, near the center line of the tail
    tip.position.copy(last.worldToLocal(best.lerp(origin, 0.1)));
    last.add(tip);
    tip.updateMatrixWorld(true);
    return tip;
  }

  /**
   * `sitUpright` tail: drop from the rump to the floor beside the haunch, then follow the floor
   * around the haunch and forward to the outside of the front paws (a circle behind the hips,
   * stretched into an ellipse that reaches the paws in front). Each tail bone is aimed at the
   * point of the path one segment length further on, blended in by `w`. A tail longer than the
   * path keeps going straight along the floor.
   */
  private wrapTailOnFloor(
    su: Pick<QuadrupedSitUpright, 'tailRadius' | 'tailFloorY' | 'tailCenterX' | 'tailStartDeg'> & {
      tailEndDeg?: number;
    },
    side: number,
    w: number,
    tipSway: number
  ): void {
    const names = this.profile.bones.tail;
    const bones = names.map((n) => this.bones.get(n)).filter((b): b is THREE.Bone => Boolean(b));
    if (bones.length === 0 || !this.tailTip) return;
    const path = this.tailPath;
    const n = path.length;
    const cx = this.hipPivot.x + (su.tailCenterX ?? 0.05);
    const cz = this.hipPivot.z;
    let pawX = cx + su.tailRadius;
    for (const leg of this.legs) if (leg.def.front) pawX = Math.max(pawX, leg.target.x);
    const reachFront = pawX + 0.03 - cx;
    bones[0].getWorldPosition(path[0]);
    const th0 = THREE.MathUtils.degToRad(su.tailStartDeg ?? 40);
    const th1 = THREE.MathUtils.degToRad(su.tailEndDeg ?? 165);
    for (let i = 1; i < n; i++) {
      const th = th0 + ((i - 1) / (n - 2)) * (th1 - th0);
      const c = Math.cos(th);
      path[i]
        .set(cx - (c > 0 ? su.tailRadius : reachFront) * c, su.tailFloorY, cz + side * su.tailRadius * Math.sin(th))
        .applyMatrix4(this.mSceneWorld);
    }
    let seg = 0;
    const joint = this.vA.copy(path[0]);
    for (let b = 0; b < bones.length; b++) {
      const bone = bones[b];
      const child = b + 1 < bones.length ? bones[b + 1] : this.tailTip;
      child.getWorldPosition(this.vB);
      const len = joint.distanceTo(this.vB);
      // March along the path to the first point one segment length away from this joint
      while (seg < n - 2 && path[seg + 1].distanceTo(joint) < len) seg++;
      const p0 = path[seg];
      const p1 = path[seg + 1];
      // Solve |p0 + t (p1 - p0) - joint| = len (t > 1 on the last segment extends the path)
      this.vDir.subVectors(p1, p0);
      this.vPerp.subVectors(p0, joint);
      const qa = this.vDir.lengthSq();
      const qb = 2 * this.vPerp.dot(this.vDir);
      const qc = this.vPerp.lengthSq() - len * len;
      const disc = Math.max(0, qb * qb - 4 * qa * qc);
      const tMax = seg === n - 2 ? Infinity : 1;
      const t = qa > 1e-12 ? THREE.MathUtils.clamp((-qb + Math.sqrt(disc)) / (2 * qa), 0, tMax) : 0;
      this.vC.copy(p0).addScaledVector(this.vDir, t);
      this.qTailFrom.copy(bone.quaternion);
      this.aimBone(bone, this.vB, this.vC);
      if (w < 0.999) bone.quaternion.slerp(this.qTailFrom, 1 - w);
      bone.updateMatrixWorld(true);
      child.getWorldPosition(joint);
    }
    // Lazy tip sway along the floor
    this.rotModel(bones[bones.length - 1], 0, tipSway * w, 0);
  }

  /** Model-space yaw the curled KO sleeper's face points toward (null until measured). */
  public getKoFaceYaw(): number | null {
    return this.koFaceYaw;
  }

  /** This cat's live skin and head, for another cat to lick (null while its model loads). */
  public getLickTarget(asleep: boolean): AllyLickTarget | null {
    const head = this.bones.get(this.profile.bones.head);
    if (!this.ready || !this.skinSurface || !head) return null;
    this.skinSurface.refresh();
    head.getWorldPosition(this.lickTargetInfo.head);
    return { surface: this.skinSurface, head: this.lickTargetInfo.head, asleep };
  }

  /** World units this cat should step forward (+) or back (-) to lick comfortably. */
  public getLickMiss(): number {
    return this.lickMiss;
  }

  public get loadState() {
    return this.failed ? 'failed' : this.ready ? 'ready' : 'loading';
  }

  public isReady(): boolean {
    return this.ready;
  }

  public resetTransient(): void {
    this.gaitPhase = 0;
    this.clipGaitPhase = 0;
    this.vSmooth = 0;
    this.gaitAmp = 0;
    this.jumpRiseLatched = 0;
    this.airULatched = 1;
    this.lastActionKey = '';
    this.wagPhase = 0;
    this.lickTouch = 0;
    this.lickSpotValid = false;
    this.lickMiss = 0;
    this.inertia?.reset();
    this.tailFollow?.reset();
  }

  /** Discrete action key: every change of it starts a motion-preserving pose transition. */
  private computeActionKey(inp: QuadrupedPoseInputs): string {
    if (!inp.alive) return 'ko';
    if (inp.bunnyGrabbed) return 'bunny-grabbed';
    if (inp.bunnyKick) {
      const { phase, t } = inp.bunnyKick;
      // Recovery goes from tumbling legs to planted paws half way through the roll back
      return phase === 'recover' && bunnyUnroll(t) < BUNNY_PLANT_AT ? 'bunny-recover-planted' : `bunny-${phase}`;
    }
    if (inp.kayakPaddle) return 'kayak-paddle';
    if (inp.kayakGunner) return 'kayak-gunner';
    if (inp.rampage) {
      const kind = inp.rampage.kitchen ? `carry-${inp.rampage.kitchen}` : 'rampage';
      if (inp.rampage.swingU !== null) return `${kind}-swing`;
      if (inp.rampage.slam > 0.05) return `${kind}-slam`;
      return kind;
    }
    if (inp.laser) return 'laser';
    if (inp.climb && inp.climb.active > 0.01) return 'climb';
    if ((inp.vomit ?? 0) > 0.05) return 'vomit';
    if ((inp.hissT ?? -1) >= 0) return 'hiss';
    if ((inp.yowlT ?? -1) >= 0) return 'yowl';
    if ((inp.heaterPlaceT ?? -1) >= 0) return 'heater';
    if ((inp.peeT ?? 99) < SCARE_PEE.poseDuration) return 'pee';
    if (inp.scratchU !== null) return `scratch-${inp.scratchSide}`;
    if (inp.pitch && inp.pitch.t !== null) return `pitch-${inp.pitch.side}`;
    if (inp.throwU !== null) return `throw-${inp.throwSide}`;
    if (inp.jumpAirU > 0 || inp.airborne > 0.15) return 'air';
    if (inp.jumpCrouch > 0.15) return 'crouch';
    if (inp.eat > 0.08) return 'eat';
    if ((inp.heal ?? 0) > 0.08) return inp.healAlly ? 'heal-ally' : 'heal-self';
    if (inp.hunt && inp.hunt.stalk > 0.08) return 'hunt';
    if (inp.loaf > 0.15) return 'loaf';
    return 'loco';
  }

  /** Seconds a transition takes to settle. Attacks stay snappy; settling down takes its time. */
  private transitionDurationFor(fromKey: string, toKey: string): number {
    if (toKey.startsWith('scratch-') || toKey.startsWith('throw-') || toKey.startsWith('pitch-')) return 0.13;
    if (toKey.endsWith('-swing') || toKey.endsWith('-slam')) return 0.13;
    if (toKey === 'crouch' || toKey === 'air') return 0.12;
    if (fromKey.startsWith('bunny-') && toKey.startsWith('bunny-')) return 0.14;
    // Waking up out of the sleeping curl
    if (fromKey === 'ko') return 0.6;
    if (toKey === 'ko') return 0.3;
    // Letting go of (or knocked off) the ladder: swing the body round out of the upright cling
    if (fromKey === 'climb') return 0.34;
    return toKey === 'loco' ? 0.32 : 0.24;
  }

  /** Blend the freshly computed target pose with the motion the body already has. */
  private applyPoseTransition(inp: QuadrupedPoseInputs): void {
    if (!this.inertia) return;
    const key = this.computeActionKey(inp);
    const changed = this.lastActionKey !== '' && key !== this.lastActionKey;
    let dur = changed ? this.transitionDurationFor(this.lastActionKey, key) : 0;
    // A throw out of a full wind-up starts exactly where the aim left the arm: let it whip freely
    if (key.startsWith('pitch-') && this.lastCock > 0.85) dur = 0;
    this.lastActionKey = key;
    this.lastCock = inp.pitch && inp.pitch.t === null ? inp.pitch.cock : 0;
    const dt = Math.min(Math.max(inp.animSimDt, 0), 0.05);
    if (inp.snapCrossfade) this.inertia.snap();
    this.inertia.update(dt, inp.snapCrossfade ? 0 : dur);
    this.tailFollow?.update(dt);
    this.alignedRoot.updateMatrixWorld(true);
  }

  // ---------------------------------------------------------------------------
  // Bone helpers (all angles/axes in aligned model space: +X forward, +Y up, +Z right)
  // ---------------------------------------------------------------------------

  /**
   * Rotate `bone` (and its subtree) about its own joint by model-space angles:
   * - `pitch` about +Z: + swings downward limbs forward, + raises the nose / tail-tip backward
   * - `yaw` about +Y: + turns toward the cat's left (-Z)
   * - `roll` about -X (backward axis): + swings downward limbs out toward the right (+Z)
   */
  private rotModel(
    bone: THREE.Bone | undefined | null,
    pitch: number,
    yaw: number,
    roll: number
  ): void {
    if (!bone || !bone.parent) return;
    if (Math.abs(pitch) < 1e-5 && Math.abs(yaw) < 1e-5 && Math.abs(roll) < 1e-5) {
      return;
    }
    bone.parent.getWorldQuaternion(this.qParentWorld);
    this.qParentModel.multiplyQuaternions(this.qSceneInv, this.qParentWorld);

    this.eulerScratch.set(-roll, yaw, pitch, 'YZX');
    this.qModelDelta.setFromEuler(this.eulerScratch);

    // qLocalDelta = qParentModel^-1 * qModelDelta * qParentModel
    this.qLocalDelta
      .copy(this.qParentModel)
      .invert()
      .multiply(this.qModelDelta)
      .multiply(this.qParentModel);

    bone.quaternion.premultiply(this.qLocalDelta);
    bone.updateMatrixWorld(true);
  }

  private rot(name: string | undefined, pitch: number, yaw: number, roll: number): void {
    if (!name) return;
    this.rotModel(this.bones.get(name), pitch, yaw, roll);
  }

  /**
   * Like `rotModel`, but applies `(pitch, yaw, roll)` in the currently rotated body's frame
   * (conjugated by `this.bodyDq`). Essential when the cat is rolled onto its side/back (e.g.
   * Bunny Kick) so `pitch > 0` still swings limbs toward the nose/belly and never into the floor.
   */
  private rotBody(
    bone: THREE.Bone | undefined | null,
    pitch: number,
    yaw: number,
    roll: number
  ): void {
    if (!bone || !bone.parent) return;
    if (Math.abs(pitch) < 1e-5 && Math.abs(yaw) < 1e-5 && Math.abs(roll) < 1e-5) {
      return;
    }
    bone.parent.getWorldQuaternion(this.qParentWorld);
    this.qParentModel.multiplyQuaternions(this.qSceneInv, this.qParentWorld);

    this.eulerScratch.set(-roll, yaw, pitch, 'YZX');
    this.qAim.setFromEuler(this.eulerScratch);
    // qModelDelta = bodyDq * qBodyLocal * bodyDq^-1
    this.qWorld.copy(this.bodyDq).invert();
    this.qModelDelta.copy(this.bodyDq).multiply(this.qAim).multiply(this.qWorld);

    this.qLocalDelta
      .copy(this.qParentModel)
      .invert()
      .multiply(this.qModelDelta)
      .multiply(this.qParentModel);

    bone.quaternion.premultiply(this.qLocalDelta);
    bone.updateMatrixWorld(true);
  }

  private rotB(name: string | undefined, pitch: number, yaw: number, roll: number): void {
    if (!name) return;
    this.rotBody(this.bones.get(name), pitch, yaw, roll);
  }

  /** Rotate `bone` so the world point `fromW` (in its subtree) swings onto the ray toward `toW`. */
  private aimBone(bone: THREE.Bone, fromW: THREE.Vector3, toW: THREE.Vector3): void {
    if (!bone.parent) return;
    bone.getWorldPosition(this.vTmp);
    this.vDir.subVectors(fromW, this.vTmp);
    this.vTmp2.subVectors(toW, this.vTmp);
    if (this.vDir.lengthSq() < 1e-12 || this.vTmp2.lengthSq() < 1e-12) return;
    this.vDir.normalize();
    this.vTmp2.normalize();
    this.qAim.setFromUnitVectors(this.vDir, this.vTmp2);
    bone.getWorldQuaternion(this.qWorld);
    this.qWorld.premultiply(this.qAim);
    bone.parent.getWorldQuaternion(this.qParentWorld);
    bone.quaternion.copy(this.qParentWorld.invert().multiply(this.qWorld));
    bone.updateMatrixWorld(true);
  }

  /**
   * Pose the whole skeleton by rotating the root about a model-space pivot and offsetting it.
   * Hind legs, spine, tail and (through the spine) front legs all follow.
   */
  private applyBodyTransform(
    pivotModel: THREE.Vector3,
    pitch: number,
    roll: number,
    yaw: number,
    offsetModel: THREE.Vector3
  ): void {
    const root = this.rootBone;
    if (!root) return;
    this.eulerScratch.set(-roll, yaw, pitch, 'YZX');
    this.bodyDq.setFromEuler(this.eulerScratch);
    this.bodyPivotNow.copy(pivotModel);
    this.bodyOffset.copy(offsetModel);

    // Convert pivot / rotation / offset into the root's parent space
    const P = this.vA.copy(pivotModel).applyMatrix4(this.rootParentFromModel);
    const dq = this.qModelDelta
      .copy(this.qRootParentFromModel)
      .multiply(this.bodyDq)
      .multiply(this.qLocalDelta.copy(this.qRootParentFromModel).invert());
    const off = this.vB
      .copy(offsetModel)
      .applyQuaternion(this.qRootParentFromModel)
      .multiplyScalar(this.rootParentScale);

    root.position.copy(this.rootRestPos).sub(P).applyQuaternion(dq).add(P).add(off);
    root.quaternion.copy(dq).multiply(this.rootRestQuat);
    root.updateMatrixWorld(true);
  }

  /** Map a rest-pose model-space point through the current body transform (for airborne tucks). */
  private bodyRelative(out: THREE.Vector3): THREE.Vector3 {
    return out
      .sub(this.bodyPivotNow)
      .applyQuaternion(this.bodyDq)
      .add(this.bodyPivotNow)
      .add(this.bodyOffset);
  }

  /** Solve one leg: scapula swing, 2-bone IK onto the wrist/hock target, then aim the paw. */
  private solveLeg(leg: LegRig, sit = 0, armGrip = 0, climbReach = 0): void {
    const effSit = leg.def.front ? sit * (1 - armGrip) : sit;
    // Scapula follows the reach so the shoulder joint travels with the stride;
    // when sitting upright, counter-rotate the scapula downward and gently lengthen the
    // front upper/lower arm segments so straight vertical front legs stay planted on y = 0.
    if (leg.scap) {
      const strideSwing = THREE.MathUtils.clamp(leg.dx * 2.8, -0.5, 0.5) * (1 - effSit);
      this.rotModel(leg.scap, strideSwing - (this.profile.sitUpright?.scapDrop ?? 0.72) * effSit, 0, 0);
    }
    const straightFront = Boolean(this.profile.sitUpright) && leg.def.front && armGrip < 0.05;
    if (leg.def.front && effSit > 0.001 && !straightFront) {
      const reachScale = 1 + (this.profile.sitFrontReach ?? 0.17) * effSit;
      leg.b.position.copy(leg.restBPos).multiplyScalar(reachScale);
      leg.c.position.copy(leg.restCPos).multiplyScalar(reachScale);
      leg.a.updateMatrixWorld(true);
    }

    // Wrist / hock target = toe target minus the (flexed) paw vector
    this.vFoot.copy(leg.restFoot).applyAxisAngle(this.zAxis, leg.flex);
    const tipW = this.vT.copy(leg.target).applyMatrix4(this.mSceneWorld);
    const midTargetW = this.vC
      .copy(leg.target)
      .sub(this.vFoot)
      .applyMatrix4(this.mSceneWorld);

    leg.a.getWorldPosition(this.vA);
    leg.b.getWorldPosition(this.vB);
    leg.c.getWorldPosition(this.vTmp2);
    let la = this.vA.distanceTo(this.vB);
    let lb = this.vB.distanceTo(this.vTmp2);
    // Sitting / kayaking: if a front paw still can't quite reach the floor or paddle shaft
    // (short-legged breeds), extend that arm gently so the paw stays locked onto the grip.
    if (leg.def.front && (effSit > 0.001 || armGrip > 0.001)) {
      const need = this.vA.distanceTo(midTargetW) / ((la + lb) * 0.999);
      // Upright sit: fit the arm length to the shoulder-to-paw distance so the front leg stands
      // dead straight (a longer arm would have to bend at the elbow, a shorter one can't reach)
      const fit = straightFront
        ? THREE.MathUtils.lerp(1, THREE.MathUtils.clamp(need, 0.85, 1.36), effSit)
        : 0;
      if (straightFront || need > 1) {
        const maxTopup = Math.max(SIT_FRONT_REACH_TOPUP * effSit, 0.34 * armGrip);
        const k = straightFront ? fit : Math.min(need, 1 + maxTopup);
        leg.b.position.multiplyScalar(k);
        leg.c.position.multiplyScalar(k);
        leg.a.updateMatrixWorld(true);
        leg.b.getWorldPosition(this.vB);
        leg.c.getWorldPosition(this.vTmp2);
        la = this.vA.distanceTo(this.vB);
        lb = this.vB.distanceTo(this.vTmp2);
      }
    } else if (climbReach > 0.001) {
      // Ladder: stretch a limb a touch when its rung is just out of reach so the paw still hooks on
      const need = this.vA.distanceTo(midTargetW) / ((la + lb) * 0.999);
      if (need > 1) {
        const k = Math.min(need, 1 + CLIMB.reachTopup * climbReach);
        leg.b.position.multiplyScalar(k);
        leg.c.position.multiplyScalar(k);
        leg.a.updateMatrixWorld(true);
        leg.b.getWorldPosition(this.vB);
        leg.c.getWorldPosition(this.vTmp2);
        la = this.vA.distanceTo(this.vB);
        lb = this.vB.distanceTo(this.vTmp2);
      }
    }

    // Bend direction (elbow back / knee forward) taken from the current unsolved chain
    this.vDir.subVectors(this.vTmp2, this.vA).normalize();
    this.vPole.subVectors(this.vB, this.vA);
    this.vPole.addScaledVector(this.vDir, -this.vPole.dot(this.vDir));
    if (leg.def.front && armGrip > 0.01) {
      // Natural kayaking / gun-grip elbow flare: bent slightly downward, backward & outward
      this.vX.set(-0.55, -0.45, leg.def.side * 0.65).transformDirection(this.mSceneWorld);
      this.vPole.lerp(this.vX, armGrip * 0.65);
    }
    const kneeOut = this.profile.sitUpright?.kneeOut;
    if (!leg.def.front && kneeOut !== undefined && effSit > 0.001) {
      this.vX.set(0.75, 0.55, leg.def.side * kneeOut).transformDirection(this.mSceneWorld);
      this.vPole.normalize().lerp(this.vX, effSit);
    }

    this.vDir.subVectors(midTargetW, this.vA);
    let d = this.vDir.length();
    if (d < 1e-6) return;
    this.vDir.divideScalar(d);
    d = THREE.MathUtils.clamp(d, Math.abs(la - lb) + 1e-5, (la + lb) * 0.999);

    this.vPerp.copy(this.vPole).addScaledVector(this.vDir, -this.vPole.dot(this.vDir));
    if (this.vPerp.lengthSq() < 1e-12) {
      this.vPerp.set(leg.def.front ? -1 : 1, 0, 0).transformDirection(this.mSceneWorld);
      this.vPerp.addScaledVector(this.vDir, -this.vPerp.dot(this.vDir));
    }
    this.vPerp.normalize();

    const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    // Desired knee/elbow position
    this.vPole
      .copy(this.vA)
      .addScaledVector(this.vDir, la * cosA)
      .addScaledVector(this.vPerp, la * sinA);
    // Reachable wrist/hock position
    midTargetW.copy(this.vA).addScaledVector(this.vDir, d);

    this.aimBone(leg.a, this.vB, this.vPole);
    leg.c.getWorldPosition(this.vTmp2);
    this.aimBone(leg.b, this.vTmp2, midTargetW);
    leg.tip.getWorldPosition(this.vTmp2);
    this.aimBone(leg.c, this.vTmp2, tipW);
    // Synthesized virtual tips are never reset to a rest pose, so only turn real toe bones
    if (leg.toeFlat > 1e-4 && this.restQuats.has(leg.tip)) this.rotModel(leg.tip, -leg.toeFlat, 0, 0);
    if (!leg.def.front && kneeOut !== undefined && effSit > 0.001 && this.restQuats.has(leg.tip)) {
      // Turned-out knees also roll the foot, so put the toes back flat on the floor
      const parent = leg.tip.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
      const flat = this.alignedRoot.getWorldQuaternion(new THREE.Quaternion()).multiply(leg.toeRest).premultiply(parent);
      leg.tip.quaternion.slerp(flat, effSit);
      leg.tip.updateMatrixWorld(true);
    }
  }

  public update(inp: QuadrupedPoseInputs): void {
    if (!this.ready || !this.clonedScene) return;

    // 1. Reset all bones to the symmetric standing bind pose
    this.clipLayer?.resetPositions();
    for (const [bone, restQ] of this.restQuats.entries()) {
      bone.quaternion.copy(restQ);
    }
    if (this.rootBone) {
      this.rootBone.position.copy(this.rootRestPos);
    }
    // Long torso while standing/moving, easing back to the modeled length to sit or curl up
    const stretchW = inp.alive
      ? 1 - THREE.MathUtils.clamp(inp.sit, 0, 1)
      : 1 - THREE.MathUtils.clamp(inp.koProgress, 0, 1);
    for (const t of this.torsoBones) t.bone.position.lerpVectors(t.compact, t.long, stretchW);
    if (this.headReach) this.headReach.bone.position.copy(this.headReach.rest);
    for (const leg of this.legs) {
      leg.b.position.copy(leg.restBPos);
      leg.c.position.copy(leg.restCPos);
      leg.toeFlat = 0;
      leg.restTip.copy(leg.restTipBase);
      leg.restTip.x += leg.stretchDx * stretchW;
    }

    this.modelPivot.position.set(0, 0, 0);
    this.modelPivot.rotation.set(0, 0, 0);
    this.group.updateWorldMatrix(true, false);
    this.alignedRoot.updateMatrixWorld(true);
    this.alignedRoot.getWorldQuaternion(this.qSceneInv).invert();

    this.laserGripValid = false;
    this.paddleGripValid = false;
    this.gunGripValid = false;
    if (!inp.alive) {
      this.updateKo(inp);
      this.applyPoseTransition(inp);
    } else {
      this.updateAlive(inp);
    }

    // Optional authored shape keys. Three applies them in bind space before skinning.
    for (const mesh of this.poseMorphs) {
      const { Blink, SitRelax } = mesh.morphTargetDictionary!;
      const weights = mesh.morphTargetInfluences!;
      if (SitRelax !== undefined) {
        weights[SitRelax] = inp.alive ? smoothstep(0.35, 1, inp.sit) : 0;
      }
      if (Blink !== undefined) {
        // Short closing phase, slower reopening. Offset each cat's blink from the others.
        const t = (inp.time + inp.playerId * 1.7) % 5;
        weights[Blink] = inp.alive
          ? smoothstep(2.62, 2.71, t) * (1 - smoothstep(2.75, 2.93, t))
          : 1;
      }
    }

    // PBR Hurt Flash, Cozy Space Heater Glow & Wet Fur Sheen
    const warmGlow = THREE.MathUtils.clamp(inp.heaterWarm ?? 0, 0, 1);
    for (const entry of this.materials) {
      if (inp.hurt > 0.01) {
        entry.mat.emissive.setRGB(0.85, 0.22, 0.14);
        entry.mat.emissiveIntensity = inp.hurt * 0.52;
      } else if (warmGlow > 0.01) {
        entry.mat.emissive.setRGB(0.95, 0.34, 0.1);
        entry.mat.emissiveIntensity =
          warmGlow * (0.055 + 0.02 * Math.sin(inp.time * 5.2 + inp.playerId));
      } else {
        entry.mat.emissive.setRGB(0, 0, 0);
        entry.mat.emissiveIntensity = 0;
      }
      entry.mat.roughness = Math.max(
        0.22,
        entry.baseRoughness * (1 - inp.wet * 0.48)
      );
    }
  }

  /**
   * Curled-up sleeping cat KO pose:
   * Settles snugly onto the floor, bends every spine, neck, and head bone smoothly into a
   * closed donut/croissant circle (nose tucked back toward the haunch), folds all four paws
   * inside the curl, and wraps the full tail tightly around the outer floor rim to close the ring.
   */
  private updateKo(inp: QuadrupedPoseInputs): void {
    const B = this.profile.bones;
    this.lickTongueGroup.visible = false;
    this.vomitMouth.visible = false;
    this.hissFangs.visible = false;
    this.hideScratcher();

    const k = THREE.MathUtils.clamp(inp.koProgress, 0, 1);
    const e = smoothstep(0, 1, k);
    const breath = Math.sin(inp.time * 1.9 + inp.playerId * 1.9);
    const breathAmt = (breath * 0.5 + 0.5) * e;

    // 1. Settle torso low onto the floor with a cozy inward snuggle roll (-Z is curl center),
    //    shifting +Z slightly so the finished sleeping circle stays centered under the player tag.
    const nudge = (inp.lickedNudge ?? 0) * e;
    const bodyPitch = 0.08 * e;
    const bodyRoll = -0.34 * e + 0.014 * nudge;
    this.bodyOffset.set(
      0.02 * e,
      -this.sleepDropY * 1.06 * e + 0.008 * breathAmt,
      0.13 * e
    );
    this.applyBodyTransform(this.bodyPivot, bodyPitch, bodyRoll, 0, this.bodyOffset);

    // Helper: apply local pitch (nose up/down) and roll around a bone's ALREADY-yawed frame
    // so bending stays cleanly aligned with the floor at every point around the 240° circle.
    const rotCurved = (
      bone: THREE.Bone | undefined | null,
      accYaw: number,
      pitchRad: number,
      yawRad: number,
      rollRad: number
    ): void => {
      if (!bone) return;
      const ca = Math.cos(accYaw);
      const sa = Math.sin(accYaw);
      const bPitch = pitchRad * ca + rollRad * sa;
      const bRoll = -pitchRad * sa + rollRad * ca;
      this.rotBody(bone, bPitch, yawRad, bRoll);
    };

    // 2. Smoothly distribute a ~150° back curl across EVERY torso spine bone (zero kinks!)
    let accYaw = 0;
    const spineN = this.koTorsoSpine.length;
    if (spineN > 0) {
      const totalSpineYaw = 2.62 * e; // ~150° smooth round curl across the back
      const totalSpinePitch = -0.10 * e + 0.03 * breathAmt;
      const totalSpineRoll = -0.16 * e;
      // Weight slightly fuller across mid-back so the circle rounds evenly without pinching chest
      let wSum = 0;
      const weights: number[] = [];
      for (let i = 0; i < spineN; i++) {
        const u = spineN > 1 ? i / (spineN - 1) : 0.5;
        const w = 0.85 + 0.3 * Math.sin(u * Math.PI);
        weights.push(w);
        wSum += w;
      }
      for (let i = 0; i < spineN; i++) {
        const share = weights[i] / wSum;
        const stepYaw = totalSpineYaw * share;
        rotCurved(
          this.koTorsoSpine[i],
          accYaw,
          totalSpinePitch * share,
          stepYaw,
          totalSpineRoll * share
        );
        accYaw += stepYaw;
      }
    }

    // 3. Continue curling neck & head right back toward the haunch/tail (~240° total!)
    const headBone = this.bones.get(B.head);
    const neckN = this.koNeckChain.length;
    if (neckN > 0) {
      const totalNeckYaw = 0.92 * e; // ~53°
      const totalNeckPitch = -0.3 * e; // lowers the head gently toward the tucked paws
      const totalNeckRoll = -0.18 * e;
      for (let i = 0; i < neckN; i++) {
        const share = 1 / neckN;
        const stepYaw = totalNeckYaw * share;
        rotCurved(
          this.koNeckChain[i],
          accYaw,
          totalNeckPitch * share,
          stepYaw,
          totalNeckRoll * share
        );
        accYaw += stepYaw;
      }
      // Head rests on the curl with the sleepy face turned up & out (the renderer then turns the
      // whole circle so this face looks toward the camera) instead of burying the nose underneath
      rotCurved(
        headBone,
        accYaw,
        0.2 * e + 0.025 * breathAmt,
        -0.15 * e,
        0.5 * e // cheek rolled up so the face (not the crown) shows
      );
    } else if (headBone) {
      // Single-bone neck+head rigs: combine cleanly without over-twisting
      rotCurved(
        headBone,
        accYaw,
        -0.3 * e + 0.025 * breathAmt,
        0.6 * e,
        0.4 * e
      );
    }

    // Relaxed sleeping ears
    if (B.earL) this.rotB(B.earL, -0.06 * e, 0, -0.24 * e);
    if (B.earR) this.rotB(B.earR, -0.06 * e, 0, 0.24 * e);

    // Measure live curled circle center in aligned model space so legs & tail fit EVERY breed
    this.alignedRoot.updateMatrixWorld(true);
    this.mSceneWorld.copy(this.alignedRoot.matrixWorld);
    this.mInv.copy(this.mSceneWorld).invert();

    const tail0 = this.koTailChain[0];
    const tailBaseM = tail0
      ? tail0.getWorldPosition(this.koTailBaseM).applyMatrix4(this.mInv)
      : this.koTailBaseM.set(-0.22, 0.18, 0.12);
    const midSpine = this.koTorsoSpine[Math.floor(this.koTorsoSpine.length * 0.5)];
    const midBackM = midSpine
      ? midSpine.getWorldPosition(this.koMidBackM).applyMatrix4(this.mInv)
      : this.koMidBackM.set(0.14, 0.18, 0.02);
    const headRef = this.noseAnchor ?? headBone;
    const headM = headRef
      ? headRef.getWorldPosition(this.koHeadM).applyMatrix4(this.mInv)
      : this.koHeadM.set(-0.02, 0.12, -0.16);

    // Circle center from the rump, mid-back and skull (not the nose, so lifting the sleeping
    // face toward the camera doesn't drag the paws and tail wrap off-center)
    const skullM = headBone
      ? headBone.getWorldPosition(this.koSkullM).applyMatrix4(this.mInv)
      : this.koSkullM.copy(headM);
    const cx = (tailBaseM.x + midBackM.x + skullM.x) / 3;
    const cz = (tailBaseM.z + midBackM.z + skullM.z) / 3;

    // Record which way the sleeping face points (skull -> nose) so the renderer can turn it to camera
    if (this.noseAnchor && headBone) {
      const fdx = headM.x - skullM.x;
      const fdz = headM.z - skullM.z;
      if (fdx * fdx + fdz * fdz > 1e-8) this.koFaceYaw = Math.atan2(-fdz, fdx);
    }

    // 4. Tuck all four paws cleanly INSIDE the curled circle via 2-bone IK (works identically on
    //    both Standard Blender rigs and Tripo rigs, so zero legs ever poke outside the circle!)
    for (const leg of this.legs) {
      const s = leg.def.side;
      leg.dx = 0;
      leg.flex = 0;
      // Aim every paw right into the cozy hollow center under the curled belly & chin
      const tx = cx + (leg.def.front ? 0.02 : -0.04) + s * 0.015;
      const ty = 0.045;
      const tz = cz + (leg.def.front ? -0.02 : 0.02) + s * 0.015;
      leg.target.set(
        THREE.MathUtils.lerp(leg.restTip.x, tx, e),
        THREE.MathUtils.lerp(leg.restTip.y, ty, e),
        THREE.MathUtils.lerp(leg.restTip.z, tz, e)
      );
      this.solveLeg(leg, 0);
    }

    // Tuck single-bone hind legs (when present) snugly into the haunch
    for (const { hip } of this.singleBoneLegs) {
      this.rot(hip.name, -1.05 * e, 0, 0);
      hip.scale.setScalar(1 - 0.2 * e);
    }

    // 5. Wrap the entire tail snugly along the OUTER floor rim to visibly close the circle!
    this.wrapKoTailCircle(e, breath, cx, cz, tailBaseM);
  }

  /**
   * Lay the sleeping cat's tail softly on the floor and sweep it around the open (-X / -Z) side
   * of the curled body along the visible outer rim right up to the tucked nose, completing a circle.
   */
  private wrapKoTailCircle(
    e: number,
    breath: number,
    cx: number,
    cz: number,
    tailBaseM: THREE.Vector3
  ): void {
    const bones = this.koTailChain;
    if (bones.length === 0 || e < 0.001) return;

    const baseDist = Math.hypot(tailBaseM.x - cx, tailBaseM.z - cz);
    // Keep the wrapped tail right along the visible outer perimeter of the curled body
    const radius = THREE.MathUtils.clamp(Math.max(baseDist, 0.2), 0.2, 0.28);
    const floorY = Math.max(0.05, this.profile.sitUpright?.tailFloorY ?? 0.05);

    const th0 = Math.atan2(tailBaseM.z - cz, tailBaseM.x - cx);
    // Spine curls clockwise in (X, Z) from rump -> +X -> head (-Z), so sweeping +angle
    // in (X, Z) carries the tail straight across the open gap along the outer rim past the nose!
    const sweep = 4.2; // ~240° wrap hugging the body and tucking in under the sleepy face
    const path = this.tailPath;
    const n = path.length;
    bones[0].getWorldPosition(path[0]);
    for (let i = 1; i < n; i++) {
      const s = i / (n - 1);
      const th = th0 + s * sweep;
      const r = THREE.MathUtils.lerp(baseDist, radius, smoothstep(0, 0.25, s));
      const y = THREE.MathUtils.lerp(tailBaseM.y, floorY, smoothstep(0, 0.26, s));
      path[i]
        .set(cx + Math.cos(th) * r, y, cz + Math.sin(th) * r)
        .applyMatrix4(this.mSceneWorld);
    }

    let seg = 0;
    const joint = this.vA.copy(path[0]);
    for (let b = 0; b < bones.length; b++) {
      const bone = bones[b];
      const child = b + 1 < bones.length ? bones[b + 1] : this.tailTip;
      if (!child) break;
      child.getWorldPosition(this.vB);
      const len = joint.distanceTo(this.vB);
      if (len < 1e-4) continue;
      while (seg < n - 2 && path[seg + 1].distanceTo(joint) < len) seg++;
      const p0 = path[seg];
      const p1 = path[seg + 1];
      this.vDir.subVectors(p1, p0);
      this.vPerp.subVectors(p0, joint);
      const qa = this.vDir.lengthSq();
      const qb = 2 * this.vPerp.dot(this.vDir);
      const qc = this.vPerp.lengthSq() - len * len;
      const disc = Math.max(0, qb * qb - 4 * qa * qc);
      const tMax = seg === n - 2 ? Infinity : 1;
      const t = qa > 1e-12 ? THREE.MathUtils.clamp((-qb + Math.sqrt(disc)) / (2 * qa), 0, tMax) : 0;
      this.vC.copy(p0).addScaledVector(this.vDir, t);
      this.qTailFrom.copy(bone.quaternion);
      this.aimBone(bone, this.vB, this.vC);
      if (e < 0.999) bone.quaternion.slerp(this.qTailFrom, 1 - e);
      bone.updateMatrixWorld(true);
      child.getWorldPosition(joint);
    }

    // Gentle sleepy tail-tip breath sway
    const tipBone = bones[bones.length - 1];
    if (tipBone) this.rotModel(tipBone, 0, 0.04 * breath * e, 0);
  }

  /**
   * Coco's Bunny Kick:
   * - wiggle: flat predatory crouch with a head-stabilized 16 Hz butt wiggle
   * - pounce: soaring tackle with front paws stretched wide like grappling hooks
   * - kick / whiff: rolled onto back/side, front paws bear-hugging, hind legs jackhammering at 12 Hz
   * - launch: brief deep double-leg coil, then explosive simultaneous springboard shove
   * - recover: brisk roll back onto all fours + cute fluff shake
   */
  private updateBunnyKick(phase: BunnyKickPhase, t: number): void {
    const B = this.profile.bones;
    this.hideScratcher();
    this.lickTongueGroup.visible = false;
    this.vomitMouth.visible = false;
    this.hissFangs.visible = false;

    if (phase === 'wiggle') {
      const u = THREE.MathUtils.clamp(t / BUNNY_KICK.wiggleDur, 0, 1);
      const e = smoothstep(0, 0.35, u);
      const wig = Math.sin(t * Math.PI * 2 * 16) * e;
      this.bodyOffset.set(-0.03 * e, -0.13 * e, 0);
      this.applyBodyTransform(this.bodyPivot, -0.18 * e, 0.24 * wig, 0.16 * wig, this.bodyOffset);
      // Counter-twist spine & stabilize head so Coco's eyes stay locked straight ahead while her butt wiggles!
      this.rot(B.spine0, 0.16 * e, -0.22 * wig, -0.14 * wig);
      this.rot(B.spine1, -0.18 * e, -0.12 * wig, -0.1 * wig);
      this.rot(B.neck, 0.22 * e, -0.06 * wig, -0.08 * wig);
      this.rot(B.head, 0.12 * e, 0, -0.06 * wig);
      this.rot(B.tail[0], -0.52 * e, 0.25 * wig, 0);
      this.rot(B.tail[1], -0.12 * e, 0.4 * Math.sin(t * 28) * e, 0);
      this.rot(B.tail[2], 0.05 * e, 0.65 * Math.sin(t * 28 - 0.5) * e, 0);
      this.rot(B.tail[3], 0.1 * e, 0.7 * Math.sin(t * 28 - 1.0) * e, 0);
      this.alignedRoot.updateMatrixWorld(true);
      this.mSceneWorld.copy(this.alignedRoot.matrixWorld);
      for (const leg of this.legs) {
        leg.target.copy(leg.restTip);
        leg.target.x += leg.def.front ? 0.03 * e : -0.03 * e;
        leg.dx = 0;
        leg.flex = leg.def.front ? -0.15 * e : 0.78 * e;
        this.solveLeg(leg, 0);
      }
      return;
    }

    if (phase === 'pounce') {
      const u = THREE.MathUtils.clamp(t / BUNNY_KICK.pounceDur, 0, 1);
      const pitch = THREE.MathUtils.lerp(0.34, -0.24, smoothstep(0, 1, u));
      this.bodyOffset.set(0.02, 0.04 * Math.sin(u * Math.PI), 0);
      this.applyBodyTransform(this.bodyPivot, pitch, 0, 0, this.bodyOffset);
      this.rot(B.spine0, -0.1, 0, 0);
      this.rot(B.spine1, 0.14, 0, 0);
      this.rot(B.neck, 0.18 - pitch * 0.5, 0, 0);
      this.rot(B.head, 0.12, 0, 0);
      this.rot(B.tail[0], -0.78, 0, 0);
      this.rot(B.tail[1], -0.25, 0, 0);
      for (const leg of this.legs) {
        const s = leg.def.side;
        if (leg.def.front) {
          // Front paws outstretched wide forward like grappling hooks
          this.rotModel(leg.a, 1.38, -s * 0.24, s * 0.34);
          this.rotModel(leg.b, -0.26, 0, 0);
          this.rotModel(leg.c, 0.28, 0, 0);
        } else {
          // Hind legs trailing like a launched torpedo
          this.rotModel(leg.a, -0.92 + 0.38 * u, 0, s * 0.12);
          this.rotModel(leg.b, -0.18, 0, 0);
          this.rotModel(leg.c, -0.32, 0, 0);
        }
      }
      return;
    }

    if (phase === 'kick' || phase === 'whiff' || phase === 'launch') {
      const rollIn = phase === 'launch' ? 1 : smoothstep(0, 0.09, t);
      const isLaunch = phase === 'launch';
      const postShove = isLaunch && t >= BUNNY_KICK.launchCoilDur;
      const shoveU = postShove
        ? smoothstep(BUNNY_KICK.launchCoilDur, BUNNY_KICK.launchCoilDur + 0.045, t)
        : 0;
      // The shove unwinds the coil (it must not drop out the moment the shove starts)
      const coilU = postShove ? 1 - shoveU : isLaunch ? smoothstep(0, BUNNY_KICK.launchCoilDur, t) : 0;

      const kickFreq = phase === 'whiff' ? 13.5 : 12.0;
      const rollDrop = this.profile.bunnyRollDrop ?? 0.09;
      const jiggle = isLaunch ? 0 : Math.sin(t * Math.PI * 2 * kickFreq) * 0.025 * rollIn;

      // Roll onto her left side/back (~102 deg, bodyRoll = -1.78) so her belly, snow-white
      // bear-hugging paws and 12 Hz kicking hind feet face up/forward clearly toward the camera!
      const bodyRoll = -1.78 * rollIn;
      const bodyPitch = (0.16 + 0.14 * coilU - 0.2 * shoveU) * rollIn + jiggle;
      const bodyYaw = (isLaunch ? 0 : Math.sin(t * 17) * 0.06) * rollIn;
      this.bodyOffset.set(
        (0.02 - 0.08 * shoveU) * rollIn,
        -rollDrop * rollIn + jiggle * 0.35,
        0
      );
      this.applyBodyTransform(this.bodyPivot, bodyPitch, bodyRoll, bodyYaw, this.bodyOffset);

      // Fierce C-crunch spine & lifted chin so Coco's face & ears stay cleanly above the floor!
      const chomp = isLaunch ? 0 : Math.sin(t * 24) * 0.16 * rollIn;
      this.rotB(B.spine0, (-0.16 - 0.12 * coilU + 0.18 * shoveU) * rollIn, 0.06 * Math.sin(t * 18) * rollIn, 0);
      this.rotB(B.spine1, (-0.18 - 0.1 * coilU + 0.2 * shoveU) * rollIn, 0, 0);
      this.rotB(B.neck, (0.18 + 0.12 * shoveU) * rollIn, chomp * 0.5, 0);
      this.rotB(B.head, (0.2 + 0.14 * shoveU) * rollIn, chomp, Math.sin(t * 20) * 0.1 * rollIn);

      // Tail thrashing furiously behind her
      const tailWhip = Math.sin(t * 21) * rollIn;
      this.rotB(B.tail[0], -0.45 * rollIn, 0.65 * tailWhip, 0);
      this.rotB(B.tail[1], -0.15 * rollIn, 0.55 * Math.sin(t * 21 - 0.6) * rollIn, 0);
      this.rotB(B.tail[2], 0, 0.55 * Math.sin(t * 21 - 1.2) * rollIn, 0);
      this.rotB(B.tail[3], 0, 0.55 * Math.sin(t * 21 - 1.8) * rollIn, 0);

      for (const leg of this.legs) {
        const s = leg.def.side;
        if (leg.def.front) {
          // Bear-hug clamp reaching straight forward (+X) around the opponent's torso!
          const hug = 1 - shoveU;
          const clutch = isLaunch ? 0 : Math.sin(t * 16 + s) * 0.08;
          this.rotBody(
            leg.a,
            (1.45 * hug + 0.75 * shoveU + clutch) * rollIn,
            -s * (0.36 * hug - 0.28 * shoveU) * rollIn,
            s * (-0.24 * hug + 0.52 * shoveU) * rollIn
          );
          this.rotBody(leg.b, (0.38 * hug - 0.2 * shoveU) * rollIn, 0, -s * 0.16 * hug * rollIn);
          this.rotBody(leg.c, 0.28 * hug * rollIn, 0, 0);
        } else {
          // BLISTERING RABBIT KICKS firing straight forward into the opponent's belly!
          let hipP: number;
          let kneeP: number;
          let hockP: number;
          let hipRoll: number;
          if (isLaunch) {
            if (!postShove) {
              // Deep symmetrical springboard coil right before the big shove
              hipP = THREE.MathUtils.lerp(1.05, 0.78, coilU);
              kneeP = THREE.MathUtils.lerp(-1.2, -1.48, coilU);
              hockP = THREE.MathUtils.lerp(0.95, 1.22, coilU);
              hipRoll = s * 0.1;
            } else {
              // Explosive double-leg springboard extension launching the victim!
              hipP = THREE.MathUtils.lerp(0.78, 2.05, shoveU);
              kneeP = THREE.MathUtils.lerp(-1.48, 0.18, shoveU);
              hockP = THREE.MathUtils.lerp(1.22, -0.52, shoveU);
              hipRoll = s * THREE.MathUtils.lerp(0.1, 0.24, shoveU);
            }
          } else {
            // 12 Hz rapid-fire piston kicks, left & right offset by 0.20 cycle
            const cyc = t * kickFreq + (s > 0 ? 0.2 : 0);
            const raw = 0.5 - 0.5 * Math.cos(cyc * Math.PI * 2);
            const k = Math.pow(raw, 0.72);
            hipP = THREE.MathUtils.lerp(0.82, 2.02, k);
            kneeP = THREE.MathUtils.lerp(-1.45, 0.22, k);
            hockP = THREE.MathUtils.lerp(1.12, -0.48, k);
            hipRoll = s * (0.08 + 0.14 * k);
          }
          this.rotBody(leg.a, hipP * rollIn, -s * 0.08 * rollIn, hipRoll * rollIn);
          this.rotBody(leg.b, kneeP * rollIn, 0, 0);
          this.rotBody(leg.c, hockP * rollIn, 0, 0);
        }
      }
      return;
    }

    // phase === 'recover': brisk roll back onto all fours + cute fluff-shake!
    const u = THREE.MathUtils.clamp(t / BUNNY_KICK.recoverDur, 0, 1);
    const unroll = bunnyUnroll(t);
    const shakeEnv = u > 0.42 ? Math.sin(THREE.MathUtils.clamp((u - 0.42) / 0.58, 0, 1) * Math.PI) : 0;
    const shake = Math.sin(u * 38) * 0.22 * shakeEnv;
    this.bodyOffset.set(0, -(this.profile.bunnyRollDrop ?? 0.09) * unroll, 0);
    this.applyBodyTransform(this.bodyPivot, 0.16 * unroll, -1.78 * unroll + shake, 0, this.bodyOffset);
    this.rotB(B.neck, 0, 0, shake * 1.2);
    this.rotB(B.head, 0.08 * (1 - unroll), 0, shake * 1.5);
    this.rotB(B.tail[0], -0.25 * unroll, shake * 2.2, 0);
    if (unroll < BUNNY_PLANT_AT) {
      this.alignedRoot.updateMatrixWorld(true);
      this.mSceneWorld.copy(this.alignedRoot.matrixWorld);
      for (const leg of this.legs) {
        leg.target.copy(leg.restTip);
        leg.dx = 0;
        leg.flex = 0;
        this.solveLeg(leg, 0);
      }
    } else {
      for (const leg of this.legs) {
        this.rotBody(leg.a, 0.6 * unroll, 0, leg.def.side * 0.22 * unroll);
        this.rotBody(leg.b, -0.45 * unroll, 0, 0);
      }
    }
  }

  /**
   * Grabbed victim animation while Coco is bunny-kicking their belly:
   * rolled onto their side/back facing Coco, all 4 paws flailing wildly in the air, head recoiling!
   */
  private updateBunnyGrabbed(inp: QuadrupedPoseInputs, hitAge: number): void {
    const B = this.profile.bones;
    this.hideScratcher();
    this.lickTongueGroup.visible = false;
    this.vomitMouth.visible = false;
    const t = inp.time;
    const recoil = Math.exp(-Math.max(0, hitAge) * 14);
    const squirm = Math.sin(t * 22 + inp.playerId);

    this.bodyOffset.set(-0.075 * recoil, -0.12 + 0.03 * recoil, 0.015 * squirm);
    this.applyBodyTransform(
      this.bodyPivot,
      0.14 - 0.14 * recoil,
      1.48 + 0.14 * squirm - 0.18 * recoil,
      0.08 * Math.cos(t * 19),
      this.bodyOffset
    );
    this.rotB(B.spine0, 0.14 + 0.2 * recoil, 0.1 * squirm, 0);
    this.rotB(B.spine1, 0.16 + 0.22 * recoil, -0.12 * squirm, 0);
    this.rotB(B.neck, 0.24 + 0.34 * recoil, 0.18 * Math.sin(t * 18), 0.14 * squirm);
    this.rotB(B.head, 0.22 + 0.38 * recoil, 0.24 * Math.sin(t * 21), -0.16 * squirm);

    // Startled open-mouth gasp on each kick thump
    this.updateHissMouth(0.45 * recoil + 0.15, squirm * 0.4);

    // Tail whipping in distress
    this.rotB(B.tail[0], 0.35, 0.7 * Math.sin(t * 24), 0.2);
    this.rotB(B.tail[1], 0.2, 0.65 * Math.sin(t * 24 - 0.7), 0);
    this.rotB(B.tail[2], 0.15, 0.6 * Math.sin(t * 24 - 1.4), 0);

    // All 4 legs flailing helplessly in the air in body-local axes!
    for (const leg of this.legs) {
      const s = leg.def.side;
      if (leg.def.front) {
        const flail = Math.sin(t * 27 + s * 1.5);
        this.rotBody(leg.a, 0.85 + 0.5 * flail, s * 0.24, s * (0.42 + 0.22 * Math.cos(t * 23 + s)));
        this.rotBody(leg.b, -0.5 - 0.4 * Math.cos(t * 27 + s), 0, 0);
        this.rotBody(leg.c, 0.32 * flail, 0, 0);
      } else {
        const flail = Math.sin(t * 29 + s * 2.1 + 1.0);
        this.rotBody(leg.a, 0.45 + 0.6 * flail, s * 0.18, s * (0.38 + 0.22 * Math.sin(t * 25)));
        this.rotBody(leg.b, -0.55 + 0.42 * flail, 0, 0);
        this.rotBody(leg.c, 0.35 - 0.45 * flail, 0, 0);
      }
    }
  }

  private updateAlive(inp: QuadrupedPoseInputs): void {
    // Coco's Bunny Kick caster choreography & pinned victim flail take full body ownership
    if (inp.bunnyKick && inp.bunnyKick.phase !== 'none') {
      this.updateBunnyKick(inp.bunnyKick.phase, inp.bunnyKick.t);
      this.applyPoseTransition(inp);
      return;
    }
    if (inp.bunnyGrabbed) {
      this.updateBunnyGrabbed(inp, inp.bunnyGrabbed.hitAge);
      this.applyPoseTransition(inp);
      return;
    }
    const B = this.profile.bones;
    const dt = Math.max(0, inp.animSimDt);
    const sit = inp.sit;
    const loaf = inp.loaf;
    const eat = inp.eat;
    const heal = THREE.MathUtils.clamp(inp.heal ?? 0, 0, 1);
    const healPhase = inp.healPhase ?? 0;
    const gSide: -1 | 1 = inp.healSide ?? 1;
    const healAlly = Boolean(inp.healAlly);
    const allyHeal = healAlly ? heal : 0;
    // With the muzzle on the other cat's fur, `applyAllyLick` places the head; the fixed bow below
    // is only for licking toward a cat that is out of reach
    if (allyHeal < 0.01) {
      this.lickTouch = 0;
      this.lickSpotValid = false;
    }
    const lickFree = 1 - this.lickTouch;
    const allyLow = allyHeal * THREE.MathUtils.clamp(inp.healAllyLow ?? 0, 0, 1) * lickFree;
    const vomit = THREE.MathUtils.clamp(inp.vomit ?? 0, 0, 1);
    const vb = vomitBeats(inp.vomitT ?? 0);
    const vArch = vb.arch * vomit;
    const vThrust = vb.thrust * vomit;
    const vGulp = vb.gulp * vomit;
    // Seated heave (profiles with `vomitSit`; the cast sits the cat down): the standing crouch
    // terms fade out as she sits, and the hunched-sit terms fade in
    const vs = this.profile.vomitSit;
    const vSeated = vs ? THREE.MathUtils.clamp(sit, 0, 1) : 0;
    const vSit = vomit * vSeated;
    const vStand = vomit - vSit;
    // Standing, the hump rides up the back and the thrust drops the head; seated, the hump curls
    // the back forward and the thrust pushes the head out
    const vArchStand = vArch * (1 - vSeated);
    const vThrustStand = vThrust * (1 - vSeated);
    // Fast effort shudder through the thrust
    const vShudder = Math.sin(inp.time * 62) * vThrust * (vb.mega ? 1.6 : 1);
    // Scaredy Pee: startle arch, squat, bury-kicks, and a nervous tremble for the whole aura
    const pb = peeBeats(inp.peeT ?? 99);
    const pStartle = Math.max(pb.startle, THREE.MathUtils.clamp(inp.scareJolt ?? 0, 0, 1));
    const pSquat = pb.squat;
    const pKick = pb.kick;
    const scared = THREE.MathUtils.clamp(inp.scared ?? 0, 0, 1) * (1 - pSquat);
    const pQuiver = Math.sin(inp.time * 55 + inp.playerId) * (0.6 * pSquat + 0.35 * pStartle);
    const tremble = Math.sin(inp.time * 41 + inp.playerId * 1.3) * scared;
    // Hissteria: puffed up and arched, mouth wide, head thrust forward, shaking with rage
    const hb = hissBeats(inp.hissT ?? -1);
    const hPuff = hb.puff;
    const hOpen = hb.open;
    const hThrust = hb.thrust;
    const hRecover = hb.recover;
    const hRage = Math.sin(inp.time * 70 + inp.playerId) * hOpen;
    // Pico's Zoomies Yowl: arched-back cat-fight standoff, flattened airplane ears,
    // two rhythmic "Lao—Wuuu~" warbling head throws with throat vibrato & puffed bristled tail
    const yb = yowlBeats(inp.yowlT ?? -1);
    const yPuff = yb.puff;
    const yArch = yb.arch;
    const yOpen = yb.open;
    const yWarble = yb.warble;
    const yHeadLift = yb.headLift;
    const yHeadYaw = yb.headYaw;
    const yEar = yb.earFlat;
    const yBurst = yb.rallyBurst;
    // Didi's Space Heater placement: quick chilly shiver -> reach down to click ON -> happy perk-up
    const hpb = heaterPlaceBeats(inp.heaterPlaceT ?? -1);
    const hShiver = hpb.shiver;
    const hReach = hpb.reach;
    const hPerk = hpb.perk;
    const heaterWarm = THREE.MathUtils.clamp(inp.heaterWarm ?? 0, 0, 1);
    // Daze after being hissed at: slow drunken head circles and body sway
    const confused = THREE.MathUtils.clamp(inp.confused ?? 0, 0, 1);
    const dazeA = inp.time * 2.6 + inp.playerId * 1.9;
    const dazeRoll = Math.sin(dazeA) * confused;
    const dazeYaw = Math.cos(dazeA * 0.8) * confused;
    // Scratcher Rampage: upright on the hind legs, scratcher in both front paws
    const rp = inp.rampage ?? null;
    const rStand = rp ? THREE.MathUtils.clamp(rp.stand, 0, 1) : 0;
    // Laser Pointer: sat up tall like a meerkat, pointer in both front paws, eyes on the dot
    const lz = inp.laser ?? null;
    const lSit = lz ? THREE.MathUtils.clamp(lz.sit, 0, 1) : 0;
    const lHold = lz ? THREE.MathUtils.clamp(lz.hold, 0, 1) : 0;
    const lClick = lz ? THREE.MathUtils.clamp(lz.click, 0, 1) : 0;
    const lDown = lz ? THREE.MathUtils.clamp(lz.lookDown, 0, 1) : 0;
    // Red-dot hunt: low stalk, butt wiggle, leap, two-paw slap
    const hu = inp.hunt ?? null;
    const hStalk = hu ? THREE.MathUtils.clamp(hu.stalk, 0, 1) : 0;
    const hWiggle = hu ? THREE.MathUtils.clamp(hu.wiggle, 0, 1) : 0;
    const hLeap = hu ? THREE.MathUtils.clamp(hu.leap, 0, 1) : 0;
    const hSlap = hu ? THREE.MathUtils.clamp(hu.slap, 0, 1) : 0;
    // Water Park kayak driver & gunner seated poses
    const kpInp = inp.kayakPaddle ?? null;
    const kp = kpInp ? THREE.MathUtils.clamp(kpInp.active, 0, 1) : 0;
    const kgInp = inp.kayakGunner ?? null;
    const kg = kgInp ? THREE.MathUtils.clamp(kgInp.active, 0, 1) : 0;
    if (kpInp && kp > 0.001) {
      const pph = kpInp.phase;
      let tTilt = Math.sin(inp.time * 2.0 + inp.playerId) * 0.045;
      let tSweep = Math.sin(inp.time * 1.3 + inp.playerId) * 0.03;
      let tShiftX = 0;
      let tShiftY = Math.sin(inp.time * 2.4 + inp.playerId) * 0.012;
      let tShiftZ = 0;
      let tTorsoYaw = 0;
      let tTorsoRoll = Math.sin(inp.time * 2.0 + inp.playerId) * 0.03;
      let tTorsoPitch = 0;
      let tHeadLook = 0;
      if (kpInp.mode === 'forward' || kpInp.mode === 'reverse') {
        // Real figure-8 alternating kayak stroke:
        // sin(pph) > 0 -> RIGHT (+Z) blade dips deep into water (tilt < 0: right paw low pulling back, left paw high punching forward!)
        // sin(pph) < 0 -> LEFT  (-Z) blade dips deep into water (tilt > 0: left paw low pulling back, right paw high punching forward!)
        const s = Math.sin(pph);
        const c = Math.cos(pph);
        const catchPulse = Math.sin(pph * 2); // +1 at right & left catch, -1 at finish pull
        tTilt = -s * 0.74;
        tSweep = c * 0.72;
        tShiftX = catchPulse * 0.052;
        tShiftY = -Math.abs(s) * 0.024 + 0.018;
        tShiftZ = s * 0.068;
        // Strong athletic core rotation: positive yaw brings right (+Z) shoulder forward at right catch (c > 0)
        tTorsoYaw = c * 0.44;
        tTorsoRoll = s * 0.2;
        tTorsoPitch = catchPulse * 0.13;
      } else if (kpInp.mode === 'turn-left') {
        // Turn LEFT -> ONLY right (+Z) blade dips & sweeps! Left (-Z) blade stays raised high & dry!
        const dip = Math.sin(pph);
        const c = Math.cos(pph);
        const sub = Math.max(0, dip);
        tTilt = -(0.52 + 0.26 * dip); // always negative -> right paw lower, left paw high levering!
        tSweep = c * 0.74;
        tShiftX = c * 0.056;
        tShiftY = -sub * 0.025 + 0.015;
        tShiftZ = 0.075 + sub * 0.036;
        tTorsoYaw = c * 0.38 - 0.12;
        tTorsoRoll = 0.13 + sub * 0.11;
        tTorsoPitch = c * 0.11;
        tHeadLook = 0.24; // glance left into the turn
      } else if (kpInp.mode === 'turn-right') {
        // Turn RIGHT -> ONLY left (-Z) blade dips & sweeps! Right (+Z) blade stays raised high & dry!
        const dip = Math.sin(pph);
        const c = Math.cos(pph);
        const sub = Math.max(0, dip);
        tTilt = 0.52 + 0.26 * dip; // always positive -> left paw lower, right paw high levering!
        tSweep = -c * 0.74;
        tShiftX = c * 0.056;
        tShiftY = -sub * 0.025 + 0.015;
        tShiftZ = -(0.075 + sub * 0.036);
        tTorsoYaw = -c * 0.38 + 0.12;
        tTorsoRoll = -(0.13 + sub * 0.11);
        tTorsoPitch = c * 0.11;
        tHeadLook = -0.24; // glance right into the turn
      }
      const alpha = !this.paddleWasActive || dt <= 1e-4 ? 1 : 1 - Math.exp(-dt * 20);
      this.paddleTiltSmooth += (tTilt - this.paddleTiltSmooth) * alpha;
      this.paddleSweepSmooth += (tSweep - this.paddleSweepSmooth) * alpha;
      this.paddleShiftX += (tShiftX - this.paddleShiftX) * alpha;
      this.paddleShiftY += (tShiftY - this.paddleShiftY) * alpha;
      this.paddleShiftZ += (tShiftZ - this.paddleShiftZ) * alpha;
      this.paddleTorsoYaw += (tTorsoYaw - this.paddleTorsoYaw) * alpha;
      this.paddleTorsoRoll += (tTorsoRoll - this.paddleTorsoRoll) * alpha;
      this.paddleTorsoPitch += (tTorsoPitch - this.paddleTorsoPitch) * alpha;
      this.paddleHeadLook += (tHeadLook - this.paddleHeadLook) * alpha;
      this.paddleWasActive = true;
    } else {
      this.paddleWasActive = false;
    }
    // Fast little rump shimmy (a real cat's pre-pounce wiggle)
    const wigOsc = Math.sin(inp.time * 26 + inp.playerId) * hWiggle;
    const rRaise = rp ? rp.raise : 0;
    const rSlam = rp ? rp.slam : 0;
    const rSwingU = rp && rp.hold > 0 ? rp.swingU : null;
    const rEffort = rSwingU !== null ? Math.sin(Math.PI * THREE.MathUtils.clamp(rSwingU, 0, 1)) : 0;
    const crouch = inp.jumpCrouch;
    // Hold the last flight progress while the landing blends back onto the ground
    if (inp.jumpAirU > 0) this.airULatched = THREE.MathUtils.clamp(inp.jumpAirU, 0, 1);
    const airU = this.airULatched;
    // Take over from the coil on the very first flight frame (the keys start from the coiled pose);
    // the smoothed blend only eases the landing back onto the ground IK.
    const air = inp.jumpAirU > 0 ? 1 : THREE.MathUtils.clamp(inp.airborne, 0, 1);
    // Coil carried into lift-off so the body extends out of the crouch instead of popping up
    const launchCoil = (1 - smoothstep(0, 0.14, airU)) * (inp.jumpAirU > 0 ? 1 : 0);
    const land = inp.jumpLand;
    const scratchU = inp.scratchU;
    const throwU = inp.throwU;
    const isScratching = scratchU !== null;
    const isThrowing = throwU !== null;
    // Vine ladder: clinging upright to the rungs, every paw hooked onto a rung (see `climbPaw`)
    const cl = inp.climb ?? null;
    const climbW = cl ? THREE.MathUtils.clamp(cl.active, 0, 1) : 0;

    // -------------------------------------------------------------------------
    // A. Stride-locked gait clock
    // -------------------------------------------------------------------------
    const unitsPerModel = this.profile.localScale * Math.max(0.05, inp.worldScale);
    const vModel = Math.max(0, inp.speed) / unitsPerModel;
    if (inp.coasting) this.vSmooth = 0;
    else this.vSmooth += (vModel - this.vSmooth) * (1 - Math.exp(-dt * 12));
    const v = this.vSmooth;

    // Upright he can only waddle (no trot or gallop on two legs)
    const wTrot = smoothstep(TROT_BLEND[0], TROT_BLEND[1], v) * (1 - rStand);
    const wGallop = smoothstep(GALLOP_BLEND[0], GALLOP_BLEND[1], v) * (1 - rStand);
    const duty = blend3(GAIT_DUTY, wTrot, wGallop);
    // Never let a planted paw cover more ground than the leg can reach: step faster instead
    const freq = Math.max(gaitFrequency(v, wTrot, wGallop), (v * duty) / MAX_STANCE_SWEEP);
    // Distance the body travels while a paw is planted == the paw's sweep, so it never skates
    const sweep = (duty * v) / freq;

    const gaitGate =
      (1 - sit) * (1 - eat) * (1 - heal) * (1 - vomit) * (1 - air) * (1 - crouch * 0.85) *
      (1 - pSquat) * (1 - 0.7 * pStartle) * (1 - hPuff) * (1 - yPuff) * (1 - Math.max(hLeap, hSlap)) *
      (1 - climbW);
    const ampTarget = smoothstep(0.015, 0.16, v) * gaitGate;
    if (inp.coasting) this.gaitAmp = 0;
    else this.gaitAmp += (ampTarget - this.gaitAmp) * (1 - Math.exp(-dt * 14));
    const amp = this.gaitAmp;
    if (!inp.coasting) this.gaitPhase = fract(this.gaitPhase + freq * dt);
    const ph = this.gaitPhase;
    const TAU = Math.PI * 2;

    // Gait body motion (weighted per gait)
    const wWalk = 1 - wTrot;
    const wTrotOnly = wTrot * (1 - wGallop);
    const walkBob = -0.006 * Math.cos(TAU * 2 * (ph - duty * 0.5));
    const trotBob = -0.012 * Math.cos(TAU * 2 * (ph - duty * 0.5));
    const gallopBob = 0.012 * Math.cos(TAU * (ph - 0.46));
    const gaitBob =
      amp *
      (walkBob * wWalk * (1 - wGallop) + trotBob * wTrotOnly + gallopBob * wGallop);
    const gallopPitch = -0.075 * Math.cos(TAU * (ph - 0.16)) * wGallop * amp;
    const gallopFlex = Math.cos(TAU * (ph - 0.42)) * wGallop * amp;
    const walkSway = 0.025 * Math.sin(TAU * ph) * wWalk * (1 - wGallop) * amp;
    const runCrouch = (0.012 * wTrot + 0.03 * wGallop) * amp;
    if (cl && climbW > 0.001) this.prepareClimb(cl, unitsPerModel);
    const cf = this.climbF;
    // Climb rhythm: the back rounds as the hind paws gather up and stretches long on the push and reach
    const climbArch = climbW * Math.cos(TAU * (cf.phase - 0.88));

    // -------------------------------------------------------------------------
    // B. Whole-body posture (root): sit, eat, crouch, jump, lean
    // -------------------------------------------------------------------------
    const sitPitch = (this.profile.sitPitch ?? 0.86) * sit - 0.06 * inp.midSitTrans;
    const eatPitch = -0.2 * eat;
    const allyHealPitch = -0.1 * allyHeal - 0.2 * allyLow - (inp.lickTarget?.asleep ? 0.06 * allyHeal * this.lickTouch : 0);
    // Jump: hold the height change from the coil through the flight (target z resets on landing)
    if (air < 0.05) this.jumpRiseLatched = THREE.MathUtils.clamp(inp.jumpRise, -1, 1);
    const rise = this.jumpRiseLatched;
    const riseUp = Math.max(0, rise);
    const riseDown = Math.max(0, -rise);
    // Coil: haunches load low with the chest up, eyes on the target
    const coilPitchFull = 0.09 + 0.17 * riseUp - 0.14 * riseDown;
    const coilPitch = coilPitchFull * crouch;
    // Flight: nose-up launch along the arc, level at the top, nose-down reach into the landing
    const flightPitch = keyed(airU, AIR_KEYS, [
      coilPitchFull,
      0.3 + 0.22 * riseUp - 0.3 * riseDown,
      0.12 + 0.1 * riseUp - 0.1 * riseDown,
      -0.08 - 0.12 * riseDown,
      -0.17 - 0.14 * riseDown + 0.04 * riseUp,
    ]);
    const jumpPitch = coilPitch + flightPitch * air - 0.1 * land;
    const scratchPitchEnv =
      scratchU !== null
        ? smoothstep(0, 0.14, scratchU) * (1 - smoothstep(0.62, 1, scratchU))
        : 0;
    const throwPitchEnv =
      throwU !== null
        ? smoothstep(0, 0.15, throwU) * (1 - smoothstep(0.56, 1, throwU))
        : 0;
    const actionPitch = 0.05 * Math.max(scratchPitchEnv, throwPitchEnv) * (1 - sit);
    // Hairball heave: chest dips toward the floor, lurching forward with every thrust
    // Seated: the whole sitting body leans forward over the front paws
    const vomitPitch =
      -0.07 * vStand - (vs?.lean ?? 0) * vSit - 0.07 * vThrustStand - 0.035 * vThrust * vSeated + 0.03 * vArch;
    // Scared pee: rear drops into a squat (nose up); the startle rears up a touch
    const peePitch =
      0.3 * pSquat * (1 - sit) -
      0.05 * pStartle -
      0.06 * hThrust +
      0.04 * hPuff +
      0.09 * yArch +
      0.08 * yBurst;
    // Rampage: reared up almost vertical; leans back to heave the scratcher overhead, folds
    // forward over the slam, and leans into every swing
    const standPitch = (1.22 + 0.14 * rRaise - 0.5 * rSlam - 0.1 * rEffort) * rStand;
    // Laser: sits up taller than a normal sit; hunt: nose low, rump up for the wiggle, nose up
    // through the leap, and down onto the dot for the slap
    const laserPitch = 0.32 * lSit;
    const kgRecoil = kgInp ? kgInp.recoil : 0;
    const kgCharge = kgInp ? kgInp.charge : 0;
    const kayakPitch =
      (0.28 - this.paddleTorsoPitch) * kp +
      (0.26 - 0.08 * kgCharge + 0.17 * kgRecoil) * kg;
    const huntPitch = -0.07 * hStalk * (1 - hWiggle) - 0.16 * hWiggle + 0.3 * hLeap - 0.2 * hSlap;
    let bodyPitch =
      sitPitch + eatPitch + allyHealPitch + jumpPitch + gallopPitch + actionPitch + 0.02 * loaf + vomitPitch + peePitch +
      standPitch + laserPitch + kayakPitch + huntPitch - 0.16 * hReach + 0.11 * hPerk;
    // Upright waddle: big side-to-side rock with every step
    const waddle = 0.1 * Math.sin(TAU * ph) * amp * rStand;
    let bodyRoll =
      inp.turnLean * 0.1 * (1 - sit) * (1 - rStand) + walkSway + 0.012 * vShudder + 0.02 * pQuiver + 0.012 * tremble +
      0.018 * hRage + 0.024 * yWarble + 0.06 * yHeadYaw + 0.07 * dazeRoll + waddle + 0.05 * wigOsc +
      Math.sin(inp.time * 62 + inp.playerId) * 0.075 * hShiver +
      this.paddleTorsoRoll * 0.42 * kp;
    // Yowl: slight side-on intimidation stance (puffed-up sideways arch) so the arched silhouette reads huge
    // Hunt wiggle: the rump swings side to side
    const bodyYaw = 0.22 * yPuff * (inp.playerId === 0 ? 1 : -1) + 0.07 * wigOsc;

    const hipW = Math.min(1, sit + eat + rStand);
    this.vTmp.copy(this.bodyPivot).lerp(this.hipPivot, hipW);
    const sitDrop = this.profile.sitDrop ?? 0.255;
    this.bodyOffset.set(
      0.03 * eat + 0.03 * allyLow - 0.025 * Math.max(crouch, launchCoil) + 0.03 * vThrust - 0.012 * vArch + 0.06 * hLeap,
      gaitBob -
        runCrouch -
        0.03 * allyLow -
        sitDrop * sit -
        0.02 * inp.midSitTrans -
        0.07 * loaf -
        0.025 * eat -
        0.055 * vStand -
        0.015 * vThrust +
        0.004 * vShudder -
        0.085 * pSquat * (1 - sit) +
        0.03 * pStartle +
        0.035 * hPuff +
        0.038 * yArch +
        0.028 * yBurst -
        0.018 * scared -
        0.12 * Math.max(crouch, launchCoil) -
        0.075 * land -
        (0.03 + 0.05 * rSlam) * rStand +
        0.035 * lSit +
        0.042 * kp +
        0.028 * kg -
        0.06 * hStalk * (1 - hLeap) -
        0.03 * hWiggle +
        0.07 * hLeap -
        0.03 * hSlap,
      0
    );
    if (climbW > 0.001) {
      // Pitched up about the hips and pressed in against the rungs; the shoulders rock toward
      // whichever front paw is reaching
      bodyPitch = THREE.MathUtils.lerp(bodyPitch, this.climbPitch, climbW);
      bodyRoll += climbW * 0.07 * Math.sin(TAU * (cf.phase - 0.05));
      this.vTmp.lerp(this.hipPivot, climbW);
      this.bodyOffset.lerp(this.vTmp2.subVectors(this.climbHip, this.hipPivot), climbW);
    }
    this.applyBodyTransform(this.vTmp, bodyPitch, bodyRoll, bodyYaw, this.bodyOffset);

    // -------------------------------------------------------------------------
    // C. Spine flex, stabilized head, idle look & treat-lick nod
    // -------------------------------------------------------------------------
    const breath = inp.sitBreath * 0.02 * sit;
    // S-curve arch/extension: mid-back rises/falls while the shoulders stay at reach height
    // Same S-curve in flight: long extension off the push, back rounding as the hinds gather
    const airFlex = keyed(airU, AIR_KEYS, [0.35, -1, -0.35, 0.55, 0.25]) * air + 0.35 * crouch;
    // Hairball hunch: the back humps up between heaves and flattens on each thrust
    // Startle: the classic Halloween-cat arch
    const spineFlex0 =
      0.2 * climbArch + 0.11 * gallopFlex + 0.09 * airFlex + (0.06 - (this.profile.sitUpright?.spineCurl ?? 0)) * sit - (vs?.hunch ?? 0) * vSit + 0.62 * vArchStand + 0.36 * pStartle + 0.3 * hPuff + 0.44 * yArch;
    const spineFlex1 =
      -0.28 * climbArch - 0.17 * gallopFlex - 0.13 * airFlex + breath - 0.08 * eat - 0.02 * sit - 0.88 * vArchStand - 0.52 * pStartle -
      0.42 * hPuff - 0.62 * yArch;
    // Rampage: chest thrown back while heaving overhead, curled over the slam
    const rSpine = (0.16 * rRaise - 0.22 * rSlam) * rStand;
    // Kayaking core rotation + gunner brace/recoil absorption!
    const gunnerSpinePitch = (0.14 * kgRecoil - 0.06 * kgCharge) * kg;
    this.rot(
      B.spine0,
      spineFlex0 + rSpine * 0.5 - this.paddleTorsoPitch * 0.32 * kp + gunnerSpinePitch * 0.5,
      -inp.turnLean * 0.18 + this.paddleTorsoYaw * 0.55 * kp - 0.14 * kg,
      this.paddleTorsoRoll * 0.55 * kp
    );
    this.rot(
      B.spine1,
      spineFlex1 + rSpine - this.paddleTorsoPitch * 0.42 * kp + gunnerSpinePitch,
      -inp.turnLean * 0.14 + this.paddleTorsoYaw * 0.45 * kp - 0.12 * kg,
      this.paddleTorsoRoll * 0.45 * kp
    );

    // Realistic cat-licking cadence (~4 laps/sec for treats, 4-beat paw-lick + face-wash for Healing Pack)
    const lickU = ((inp.eatPhase % 1) + 1) % 1;
    let tongueExt = 0;
    let tongueTipCurl = 0;
    let lickHeadPitch = 0;
    let healHeadPitch = 0;
    let healHeadYaw = 0;
    let healHeadRoll = 0;
    let healLickActive = false;

    if (eat > 0.01) {
      if (lickU < 0.46) {
        const w = lickU / 0.46;
        const e = Math.sin(w * Math.PI * 0.5);
        tongueExt = e;
        tongueTipCurl = -0.32 * e;
        lickHeadPitch = -0.16 * e;
      } else if (lickU < 0.84) {
        const r = (lickU - 0.46) / 0.38;
        const scoop = Math.sin(r * Math.PI);
        tongueExt = Math.max(0, 1 - r * 1.15);
        tongueTipCurl =
          THREE.MathUtils.lerp(-0.32, 0.9, Math.min(1, r * 1.35)) + 0.24 * scoop;
        lickHeadPitch = THREE.MathUtils.lerp(-0.16, 0.12, r);
      } else {
        const s = (lickU - 0.84) / 0.16;
        tongueTipCurl = 0.14 * (1 - s);
        lickHeadPitch = 0.12 * (1 - s);
      }
    } else if (heal > 0.01) {
      if (healAlly) {
        // Affectionate teammate-licking laps: leans forward on all fours with gentle upward licks
        const u = ((healPhase % 1) + 1) % 1;
        healLickActive = true;
        healHeadYaw = 0;
        healHeadRoll = Math.sin(healPhase * Math.PI * 0.5) * 0.12;
        if (u < 0.46) {
          const e = Math.sin((u / 0.46) * Math.PI * 0.5);
          tongueExt = e;
          tongueTipCurl = -0.22 * e;
          healHeadPitch = -0.18 - 0.14 * e;
        } else if (u < 0.84) {
          const r = (u - 0.46) / 0.38;
          const scoop = Math.sin(r * Math.PI);
          tongueExt = Math.max(0, 1 - r * 1.15);
          tongueTipCurl =
            THREE.MathUtils.lerp(-0.22, 0.86, Math.min(1, r * 1.3)) + 0.2 * scoop;
          healHeadPitch = THREE.MathUtils.lerp(-0.32, 0.1, r);
        } else {
          const s = (u - 0.84) / 0.16;
          tongueTipCurl = 0.12 * (1 - s);
          healHeadPitch = THREE.MathUtils.lerp(0.1, -0.18, s);
        }
      } else {
        const cycle4 = ((healPhase % 4) + 4) % 4;
        if (cycle4 < 3.0) {
          // Beats 0, 1, 2: rhythmic paw-licking laps
          const u = cycle4 % 1;
          healLickActive = true;
          healHeadYaw = -gSide * 0.22;
          healHeadRoll = gSide * 0.14;
          if (u < 0.46) {
            const e = Math.sin((u / 0.46) * Math.PI * 0.5);
            tongueExt = e;
            tongueTipCurl = -0.28 * e;
            healHeadPitch = -0.28 - 0.14 * e;
          } else if (u < 0.82) {
            const r = (u - 0.46) / 0.36;
            const scoop = Math.sin(r * Math.PI);
            tongueExt = Math.max(0, 1 - r * 1.15);
            tongueTipCurl =
              THREE.MathUtils.lerp(-0.28, 0.86, Math.min(1, r * 1.3)) + 0.22 * scoop;
            healHeadPitch = THREE.MathUtils.lerp(-0.42, -0.14, r);
          } else {
            const s = (u - 0.82) / 0.18;
            tongueTipCurl = 0.12 * (1 - s);
            healHeadPitch = THREE.MathUtils.lerp(-0.14, -0.28, s);
          }
        } else {
          // Beat 3: affectionate cheek & ear face-wash swipe!
          const washU = cycle4 - 3.0;
          const snuggle = Math.sin(washU * Math.PI);
          healHeadYaw = -gSide * (0.22 + 0.16 * snuggle);
          healHeadRoll = gSide * (0.14 + 0.28 * snuggle);
          healHeadPitch = -0.24 + 0.2 * Math.sin(washU * Math.PI * 1.2);
        }
      }
    }

    const idleTilt =
      Math.sin(inp.time * 1.45 + inp.playerId * 2.1) * 0.075 * sit * (1 - heal) * (1 - vomit) * (1 - kp) +
      Math.sin(inp.eatPhase * Math.PI) * 0.06 * eat +
      healHeadRoll * heal +
      0.32 * dazeRoll +
      // Laser: a curious head tilt at the dot
      0.16 * lHold * Math.sin(inp.time * 1.3 + 0.6) +
      // Yowl: menacing tilted-cheek standoff roll + throat vibrato quiver
      0.22 * yHeadYaw +
      0.055 * yWarble -
      this.paddleTorsoRoll * 0.65 * kp;
    const idleLookYaw =
      Math.sin(inp.time * 0.95 + inp.playerId * 1.7) * 0.12 * sit * (1 - heal) * (1 - vomit) * (1 - kp) * (1 - kg);
    // Keep the gaze level while the body rocks, pitches into a sit or bows to a treat / teammate
    const stabilize = -(bodyPitch - eatPitch - allyHealPitch) * 0.85 - (spineFlex0 + spineFlex1) * 0.75;
    // Hairball: neck stretched low and forward, thrusting down with each heave; gulps in the warning
    const vomitNeck =
      -0.75 * vStand - 0.4 * vThrustStand + 0.15 * vArchStand - 0.16 * vGulp - 0.42 * hThrust + 0.04 * hRage +
      0.22 * yHeadLift - 0.16 * yPuff + 0.045 * yWarble -
      // Hunt: head pushed low and forward toward the prey
      0.2 * hStalk -
      0.12 * hWiggle;
    // Climbing: face tipped up toward the next rungs (less once the body tips over the deck lip)
    const climbLook = climbW * Math.sin(cf.angle) * (0.5 + 0.08 * Math.sin(TAU * cf.phase * 2));
    const neckPitch =
      stabilize +
      0.6 * climbLook -
      0.5 * eat +
      lickHeadPitch * 0.4 * eat +
      healHeadPitch * 0.45 * heal -
      0.55 * allyLow +
      vomitNeck;
    // Chin-up toward the high gameplay camera while idle/sitting so the face stays readable
    const idleChinUp =
      (0.07 + 0.12 * sit) * (1 - eat) * (1 - heal) * (1 - vomit) * (1 - wGallop * amp) * (1 - air);
    // Eyes locked on the landing spot: up at a high target while coiling, down as dropping in
    const jumpLook =
      (0.16 * riseUp - 0.2 * riseDown) * crouch +
      keyed(airU, AIR_KEYS, [0.16 * riseUp - 0.2 * riseDown, 0.04, -0.04, -0.16, -0.12]) * air;
    const headPitch =
      idleChinUp +
      0.4 * climbLook -
      (this.profile.sitUpright?.headDown ?? 0) * sit +
      jumpLook +
      (isScratching ? -0.1 : isThrowing ? -0.06 : 0) -
      0.3 * eat +
      lickHeadPitch * 0.8 * eat +
      healHeadPitch * 0.75 * heal -
      0.3 * allyLow +
      // Nose kept pointing forward so the open mouth faces the floor ahead (seated: the head
      // undoes the neck-root tip, so `headPitch` is the nose's own tilt)
      (0.26 * vStand + ((vs?.headPitch ?? -0.2) - (vs?.neckPitch ?? -1.4)) * vSit + 0.12 * vThrust + 0.1 * vGulp + 0.05 * vShudder) +
      0.18 * pStartle +
      0.04 * pQuiver +
      // Hiss: nose up so the open mouth faces the victim; smug chin-up afterwards
      0.62 * hThrust +
      0.03 * hRage +
      0.16 * hRecover +
      // Laser: eyes down on the dot; hunt: eyes locked level on the prey (counter the low body)
      -0.55 * lDown * lHold +
      0.12 * hStalk +
      0.18 * hWiggle -
      0.12 * hLeap +
      0.2 * hSlap +
      // Yowl: chin dips low on onset, then throws head high on sustained yowl with throat vibrato
      0.56 * yHeadLift +
      0.14 * yBurst +
      0.065 * yWarble -
      0.24 * hReach +
      0.22 * hPerk;
    // Peeing: a guilty glance back over the shoulder, then away
    const peeLook =
      pSquat * 0.55 * Math.sin(Math.min(1, (inp.peeT ?? 99) / SCARE_PEE.streamEnd) * Math.PI * 1.5) +
      0.25 * pKick;
    // Aura: nervous little glances around
    const nervousLook = scared * 0.22 * Math.sin(inp.time * 2.7 + inp.playerId) * Math.sin(inp.time * 1.3);
    const headYaw =
      inp.actionTwistY * 0.55 +
      idleLookYaw -
      inp.turnLean * 0.35 +
      healHeadYaw * heal +
      0.42 * vb.shake * vomit +
      peeLook +
      nervousLook +
      // "Hmph": looks away after the hiss
      0.3 * hRecover +
      0.35 * dazeYaw +
      // Yowl: sweeping side-to-side cat-fight stare + slight counter-turn against the side-on body
      0.38 * yHeadYaw -
      0.18 * yPuff * (inp.playerId === 0 ? 1 : -1) -
      // Kayak driver: keep eyes stabilized ahead while torso twists, glancing smoothly into turns;
      // Kayak gunner: counter the shooting stance shoulder angle so eyes sight straight down the barrel!
      this.paddleTorsoYaw * 0.82 * kp +
      this.paddleHeadLook * kp +
      0.24 * kg;
    // Seated heave: the neck root tips down and forward, then the neck stretches so the head
    // reaches out (a little further on every thrust)
    if (this.headReach && vSit > 0.001) {
      this.rotModel(this.headReach.bone.parent as THREE.Bone, (vs?.neckPitch ?? -1.4) * vSit, 0, 0);
      // The head draws back a little as each heave winds up, then lunges out on the thrust
      const reach = (vs?.reach ?? 1.6) * vSit * (1 + 0.35 * vb.thrust - 0.12 * vb.arch);
      this.headReach.bone.position.multiplyScalar(1 + reach);
      this.headReach.bone.updateMatrixWorld(true);
    }
    this.rot(B.neck, neckPitch, headYaw * 0.45, 0);
    this.rot(B.head, headPitch, headYaw * 0.55, idleTilt + 0.2 * vb.shake * vomit);
    this.lickMiss = 0;
    if (allyHeal > 0.01) this.applyAllyLick(inp.lickTarget ?? null, allyHeal, healPhase, dt, unitsPerModel);
    // Expressive flattened airplane ears during yowl / hiss / startle / high-pressure water gun blast
    const earFlat = Math.min(1, Math.max(inp.wind ? .9 : 0, yEar, hPuff * 0.85, pStartle * 0.7, kgRecoil * 0.52 * kg));
    if (earFlat > 0.01) {
      this.rot(B.earL, 0.36 * earFlat, 0.24 * earFlat, -0.82 * earFlat);
      this.rot(B.earR, 0.36 * earFlat, -0.24 * earFlat, 0.82 * earFlat);
    }

    // -------------------------------------------------------------------------
    // D. Expressive tail: upright walk, streaming gallop, curled sit
    // -------------------------------------------------------------------------
    const wagFreq = eat > 0.2 ? 5.2 : heaterWarm > 0.2 && sit > 0.4 ? 3.8 : 2.2 + inp.speedRatio * 3.0;
    const wagAmp =
      eat > 0.2
        ? 0.2
        : heaterWarm > 0.2 && sit > 0.4
          ? 0.19
          : (0.1 + inp.speedRatio * 0.08) *
            (1 - sit * 0.5) *
            (1 - wGallop * 0.5) *
          (1 - 0.8 * Math.max(air, crouch));
    this.wagPhase += wagFreq * dt;
    this.wagAmpSmooth += (wagAmp - this.wagAmpSmooth) * (1 - Math.exp(-dt * 10));
    const wag =
      (Math.sin(this.wagPhase + inp.playerId * 1.7) * this.wagAmpSmooth - inp.turnLean * 0.3) * (1 - 0.8 * climbW);
    // Climbing: tail hangs down the ladder as a counterweight, swinging against the hips
    const climbTailSwing = climbW * 0.28 * Math.sin(TAU * (cf.phase + 0.15));
    const sitCurlSide = inp.playerId === 0 ? 1 : -1;
    const idleFlick = Math.sin(inp.time * 1.95 + inp.playerId * 2.3) * 0.12 * sit;
    // Tail: low and still in the coil, streams out behind in flight, and curls snugly around
    // the haunch just above the floor when sitting upright
    const stream = Math.max(wGallop * amp, 0.85 * air, 0.9 * crouch);
    const tailCounter = -bodyPitch * 0.5 * (1 - sit) * (1 - climbW);
    // Hairball: tail held low and stiff, only the tip twitching
    const vTailTwitch = Math.sin(inp.time * 9.5 + inp.playerId) * 0.3 * vomit;
    // Scared pee: tail shoots straight up (bottle brush) and quivers; the aura keeps it tucked low
    // Yowl: bottle-brush tail shoots rigidly up/back and lashes angrily side to side
    const tailUp = Math.max(pStartle, pSquat, hPuff, yPuff * 0.92);
    const tailStraight = 1 - tailUp;
    const yTailLash = Math.sin(inp.time * 16 + inp.playerId) * 0.36 * yPuff;
    this.rot(
      B.tail[0],
      tailCounter +
        0.75 * stream +
        0.24 * sit +
        0.3 * loaf -
        0.1 * inp.hurt +
        0.12 * gallopFlex +
        0.95 * vomit +
        0.12 * vArch -
        1.05 * tailUp +
        0.55 * scared -
        0.45 * rStand +
        // Hunt: tail held low and level behind the stalk
        0.35 * hStalk -
        climbW * (0.3 + 0.55 * cf.nearGround),
      climbTailSwing * 0.5 +
      (wag * 0.45 + sitCurlSide * 0.72 * sit) * (1 - vomit) * tailStraight + 0.12 * pQuiver +
        yTailLash * 0.5 +
        0.25 * wigOsc,
      wag * 0.3 * (1 - vomit) * tailStraight
    );
    this.rot(
      B.tail[1],
      (0.25 * stream + 0.24 * sit) * tailStraight - 0.1 * tailUp + 0.2 * scared,
      (wag * 0.5 + sitCurlSide * 0.68 * sit) * tailStraight + 0.15 * pQuiver + climbTailSwing * 0.6,
      -sitCurlSide * 0.14 * sit * tailStraight
    );
    this.rot(
      B.tail[2],
      (-0.1 * stream + 0.06 * sit) * tailStraight + 0.18 * climbW,
      (wag * 0.6 + sitCurlSide * 0.68 * sit + idleFlick) * tailStraight + 0.18 * pQuiver + climbTailSwing * 0.8,
      (wag * 0.3 - sitCurlSide * 0.16 * sit) * tailStraight
    );
    this.rot(
      B.tail[3],
      (-0.15 * stream + 0.12 * sit) * tailStraight,
      (wag * 0.7 + sitCurlSide * 0.6 * sit + idleFlick * 1.3) * tailStraight + 0.2 * pQuiver,
      0
    );
    this.rot(
      B.tail[4],
      (-0.1 * stream + 0.18 * sit - 0.2 * vomit) * tailStraight + 0.15 * scared,
      ((wag * 0.8 + idleFlick * 1.5) * (1 - vomit) + vTailTwitch) * tailStraight + 0.25 * pQuiver +
        Math.sin(inp.time * 14) * 0.5 * hRecover +
        yTailLash * 1.4 +
        // Hunt: the tail tip twitches with excitement; Hana's flicks happily while she plays
        Math.sin(inp.time * 17 + inp.playerId) * 0.55 * hStalk +
        Math.sin(inp.time * 6.5) * 0.4 * lHold,
      0
    );

    const idlePitch = this.profile.idleTailPitch;
    if (idlePitch) {
      const relaxed = 1 - Math.max(amp, air, sit, crouch, eat, vomit, scared, tailUp);
      for (let i = 0; i < idlePitch.length; i++) {
        this.rot(B.tail[i], relaxed * idlePitch[i], 0, 0);
      }
    }

    // -------------------------------------------------------------------------
    // E. Leg IK: planted stance, arcing swing, posture & airborne tucks
    // -------------------------------------------------------------------------
    this.alignedRoot.updateMatrixWorld(true);
    this.mSceneWorld.copy(this.alignedRoot.matrixWorld);
    const liftFront = blend3(GAIT_LIFT_FRONT, wTrot, wGallop) * amp;
    // Upright: high-knee stomping march
    const liftHind = blend3(GAIT_LIFT_HIND, wTrot, wGallop) * amp * (1 + 1.3 * rStand);
    const stepSweep = sweep * amp;
    if (rp && rStand > 0.001) this.computeGrip(rp);
    if ((lz && lHold > 0.001) || kp > 0.001 || kg > 0.001) this.shoulderMidModel(this.gripModel);
    if (kp > 0.001) {
      const ct = Math.cos(this.paddleTiltSmooth);
      const st = Math.sin(this.paddleTiltSmooth);
      const cs = Math.cos(this.paddleSweepSmooth);
      const ss = Math.sin(this.paddleSweepSmooth);
      // Rigid double-bladed paddle shaft unit vector pointing from LEFT paw (-Z) to RIGHT paw (+Z)
      this.paddleShaftAxis.set(ct * ss, st, ct * cs).normalize();
      this.paddleCenterModel
        .copy(this.gripModel)
        .add(this.vX.set(0.245 + this.paddleShiftX, -0.055 + this.paddleShiftY, this.paddleShiftZ));
    }

    // Upright sit: one line for the front edge of both front paws, just ahead of the shoulders
    const seat = this.profile.sitUpright;
    let seatEdge = 0;
    if (seat?.hindBehind !== undefined && sit > 0.001) {
      const front = this.legs.filter((l) => l.def.front);
      this.mInv.copy(this.mSceneWorld).invert();
      for (const l of front) {
        seatEdge += (l.a.getWorldPosition(this.vTmp).applyMatrix4(this.mInv).x + l.pawFront) / front.length;
      }
      seatEdge += seat.frontPawAhead ?? 0.04;
    }
    for (const leg of this.legs) {
      const def = leg.def;
      const off = blend3(def.offsets, wTrot, wGallop);
      const p = fract(ph + off);
      let dx = 0;
      let dy = 0;
      let flex = 0;
      let toeFlat = 0;
      if (p < duty) {
        // Stance: paw locked to the floor while the body travels over it
        const u = p / duty;
        dx = stepSweep * (0.5 - u);
        // Heel/wrist peel at toe-off
        flex = def.front ? 0.35 * smoothstep(0.75, 1, u) * amp : 0.25 * smoothstep(0.7, 1, u) * amp;
      } else {
        // Swing: quick lift, forward arc, gentle plant
        const s = (p - duty) / (1 - duty);
        const e = s * s * s * (s * (s * 6 - 15) + 10);
        dx = stepSweep * (-0.5 + e);
        const lift = def.front ? liftFront : liftHind;
        dy = lift * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.08)), 0.85);
        flex = (def.front ? -0.9 : -0.55) * Math.sin(Math.PI * s) * amp;
      }

      // Posture placement (all relative to rest toe, model space)
      if (def.front) {
        // Hairball: front paws braced; startle: front paws splayed forward, stiff
        dx += -0.105 * sit - 0.015 * eat + 0.02 * loaf + 0.015 * crouch + 0.008 * vomit + 0.02 * pStartle;
        flex -= 0.2 * pStartle + 0.25 * hPuff;
        // Hiss: front paws planted wide, braced against the blast
        dx += 0.025 * hThrust;
        if (hu) {
          // Hunt — stalk: paws a touch ahead; wiggle: kneading in place; leap: both paws reach
          // up & forward; slap: slammed down flat on the dot
          const knead = hWiggle * 0.012 * Math.max(0, Math.sin(inp.time * 13 + (def.side > 0 ? 0 : Math.PI)));
          dx += 0.02 * hStalk + 0.16 * hLeap + 0.13 * hSlap;
          dy += knead + 0.1 * hLeap * (1 - hSlap);
          flex += -0.6 * hLeap + 0.25 * hSlap;
        }
      } else {
        dx += (this.profile.sitUpright?.hindForward ?? 0.095) * sit + 0.01 * loaf - 0.02 * crouch - 0.015 * vomit;
        dy += (this.profile.sitHindLift ?? 0) * sit;
        flex += 0.55 * vStand + 0.15 * vArchStand;
        // Pee squat: hocks fold down, paws step forward under the belly; startle locks them stiff
        dx += 0.075 * pSquat * (1 - sit);
        flex += 1.3 * pSquat * (1 - sit) - 0.2 * pStartle + 0.15 * scared - 0.2 * hPuff;
        // Bury-it kicks: one hind paw at a time flicks backward
        if (pKick > 0.001) {
          const kickSide = def.side > 0 ? 1 : 0;
          const k = pKick * (kickSide ? 1 : 0.35);
          dx -= 0.11 * k;
          dy += 0.05 * k;
          flex -= 0.5 * k;
        }
        dx -= 0.015 * wGallop * amp;
        // Sitting: hock settles onto the floor behind the paw
        // Coil: hocks sink toward the floor to load the haunches
        const flatFlex = 1.15 * sit * (def.sitFlexScale ?? 1) + 0.35 * loaf + 0.85 * crouch;
        flex += flatFlex;
        // Upright: flat-footed like a bear, paws a little wider and under the hips
        dx += 0.03 * rStand;
        flex += 0.45 * rStand;
        toeFlat = (flatFlex + 0.45 * rStand + 1.3 * pSquat * (1 - sit)) * (1 - air);
        if (hu) {
          // Hunt — wiggle: hind paws treading in place; leap: pushing off, extended back
          const tread = hWiggle * 0.02 * Math.max(0, Math.sin(inp.time * 26 + (def.side > 0 ? 0 : Math.PI)));
          dx -= 0.02 * hStalk + 0.08 * hLeap;
          dy += tread + 0.04 * hLeap;
          flex += 0.35 * hStalk + 0.3 * hWiggle - 0.4 * hLeap;
        }
      }

      leg.target.copy(leg.restTip);
      leg.target.x += dx;
      leg.target.y += dy;
      if (def.front && sit > 0.001) {
        const su = this.profile.sitUpright;
        // Front paws come in under the chest (side by side for the upright sit)
        leg.target.z = su
          ? THREE.MathUtils.lerp(
              leg.target.z,
              (su.seatMidZ !== undefined ? su.seatMidZ - leg.pawSide : this.frontMidZ) + def.side * su.frontPawHalfGap,
              sit
            )
          : leg.target.z * (1 - 0.22 * sit);
        if (su) {
          // Straight, near-vertical front legs: plant the paws just ahead of the shoulders
          leg.a.getWorldPosition(this.vTmp).applyMatrix4(this.mInv.copy(this.mSceneWorld).invert());
          const pawX = su.hindBehind !== undefined ? seatEdge - leg.pawFront : this.vTmp.x + (su.frontPawAhead ?? 0.04);
          leg.target.x = THREE.MathUtils.lerp(leg.target.x, pawX, sit);
        }
      } else if (seat?.hindBehind !== undefined && sit > 0.001) {
        // Hind paws beside the front ones, not trailing behind them
        leg.target.x = THREE.MathUtils.lerp(leg.target.x, seatEdge - seat.hindBehind - leg.pawFront, sit);
        if (seat.seatMidZ !== undefined && seat.hindPawHalfGap !== undefined) {
          const z = seat.seatMidZ + def.side * seat.hindPawHalfGap - leg.pawSide;
          leg.target.z = THREE.MathUtils.lerp(leg.target.z, z, sit);
        }
      }
      // Pouncing: both front paws come together onto the dot
      if (def.front && (hLeap > 0.001 || hSlap > 0.001)) {
        leg.target.z *= 1 - 0.25 * Math.max(hLeap, hSlap);
      }

      // Airborne: paws follow the flight keyframes in the body frame instead of the floor.
      // Left/right pairs are slightly out of sync, as a real cat's never move as one block.
      if (air > 0.001) {
        const keys = def.front ? AIR_FRONT : AIR_HIND;
        const uLeg = THREE.MathUtils.clamp(airU + 0.035 * def.side, 0, 1);
        const kx = keyed(uLeg, AIR_KEYS, keys.dx);
        const ky = keyed(uLeg, AIR_KEYS, keys.dy);
        const kf = keyed(uLeg, AIR_KEYS, keys.flex);
        this.vTmp.copy(leg.restTip);
        this.vTmp.x += kx;
        this.vTmp.y += ky;
        this.bodyRelative(this.vTmp);
        leg.target.lerp(this.vTmp, air);
        flex = THREE.MathUtils.lerp(flex, kf, air);
      }

      // Upright: front paws leave the floor and hold the scratcher (the right one reaches
      // behind the back to pull it out first)
      if (def.front && rp && rStand > 0.001) {
        this.vTmp.copy(this.gripModel);
        this.vTmp.z += def.side * 0.032;
        if (rp.draw > 0.001 && def.side > 0) {
          this.vTmp2.copy(this.gripModel).add(this.vX.set(-0.32, 0.1, 0.16));
          this.vTmp.lerp(this.vTmp2, rp.draw);
        }
        leg.target.lerp(this.vTmp, rStand);
        flex = THREE.MathUtils.lerp(flex, -0.55, rStand);
        dx *= 1 - rStand;
      } else if (def.front && lz && lHold > 0.001) {
        // Laser: both front paws up in front of the chest clutching the pointer, angled down
        // toward the dot; a little squeeze on the switch as it clicks
        this.vTmp
          .copy(this.gripModel)
          .add(this.vX.set(0.15 - 0.03 * lDown, -0.15 - 0.05 * lDown - 0.012 * lClick, def.side * 0.03));
        leg.target.lerp(this.vTmp, lHold);
        flex = THREE.MathUtils.lerp(flex, -1.05, lHold);
        dx *= 1 - lHold;
      } else if (def.front && kp > 0.001) {
        // Kayak Driver: both front paws firmly gripping the rigid double-bladed paddle shaft!
        // Top hand pushes high & forward across the chest while bottom hand pulls low & back near the hip!
        const halfSpan = 0.175;
        this.vTmp
          .copy(this.paddleCenterModel)
          .addScaledVector(this.paddleShaftAxis, def.side * halfSpan);
        leg.target.lerp(this.vTmp, kp);
        flex = THREE.MathUtils.lerp(flex, -0.92 - 0.14 * def.side * this.paddleShaftAxis.y, kp);
        dx = THREE.MathUtils.lerp(dx, (this.vTmp.x - this.gripModel.x - 0.16) * 0.85, kp);
      } else if (def.front && kg > 0.001) {
        // Kayak Gunner: realistic asymmetric two-handed water-gun hold!
        // Right paw (+1) grips the rear trigger handle; Left paw (-1) reaches forward onto the front pump!
        // Charging pumps the foregrip & trembles under pressure; firing kicks BOTH paws back & up with hydro recoil!
        const rec = kgRecoil;
        const chg = kgCharge;
        const jitter = chg > 0.85 ? Math.sin(inp.time * 58 + inp.playerId) * 0.011 : 0;
        const isFrontPumpPaw = def.side < 0;
        const pumpSlide = isFrontPumpPaw && chg > 0.05 ? Math.sin(chg * Math.PI * 2) * 0.035 : 0;
        const fwdReach = (isFrontPumpPaw ? 0.315 + pumpSlide : 0.215) - rec * 0.115;
        const gripY = (isFrontPumpPaw ? -0.052 : -0.095) + rec * 0.042 + jitter;
        const gripZ = def.side * (isFrontPumpPaw ? 0.048 : 0.042);
        this.vTmp.copy(this.gripModel).add(this.vX.set(fwdReach, gripY, gripZ));
        leg.target.lerp(this.vTmp, kg);
        flex = THREE.MathUtils.lerp(flex, isFrontPumpPaw ? -0.78 : -1.02, kg);
        dx = THREE.MathUtils.lerp(dx, (fwdReach - 0.18) * 0.75, kg);
      }
      if (climbW > 0.001) {
        // Ladder: each paw hooked over its rung, reaching up two rungs at a time
        const climbFlex = this.climbPaw(leg, this.vTmp);
        leg.target.lerp(this.vTmp, climbW);
        flex = THREE.MathUtils.lerp(flex, climbFlex, climbW);
        dx = THREE.MathUtils.lerp(dx, this.climbScapDx, climbW);
        toeFlat *= 1 - climbW;
      }
      leg.dx = dx;
      leg.flex = flex;
      leg.toeFlat = toeFlat;
      this.solveLeg(leg, sit, Math.max(kp, kg), climbW);
    }
    for (const { def, hip } of this.singleBoneLegs) {
      const off = blend3(def.offsets, wTrot, wGallop);
      const p = fract(ph + off);
      const swing = Math.sin(p * Math.PI * 2) * 0.34 * amp;
      // Tuck single-bone hind leg smoothly backward & compactly into the haunch when sitting/loafing
      // so the paw never pokes below y = 0 or forward past the front paws
      const tuck = Math.max(sit, loaf * 0.85, crouch * 0.55);
      const sitTuck = -1.18 * sit - 0.55 * loaf - 0.45 * crouch;
      const airSwing = keyed(airU, AIR_KEYS, [0.35, -0.55, -0.25, 0.35, 0.15]) * air;
      this.rot(hip.name, sitTuck + swing + airSwing, 0, 0);
      hip.scale.setScalar(1 - 0.22 * tuck);
    }
    // Upright sit: tail laid on the floor, wrapped around the haunch toward the front paws
    const su = this.profile.sitUpright;
    const tailWrapW = sit * tailStraight * (1 - air) * (1 - vStand);
    if (su && tailWrapW > 0.001) {
      this.wrapTailOnFloor(su, sitCurlSide, tailWrapW, idleFlick * 1.5);
    }
    // -------------------------------------------------------------------------
    // E2. Keyframed clips (profiles with `clips`): seated idle, locomotion, paw swat
    // -------------------------------------------------------------------------
    let swatByClip = false;
    const layer = this.clipLayer;
    const cs = this.profile.clips;
    if (layer && cs) {
      // Locomotion: phase-synced gait loops blended by speed, played back by distance travelled
      const gaits = cs.gaits ?? [];
      if (gaits.length) {
        const ws = gaitClipWeights(gaits, v);
        let stride = 0;
        for (let i = 0; i < gaits.length; i++) stride += ws[i] * gaits[i].stride;
        this.clipGaitPhase = fract(this.clipGaitPhase + (dt * v) / Math.max(0.05, stride));
        const wLoco = amp * (1 - rStand) * (1 - lHold);
        if (wLoco > 1e-3) {
          const entries = gaits.map((g, i) => ({
            name: g.name,
            t: this.clipGaitPhase * layer.duration(g.name),
            w: ws[i],
            loop: true,
          }));
          layer.apply(entries, wLoco);
          // Keep the turn lean and steering glance on top of the clip
          this.rotModel(this.rootBone, 0, 0, inp.turnLean * 0.1 * wLoco);
          this.rot(B.neck, 0, headYaw * 0.45 * wLoco, 0);
          this.rot(B.head, 0, headYaw * 0.55 * wLoco, 0);
        }
      }
      // Seated idle loop
      const sitWeight =
        (1 - amp) * (1 - eat) * (1 - heal) * (1 - vomit) * (1 - air) * (1 - pSquat) * (1 - hPuff) *
        (1 - yPuff) * (1 - lSit) * (1 - rStand) * (1 - hStalk) * (1 - kp) * (1 - kg) * (1 - climbW);
      if (cs.sit && sitWeight * sit > 1e-3) {
        const idle = { name: cs.sit, t: inp.time + inp.playerId * 1.7, w: 1, loop: true };
        if (cs.sitDown && sit < 1 && layer.has(cs.sitDown)) {
          // The transition already contains the full pelvis drop and foot placement.
          // Fade in from standing, then let the idle glance take over as the cat settles.
          idle.w = smoothstep(0.76, 1, sit);
          const down = { name: cs.sitDown, t: sit * layer.duration(cs.sitDown), w: 1 - idle.w, loop: false };
          layer.apply([down, idle], smoothstep(0, 0.12, sit) * sitWeight);
        } else {
          layer.apply([idle], sit * sitWeight);
        }
      }
      // Paw swat: the striking leg fully, the body mostly, the other legs only when standing still
      const swat = cs.swat;
      if (swat && scratchU !== null && !(rp && rStand > 0.05) && lHold <= 0.05) {
        const clipName = inp.scratchSide > 0 ? swat.right : swat.left;
        if (layer.has(clipName)) {
          swatByClip = true;
          const env = smoothstep(0, 0.08, scratchU) * (1 - smoothstep(0.84, 1, scratchU));
          const legTag = inp.scratchSide > 0 ? '_R' : '_L';
          const still = 1 - amp;
          layer.apply(
            [{ name: clipName, t: scratchU * layer.duration(clipName), w: 1, loop: false }],
            env,
            (n) =>
              n.startsWith('front_')
                ? n.endsWith(legTag)
                  ? 1
                  : still
                : n.startsWith('hind_')
                  ? still
                  : 0.85 - 0.45 * amp
          );
        }
      }
      this.alignedRoot.updateMatrixWorld(true);
    }

    // -------------------------------------------------------------------------
    // F. Claw Swipe (0.36s), Spring Pitch (0.34s), or Self-Licking Grooming
    // -------------------------------------------------------------------------
    if ((rp && rStand > 0.05) || lHold > 0.05 || kp > 0.05 || kg > 0.05 || climbW > 0.05) {
      // Front legs are busy with the scratcher / laser pointer / kayak paddle / bow water gun / ladder
    } else if (scratchU !== null) {
      if (!swatByClip) this.applySwipe(scratchU, inp.scratchSide);
    } else if (inp.pitch) {
      this.applyPitch(inp.pitch, inp.time);
    } else if (throwU !== null) {
      this.applyThrow(throwU, inp.throwSide);
    } else if (heal > 0.02 && !healAlly) {
      this.applyGroom(heal, healPhase, gSide);
    }
    this.applyPoseTransition(inp);

    // Props held in the paws follow the pose that is actually shown
    this.updateScratcher(rp, dt);
    this.updateLaserGrip(lHold);
    this.paddleGripValid = kp > 0.25 && !!this.frontLeg(-1) && !!this.frontLeg(1);
    this.gunGripValid = kg > 0.25 && !!this.frontLeg(-1) && !!this.frontLeg(1);

    // -------------------------------------------------------------------------
    // G. Treat-licking / self-grooming tongue anchored to the nose bone
    // -------------------------------------------------------------------------
    const angry = isScratching || inp.hurt > 0.05;
    this.updateVomitMouth(vomit, vb, vThrust);
    const roar = rp ? rp.roar : 0;
    const mouthOpen = Math.max(hOpen, roar);
    if (yOpen > 0.05) {
      this.updateYowlMouth(yOpen, yWarble, yBurst, yHeadLift);
      return;
    }
    this.updateHissMouth(mouthOpen, hRage + Math.sin(inp.time * 60) * roar * 0.6);
    if (mouthOpen > 0.05) this.lickTongueGroup.visible = false;
    if (mouthOpen > 0.05) return;
    if (vomit > 0.25) return;
    const showEatLick = eat > 0.25 && !angry && !isThrowing;
    const showHealLick = !showEatLick && heal > 0.25 && healLickActive && !angry && !isThrowing;
    const showLick = showEatLick || showHealLick;
    this.lickTongueGroup.visible = showLick;
    const nose = this.noseAnchor;
    if (showLick && nose) {
      const ext = tongueExt * (showEatLick ? eat : heal);
      nose.getWorldPosition(this.vTmp);
      this.group.worldToLocal(this.vTmp);
      if (showHealLick && !healAlly) {
        this.lickTongueGroup.position.set(
          this.vTmp.x + 0.5 + ext * 2.1,
          this.vTmp.y - 2.1 - ext * 0.7,
          this.vTmp.z + gSide * (0.45 + ext * 0.65)
        );
        this.lickTongueGroup.rotation.set(0, -gSide * 0.25, -0.32 - ext * 0.2);
        this.lickTongueGroup.scale.set(0.24 + ext * 0.55, 0.82, 0.82 + ext * 0.14);
      } else if (showHealLick && this.lickTouch > 0.5) {
        this.placeLickTongue(heal);
        return;
      } else if (showHealLick) {
        this.lickTongueGroup.position.set(
          this.vTmp.x + 0.7 + ext * 2.8,
          this.vTmp.y - 1.7 - ext * 0.45,
          this.vTmp.z
        );
        this.lickTongueGroup.rotation.set(0, 0, -0.18 - ext * 0.22);
        this.lickTongueGroup.scale.set(0.26 + ext * 0.62, 0.86, 0.86 + ext * 0.16);
      } else {
        this.lickTongueGroup.position.set(
          this.vTmp.x + 0.6 + ext * 2.6,
          this.vTmp.y - 2.2 - ext * 1.2,
          this.vTmp.z
        );
        this.lickTongueGroup.rotation.set(0, 0, -0.45 - ext * 0.25);
        this.lickTongueGroup.scale.set(0.25 + ext * 0.6, 0.85, 0.85 + ext * 0.15);
      }
      this.lickTongueTipPivot.rotation.set(0, 0, tongueTipCurl);
    }
  }

  /**
   * Lick another cat: find the fur in front of the muzzle, then lean the body, stretch the neck and
   * tilt the head so the muzzle rests on that spot from the outside and strokes along it. Runs before
   * the leg IK, so the paws stay planted under the leaning body.
   */
  private applyAllyLick(
    target: AllyLickTarget | null,
    w: number,
    phase: number,
    dt: number,
    unitsPerModel: number
  ): void {
    const headBone = this.bones.get(this.profile.bones.head);
    const neckBone = this.bones.get(this.profile.bones.neck) ?? headBone;
    const root = this.rootBone;
    if (!headBone || !neckBone || !root) return;
    const toWorld = this.alignedRoot.matrixWorld;
    const q = this.lickQuery;
    q.toModel.copy(toWorld).invert();
    const neck = neckBone.getWorldPosition(q.from).applyMatrix4(q.toModel);
    const spot = this.vLickSpot;

    if (target) {
      // Turn toward the other cat's head, drifting a little so the licks wander over its fur
      const skull = this.vLickSkull.copy(target.head).applyMatrix4(q.toModel);
      const ahead = skull.x - neck.x;
      const yaw =
        (ahead > 0.04 ? THREE.MathUtils.clamp(Math.atan2(neck.z - skull.z, ahead), -ALLY_LICK.maxYaw, ALLY_LICK.maxYaw) : 0) +
        0.09 * Math.sin(phase * 0.6);
      // `top` is last frame's: the sleeper's back barely moves
      const tall = this.lickSpotValid ? smoothstep(neck.y - 0.14, neck.y + 0.02, q.top) : 0;
      let pitch = THREE.MathUtils.lerp(ALLY_LICK.asleepPitch, ALLY_LICK.tallPitch, tall);
      const tilt = target.asleep ? THREE.MathUtils.lerp(ALLY_LICK.asleepHeadTilt, ALLY_LICK.tallHeadTilt, tall) : 0;
      q.minY = 0.06;
      q.maxY = 2;
      if (!target.asleep) {
        // Cheek, neck or shoulder: as close to the head as this cat can reach standing
        const y = THREE.MathUtils.clamp(skull.y - 0.02, 0.42, 0.8);
        pitch = THREE.MathUtils.clamp((y - neck.y) * 0.9 - 0.22, -0.5, 0.12);
        q.minY = y - 0.2;
        q.maxY = y + 0.12;
      }
      const k = this.lickSpotValid ? 1 - Math.exp(-dt * 7) : 1;
      this.lickYaw += (yaw - this.lickYaw) * k;
      this.lickPitch += (pitch - this.lickPitch) * k;
      this.lickHeadTilt += (tilt - this.lickHeadTilt) * k;
      const cp = Math.cos(this.lickPitch);
      q.approach.set(cp * Math.cos(this.lickYaw), Math.sin(this.lickPitch), -cp * Math.sin(this.lickYaw));
      const found = findLickContact(target.surface, q, spot);
      if (found) {
        if (this.lickSpotValid) {
          // Ease along the fur, and quickly off it when the other cat moves into the muzzle
          const held = this.vLickHead.copy(this.lickSpot).applyMatrix4(q.toModel);
          const front = spot.dot(q.approach);
          held.lerp(spot, 1 - Math.exp(-dt * 8));
          held.addScaledVector(q.approach, Math.min(0, front - held.dot(q.approach)) * (1 - Math.exp(-dt * 30)));
          spot.copy(held);
        }
        this.lickSpot.copy(spot).applyMatrix4(toWorld);
        this.lickSpotValid = true;
      }
      this.lickTouch += ((found ? 1 : 0) - this.lickTouch) * (1 - Math.exp(-dt * 12));
    }
    const W = w * this.lickTouch;
    if (!this.lickSpotValid || W < 0.001) return;

    // Where the muzzle goes this instant: pressed on the fur through the stroke, lifted on the way back
    const beat = lickBeat(phase, this.lickBeatNow);
    const a = q.approach;
    const cp = Math.cos(this.lickPitch);
    a.set(cp * Math.cos(this.lickYaw), Math.sin(this.lickPitch), -cp * Math.sin(this.lickYaw));
    spot.copy(this.lickSpot).applyMatrix4(q.toModel);
    const up = this.vX.set(0, 1, 0).addScaledVector(a, -a.y).normalize();
    const along = beat.stroke * ALLY_LICK.stroke;
    spot.addScaledVector(up, along).addScaledVector(a, -(ALLY_LICK.gap + ALLY_LICK.lift * beat.lift));
    // The head nods up with each stroke and tilts lazily from side to side
    this.eulerScratch.set(-0.13 * Math.sin(phase * 0.9), this.lickYaw, this.lickPitch + this.lickHeadTilt + 0.1 * beat.stroke, 'YZX');
    this.qLick.setFromEuler(this.eulerScratch);

    // Head joint that puts the muzzle there, and the smallest lean that lets the neck reach it
    const joint = this.vLickHead.copy(this.muzzleRest).applyQuaternion(this.qLick).negate().add(spot);
    const now = headBone.getWorldPosition(this.vA).applyMatrix4(q.toModel);
    const len = now.distanceTo(neck);
    const lean = this.vLickLean.subVectors(joint, neck);
    if (len > 0.02) lean.sub(this.neckReach(this.vTmp2.copy(lean), len));
    const L = ALLY_LICK.lean;
    const x = THREE.MathUtils.clamp(lean.x, L.back, L.forward);
    // Step closer or back off to lick with a relaxed, reaching neck, but never push the chest or paws into the other cat
    const C = ALLY_LICK.comfyLean;
    const want = lean.x - THREE.MathUtils.clamp(lean.x, C.min, C.max);
    this.lickMiss = Math.min(want, q.room) * unitsPerModel * W;
    lean.set(
      x,
      THREE.MathUtils.clamp(lean.y, L.down, L.up),
      THREE.MathUtils.clamp(lean.z, -L.side, L.side)
    );
    root.position.add(
      this.vB.copy(lean).applyQuaternion(this.qRootParentFromModel).multiplyScalar(this.rootParentScale * W)
    );
    root.updateMatrixWorld(true);

    if (neckBone !== headBone) {
      this.qLickKeep.copy(neckBone.quaternion);
      headBone.getWorldPosition(this.vA);
      const from = neck.addScaledVector(lean, W);
      this.vB.copy(this.neckReach(this.vB.subVectors(joint, from), len)).add(from).applyMatrix4(toWorld);
      this.aimBone(neckBone, this.vA, this.vB);
      neckBone.quaternion.copy(this.qLickKeep.slerp(neckBone.quaternion, W));
      neckBone.updateMatrixWorld(true);
    }
    // Head turned to the exact licking direction, whatever the body and neck are doing
    this.alignedRoot.getWorldQuaternion(this.qWorld).multiply(this.qLick).multiply(this.headRestModelQ);
    headBone.parent!.getWorldQuaternion(this.qParentWorld);
    headBone.quaternion.slerp(this.qParentWorld.invert().multiply(this.qWorld), W);
    headBone.updateMatrixWorld(true);
  }

  /** Turn `v` (neck root -> wanted head joint, model space) into a neck of length `len` a cat can hold. */
  private neckReach(v: THREE.Vector3, len: number): THREE.Vector3 {
    const gx = Math.cos(this.lickYaw);
    const gz = -Math.sin(this.lickYaw);
    const elev = Math.atan2(v.y, v.x * gx + v.z * gz);
    const e = THREE.MathUtils.clamp(
      elev,
      this.neckRestElev - ALLY_LICK.neckLower,
      Math.min(1.45, this.neckRestElev + ALLY_LICK.neckLift)
    );
    if (e !== elev) v.set(Math.cos(e) * gx, Math.sin(e), Math.cos(e) * gz);
    return v.setLength(len);
  }

  /** Tongue from the mouth to the licked fur, trailing behind the stroke. */
  private placeLickTongue(heal: number): void {
    const headBone = this.bones.get(this.profile.bones.head);
    const beat = this.lickBeatNow;
    const out = beat.tongue * heal;
    this.lickTongueGroup.visible = out > 0.05 && Boolean(headBone);
    if (!headBone || out <= 0.05) return;
    // The head's live turn away from its rest pose, in the rig group's frame
    headBone.getWorldQuaternion(this.qWorld).multiply(this.qLick.copy(this.headRestModelQ).invert());
    this.group.getWorldQuaternion(this.qParentWorld).invert();
    this.qLick.multiplyQuaternions(this.qParentWorld, this.qWorld);
    const mouth = headBone.getWorldPosition(this.vTmp);
    this.group.worldToLocal(mouth);
    const s = this.profile.localScale;
    mouth.addScaledVector(this.vTmp2.copy(this.muzzleRest).applyQuaternion(this.qLick), s);
    mouth.addScaledVector(this.vTmp2.set(1, 0, 0).applyQuaternion(this.qLick), -0.016 * s);
    this.lickTongueGroup.position.copy(mouth);
    this.lickTongueGroup.quaternion
      .copy(this.qLick)
      .multiply(this.qAim.setFromAxisAngle(this.zAxis, -0.35 - 0.2 * beat.stroke));
    // Six units long at scale 1: just enough to press into the fur across the gap
    const reach = ((0.016 + ALLY_LICK.gap + 0.018) * s) / 6;
    this.lickTongueGroup.scale.set(reach * (0.3 + 0.7 * out), 0.62, 0.74);
    this.lickTongueTipPivot.rotation.set(0, 0, 0.35 + 0.35 * beat.stroke);
  }

  /** Open mouth + tongue pushed out on each heave; lip licks in the warning and the recovery. */
  private updateVomitMouth(vomit: number, vb: VomitBeats, vThrust: number): void {
    const nose = this.noseAnchor;
    const open = vomit > 0.25 ? Math.max(vThrust, 0) : 0;
    const lick = vomit > 0.25 ? vb.lick : 0;
    this.vomitMouth.visible = open > 0.05 && !!nose;
    if (vomit <= 0.25 || !nose) {
      if (vomit > 0.25) this.lickTongueGroup.visible = false;
      return;
    }
    nose.getWorldPosition(this.vTmp);
    this.group.worldToLocal(this.vTmp);
    if (this.vomitMouth.visible) {
      const m = Math.min(1.4, open);
      this.vomitMouth.position.set(this.vTmp.x + 0.2, this.vTmp.y - 2.4 - m * 0.8, this.vTmp.z);
      this.vomitMouth.scale.set(1.1 + 0.5 * m, 0.4 + 1.1 * m, 1.5 + 0.5 * m);
    }
    const ext = Math.max(open * 0.85, lick);
    this.lickTongueGroup.visible = ext > 0.08;
    if (!this.lickTongueGroup.visible) return;
    if (lick > open) {
      // Lip lick: tongue flicks out and curls up over the nose
      this.lickTongueGroup.position.set(this.vTmp.x + 0.4 + ext * 1.6, this.vTmp.y - 1.6, this.vTmp.z);
      this.lickTongueGroup.rotation.set(0, 0, -0.1 + ext * 0.2);
      this.lickTongueGroup.scale.set(0.2 + ext * 0.45, 0.8, 0.85);
      this.lickTongueTipPivot.rotation.set(0, 0, 0.7 * ext);
    } else {
      // Heave: tongue pushed down and out of the open mouth
      this.lickTongueGroup.position.set(this.vTmp.x + 0.6 + ext * 1.4, this.vTmp.y - 2.9 - ext * 1.3, this.vTmp.z);
      this.lickTongueGroup.rotation.set(0, 0, -0.75 - ext * 0.3);
      this.lickTongueGroup.scale.set(0.3 + ext * 0.5, 0.9, 1.0);
      this.lickTongueTipPivot.rotation.set(0, 0, -0.35 * ext);
    }
  }

  /** Wide-open hissing mouth with fangs, anchored under the nose. */
  private updateHissMouth(open: number, rage: number): void {
    const nose = this.noseAnchor;
    this.hissFangs.visible = open > 0.05 && !!nose;
    if (!this.hissFangs.visible || !nose) return;
    nose.getWorldPosition(this.vTmp);
    this.group.worldToLocal(this.vTmp);
    const m = open * (2.1 + 0.12 * rage);
    const cx = this.vTmp.x + 0.5;
    const cy = this.vTmp.y - 2.3 - m * 0.75;
    const halfH = 0.45 + 1.15 * m;
    this.vomitMouth.visible = true;
    this.vomitMouth.position.set(cx, cy, this.vTmp.z);
    this.vomitMouth.scale.set(1.2 + 0.4 * m, halfH, 1.6 + 0.5 * m);
    for (const fang of this.hissFangs.children) {
      const { z, upper } = fang.userData as { z: number; upper: boolean };
      const len = (upper ? 1.8 : 0.9) * Math.min(1, open * 1.3);
      fang.position.set(cx + 1.0, upper ? cy + halfH * 0.85 - len * 0.5 : cy - halfH * 0.85 + len * 0.5, this.vTmp.z + z * (1 + 0.25 * m));
      fang.scale.set(1, Math.max(0.01, len), 1);
    }
  }

  /**
   * Warbling round "O" cat-fight yowling mouth with vibrating pink tongue & peeking fangs.
   * Distinct from Hissteria's flat wide snarl: rounder vocal cavity that pulses with throat vibrato.
   */
  private updateYowlMouth(open: number, warble: number, burst: number, headLift: number): void {
    const nose = this.noseAnchor;
    this.hissFangs.visible = open > 0.12 && !!nose;
    if (!nose) {
      this.vomitMouth.visible = false;
      this.lickTongueGroup.visible = false;
      return;
    }
    nose.getWorldPosition(this.vTmp);
    this.group.worldToLocal(this.vTmp);
    const m = open * (1.65 + 0.26 * warble + 0.32 * burst);
    const up = Math.max(0, headLift);
    const cx = this.vTmp.x + 0.52 + up * 0.88;
    const cy = this.vTmp.y - 2.18 + up * 0.22 - m * 0.62;
    const halfH = 0.5 + 1.1 * m;
    const halfW = 1.05 + 0.36 * m - 0.14 * warble;
    this.vomitMouth.visible = true;
    this.vomitMouth.position.set(cx, cy, this.vTmp.z);
    this.vomitMouth.scale.set(1.0 + 0.3 * m, halfH, halfW);

    // Vibrating pink tongue nestled inside the lower half of the yowling "O" mouth
    this.lickTongueGroup.visible = open > 0.18;
    if (this.lickTongueGroup.visible) {
      this.lickTongueGroup.position.set(cx + 0.15, cy - halfH * 0.32, this.vTmp.z);
      this.lickTongueGroup.rotation.set(0, 0, -0.15 + 0.14 * warble);
      this.lickTongueGroup.scale.set(0.2 + 0.18 * open, 0.68, 0.68 + 0.14 * open);
      this.lickTongueTipPivot.rotation.set(0, 0, -0.18 + 0.22 * warble);
    }

    // Upper & lower fangs peeking around the vocal "O" rim
    for (const fang of this.hissFangs.children) {
      const { z, upper } = fang.userData as { z: number; upper: boolean };
      const len = (upper ? 1.35 : 0.7) * Math.min(1, open * 1.2);
      fang.position.set(
        cx + 0.72,
        upper ? cy + halfH * 0.8 - len * 0.45 : cy - halfH * 0.8 + len * 0.45,
        this.vTmp.z + z * (0.85 + 0.16 * m)
      );
      fang.scale.set(0.9, Math.max(0.01, len), 0.9);
    }
  }

  // ---------------------------------------------------------------------------
  // Scratcher Rampage: grip pose and the cardboard club
  // ---------------------------------------------------------------------------

  /**
   * Where the paws hold the scratcher (model space) and which way it points this frame:
   * shouldered at rest, a big flat-faced horizontal swing, heaved overhead, slammed down.
   */
  private computeGrip(rp: RampagePoseInputs): void {
    const fl = this.frontLeg(-1);
    const fr = this.frontLeg(1);
    if (!fl || !fr) return;
    // Shoulder midpoint after the body has reared up
    const S = this.shoulderMidModel(this.vT);

    // Rest: shouldered over the right shoulder, paws at the chest
    const grip = this.gripModel.copy(S).add(this.vX.set(0.13, -0.17, 0.05));
    const dir = this.gripDir.set(-0.45, 1, 0.38).normalize();
    if (rp.kitchen === 'pan') dir.set(0.35, 0.72, 1).normalize();
    else if (rp.kitchen === 'pillow') dir.set(0.18, 0.9, 0.42).normalize();
    // Face hints: shouldered/overhead/slam show the face forward/down; swings lead with the face
    const face = this.gripFace.crossVectors(dir, this.zAxis);

    if (rp.kitchen === 'gun') {
      grip.copy(S).add(this.vX.set(0.33 - (rp.recoil ?? 0) * 0.4, -0.12, 0));
      if (rp.waterCharge === 1) grip.y += (rp.readyShake ?? 0) * 0.035;
      dir.set(0, 1, 0);
      face.set(1, 0, 0);
      return;
    }
    if (rp.swingU !== null) {
      const u = THREE.MathUtils.clamp(rp.swingU, 0, 1);
      const s = rp.swingSide;
      let yaw: number;
      let el: number;
      let w: number;
      if (u < 0.14) {
        const e = 1 - (1 - u / 0.14) ** 2;
        yaw = s * 2.1;
        el = 0.4;
        w = e;
      } else if (u < 0.62) {
        const r = (u - 0.14) / 0.48;
        const e = r < 0.5 ? 2 * r * r : 1 - (-2 * r + 2) ** 2 / 2;
        yaw = THREE.MathUtils.lerp(s * 2.1, -s * 1.25, e);
        el = THREE.MathUtils.lerp(0.4, -0.12, e);
        w = 1;
      } else {
        yaw = -s * 1.25;
        el = -0.12;
        w = 1 - smoothstep(0.62, 1, u);
      }
      this.vA.set(Math.cos(yaw) * Math.cos(el), Math.sin(el), Math.sin(yaw) * Math.cos(el));
      dir.lerp(this.vA, w).normalize();
      this.vB.copy(S).add(this.vX.set(0.17, -0.14, 0.07 * Math.sin(yaw)));
      grip.lerp(this.vB, w);
      this.vC.crossVectors(this.vUp, dir);
      if (this.vC.lengthSq() > 1e-6) face.lerp(this.vC.normalize(), w);
    }
    if (rp.toss !== undefined && rp.swingU === null) {
      const t = rp.toss;
      const coil = Math.sin(Math.PI * t);
      const reach = smoothstep(0.45, 1, t);
      grip.copy(S).add(this.vX.set(0.19 - 0.1 * coil + 0.19 * reach, -0.15 + 0.1 * coil, 0.09 * coil));
      if (rp.kitchen === 'pan') {
        dir.lerp(this.vA.set(1, 0.08, 0), reach).normalize();
        face.lerp(this.vB.set(0, 1, 0), reach);
      } else {
        dir.set(1, 0.1 + 0.38 * coil, 0).normalize();
        face.set(0, 1, 0);
      }
    }
    if (rp.raise > 0.001) {
      this.vA.set(-0.5, 1, 0).normalize();
      dir.lerp(this.vA, rp.raise).normalize();
      grip.lerp(this.vB.copy(S).add(this.vX.set(0.02, 0.2, 0)), rp.raise);
      face.lerp(this.vC.crossVectors(this.vA, this.zAxis), rp.raise);
    }
    if (rp.slam > 0.001) {
      this.vA.set(1, -0.85, 0).normalize();
      dir.lerp(this.vA, rp.slam).normalize();
      grip.lerp(this.vB.copy(S).add(this.vX.set(0.3, -0.1, 0)), rp.slam);
      face.lerp(this.vC.crossVectors(this.vA, this.zAxis), rp.slam);
    }
  }

  /** World-space point between the two front paws while Hana holds her laser pointer. */
  private updateLaserGrip(hold: number): void {
    const fl = this.frontLeg(-1);
    const fr = this.frontLeg(1);
    this.laserGripValid = hold > 0.01 && !!fl && !!fr;
    if (!this.laserGripValid || !fl || !fr) return;
    fl.tip.getWorldPosition(this.vA);
    fr.tip.getWorldPosition(this.vB);
    this.laserGripWorld.copy(this.vA).add(this.vB).multiplyScalar(0.5);
  }

  /** Where the laser pointer sits in Hana's paws (world space), or null when not holding it. */
  public getLaserGripWorld(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.laserGripValid || !this.group.visible) return null;
    return out.copy(this.laserGripWorld);
  }

  /**
   * World-space left & right front paw grip points (centered on each paw pad between wrist & toe)
   * while the cat is actively gripping a Water Park kayak paddle. Call AFTER `root.updateMatrixWorld(true)`.
   */
  public getPaddleGripWorld(outLeft: THREE.Vector3, outRight: THREE.Vector3): boolean {
    if (!this.paddleGripValid || !this.group.visible) return false;
    const fl = this.frontLeg(-1);
    const fr = this.frontLeg(1);
    if (!fl || !fr) return false;
    fl.c.getWorldPosition(this.vA);
    fl.tip.getWorldPosition(this.vB);
    outLeft.lerpVectors(this.vA, this.vB, 0.62);
    fr.c.getWorldPosition(this.vA);
    fr.tip.getWorldPosition(this.vB);
    outRight.lerpVectors(this.vA, this.vB, 0.62);
    return true;
  }

  /**
   * World-space anchor where the Gunner cat's rear trigger paw & front pump paw clutch the
   * bow high-pressure water gun. Call AFTER `root.updateMatrixWorld(true)`.
   */
  public getGunGripWorld(outGrip: THREE.Vector3): boolean {
    if (!this.gunGripValid || !this.group.visible) return false;
    const fl = this.frontLeg(-1);
    const fr = this.frontLeg(1);
    if (!fl || !fr) return false;
    // Rear trigger paw (FR) grips the water gun's chunky handle (origin of buildWaterGun!)
    fr.c.getWorldPosition(this.vA);
    fr.tip.getWorldPosition(this.vB);
    this.vC.lerpVectors(this.vA, this.vB, 0.65);
    fl.c.getWorldPosition(this.vA);
    fl.tip.getWorldPosition(this.vB);
    this.vA.lerpVectors(this.vA, this.vB, 0.65);
    // Anchor slightly toward rear trigger paw so the rear handle sits in FR and the pump sits right in FL!
    outGrip.lerpVectors(this.vC, this.vA, 0.28);
    return true;
  }

  /** Model-space midpoint of the two front shoulders (call after the body transform). */
  private shoulderMidModel(out: THREE.Vector3): THREE.Vector3 {
    const fl = this.frontLeg(-1);
    const fr = this.frontLeg(1);
    if (!fl || !fr) return out.set(0.2, 0.4, 0);
    this.mInv.copy(this.mSceneWorld).invert();
    fl.a.getWorldPosition(this.vB);
    fr.a.getWorldPosition(this.vC);
    return out.copy(this.vB).add(this.vC).multiplyScalar(0.5).applyMatrix4(this.mInv);
  }

  private ensureScratcher(): ScratcherProp {
    if (!this.scratcher) {
      this.scratcher = new ScratcherProp();
      this.group.add(this.scratcher.group);
    }
    return this.scratcher;
  }

  /** Put both halves back together in the paws. */
  private reassembleScratcher(sp: ScratcherProp): void {
    for (const d of this.debris) d.launched = false;
    sp.group.add(sp.lower);
    sp.group.add(sp.upper);
    sp.lower.position.set(0, 0, 0);
    sp.lower.quaternion.identity();
    sp.lower.scale.setScalar(1);
    sp.upper.position.set(0, sp.snapY, 0);
    sp.upper.quaternion.identity();
    sp.upper.scale.setScalar(1);
  }

  private hideScratcher(): void {
    if (this.carried) this.carried.group.visible = false;
    const sp = this.scratcher;
    if (!sp) return;
    if (sp.group.visible || this.debris.some((d) => d.launched)) this.reassembleScratcher(sp);
    sp.group.visible = false;
  }

  private positionGrip(group: THREE.Group): void {
    // Grip: midway between the two front paws
    const fl = this.frontLeg(-1);
    const fr = this.frontLeg(1);
    if (fl && fr) {
      fl.tip.getWorldPosition(this.vA);
      fr.tip.getWorldPosition(this.vB);
      this.vA.add(this.vB).multiplyScalar(0.5);
      this.group.worldToLocal(this.vA);
      group.position.copy(this.vA);
    }
    // Orientation: +Y along the scratcher, +Z = the wide face's normal
    const y = this.gripDir;
    const z = this.vC.copy(this.gripFace).addScaledVector(y, -this.gripFace.dot(y));
    if (z.lengthSq() < 1e-6) z.set(0, 0, 1).addScaledVector(y, -y.z);
    z.normalize();
    const x = this.vX.crossVectors(y, z).normalize();
    this.mBasis.makeBasis(x, y, z);
    group.quaternion.setFromRotationMatrix(this.mBasis);
    group.updateMatrixWorld(true);
  }

  /** Scratcher in the paws, and the two snapped halves tumbling to the floor after the slam. */
  private updateScratcher(rp: RampagePoseInputs | null, dt: number): void {
    if (!rp || (rp.hold <= 0 && !rp.broken)) {
      this.hideScratcher();
      return;
    }
    if (rp.kitchen) {
      this.hideScratcher();
      const variant = rp.kitchenVariant ?? 0;
      if (this.carried?.kind !== rp.kitchen || this.carried.group.userData.variant !== variant) {
        this.carried?.dispose();
        this.carried = new KitchenModel(rp.kitchen, variant);
        this.carried.group.userData.variant = variant;
        this.group.add(this.carried.group);
      }
      const model = this.carried.group;
      model.visible = true;
      const heldScale = rp.kitchen === 'gun' ? 0.68 : rp.kitchen === 'pillow' ? 0.96 : 0.88;
      model.scale.setScalar(heldScale * rp.hold);
      this.carried.updateCharge?.(rp.waterCharge ?? 0, rp.waterHold ?? 0);
      this.positionGrip(model);
      return;
    }
    if (this.carried) this.carried.group.visible = false;
    const sp = this.ensureScratcher();
    if (!rp.broken && this.debris.some((d) => d.launched)) this.reassembleScratcher(sp);
    sp.group.visible = true;
    sp.setBroken(rp.broken);

    this.positionGrip(sp.group);
    if (!rp.broken) return;
    const t = rp.sinceSlam;
    const fade = 1 - smoothstep(0.6, 0.92, t);
    for (const d of this.debris) {
      const obj = d.piece === 'upper' ? sp.upper : sp.lower;
      if (!d.launched && (d.piece === 'upper' || t >= 0.38)) {
        // Snap: the piece leaves the paws and becomes its own little rigid body
        d.launched = true;
        this.group.attach(obj);
        if (d.piece === 'upper') {
          d.vel.set(55, 120, (Math.random() - 0.5) * 50);
          d.spin.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6, -11);
        } else {
          d.vel.set(-8, 25, 14);
          d.spin.set(2.5, 0, 3);
        }
      }
      if (!d.launched) continue;
      d.vel.y -= 430 * dt;
      obj.position.addScaledVector(d.vel, dt);
      this.eulerScratch.set(d.spin.x * dt, d.spin.y * dt, d.spin.z * dt);
      obj.quaternion.multiply(this.qLocalDelta.setFromEuler(this.eulerScratch));
      const rest = 2.2;
      if (obj.position.y < rest) {
        obj.position.y = rest;
        d.vel.y = Math.abs(d.vel.y) > 40 ? -d.vel.y * 0.3 : 0;
        d.vel.x *= 0.45;
        d.vel.z *= 0.45;
        d.spin.multiplyScalar(0.4);
        // Settle flat on the floor
        this.eulerScratch.set(Math.PI / 2, 0, 0);
        this.qAim.setFromEuler(this.eulerScratch);
        obj.quaternion.slerp(this.qAim, 0.35);
      }
      obj.scale.setScalar(Math.max(0.001, fade));
    }
  }

  /** Sets up this frame's ladder geometry, body angle and hip placement (before the body transform). */
  private prepareClimb(cl: ClimbPoseInputs, U: number): void {
    const f = this.climbF;
    f.U = U;
    f.rootY = cl.rootY;
    f.first = cl.firstRungY;
    f.spacing = Math.max(1, cl.rungSpacing);
    f.stride = 2 * f.spacing;
    f.topY = cl.topY;
    f.lx = cl.ladderDist / U;
    // This cat's proportions, measured off the rest pose: hip -> shoulder line and limb lengths
    this.mSceneWorld.copy(this.alignedRoot.matrixWorld);
    this.mInv.copy(this.mSceneWorld).invert();
    this.shoulderMidModel(this.climbRestShoulder);
    const rx = this.climbRestShoulder.x - this.hipPivot.x;
    const ry = this.climbRestShoulder.y - this.hipPivot.y;
    const len = Math.max(0.1, Math.hypot(rx, ry));
    let arm = 0;
    let hind = 0;
    for (const leg of this.legs) {
      leg.a.getWorldPosition(this.vA);
      leg.b.getWorldPosition(this.vB);
      leg.c.getWorldPosition(this.vC);
      const l = (this.vA.distanceTo(this.vB) + this.vB.distanceTo(this.vC)) / this.mSceneWorld.getMaxScaleOnAxis();
      if (leg.def.front) arm = Math.max(arm, l);
      else hind = Math.max(hind, l);
    }
    arm = arm || 0.4;
    hind = hind || 0.45;
    f.hipY = CLIMB.hipHeight * hind;
    f.frontMid = f.hipY + len * Math.sin(CLIMB.bodyAngle) + CLIMB.frontReach * arm;
    f.hindMid = f.hipY - CLIMB.hindDrop * hind;
    // The engine height is where the cat stands once up; an upright cat is far taller than that,
    // so the climbing body trails below it and its hips reach the deck as the climb finishes
    const endY = Math.max(1, cl.topY - (f.hipY - 0.1) * U);
    const climbY = THREE.MathUtils.clamp(cl.rootY, 0, cl.topY) * (endY / Math.max(1, cl.topY));
    f.phase = climbY / f.stride;
    f.nearGround = 1 - smoothstep(0, 0.7 * U, climbY);
    f.trail = (cl.rootY - climbY) / U;
    // Body lags while the front paws reach, then shoots up as the hind legs push off
    const hy = f.hipY - f.trail + CLIMB.surge * Math.sin(Math.PI * 2 * (f.phase - 0.35));
    const deckY = (cl.topY - cl.rootY) / U;
    // Hips come forward over the deck once they rise past its lip
    const hx = f.lx - CLIMB.hug + 0.35 * THREE.MathUtils.clamp((hy - deckY + 0.05) / 0.45, 0, 1);
    // Cresting the top the shoulders stay just above the deck so the body tips forward over the lip,
    // but never so flat that the belly would scrape through the deck's front corner
    const sinMax = THREE.MathUtils.clamp((deckY + CLIMB.deckClear - hy) / len, Math.sin(0.12), 1);
    let angle = Math.min(CLIMB.bodyAngle, Math.asin(sinMax));
    const cornerDx = f.lx + CLIMB.lipAhead / U - hx;
    if (cornerDx > 0.02) {
      angle = Math.max(angle, Math.min(CLIMB.bodyAngle, Math.atan2(deckY + CLIMB.lipClear - hy, cornerDx)));
    }
    f.angle = angle;
    this.climbHip.set(hx, hy, 0);
    f.shoulderX = hx + len * Math.cos(angle);
    this.climbPitch = angle - Math.atan2(ry, rx);
  }

  /**
   * Model-space toe target for `leg` on the ladder; returns the paw flex. Each paw holds a rung
   * while the body climbs past it, then swings back off the ladder, up past the next rung and hooks
   * over the one above that. The rungs a paw uses are picked so its hold is centred on a comfortable
   * reach; the meadow and the deck top stand in for rungs below and above the ladder.
   */
  private climbPaw(leg: LegRig, out: THREE.Vector3): number {
    const f = this.climbF;
    const front = leg.def.front;
    const off = CLIMB_OFFSETS[leg.def.key];
    const duty = CLIMB.duty;
    const S = f.stride;
    const U = f.U;
    // Mid-hold height (model, above the origin) -> the rung grid this paw cycles through
    // (in the trailing climb frame, see `prepareClimb`)
    const mid = (front ? f.frontMid : f.hindMid) - f.trail;
    const ideal = f.rootY + mid * U - f.phase * S + S * (duty / 2 - off);
    const anchor = f.first + Math.round((ideal - f.first) / f.spacing) * f.spacing;
    const p = f.phase + off;
    const n = Math.floor(p);
    const u = p - n;
    let h = anchor + S * n;
    let flex: number;
    let pullBack = 0;
    let hook = 0;
    if (u < duty) {
      // Holding: front paw hooked over the rung; hind heel peels up as the leg extends to push
      const hold = u / duty;
      flex = front ? 1.35 : THREE.MathUtils.lerp(1.15, 0.45, hold * hold);
    } else {
      const sw = (u - duty) / (1 - duty);
      const e = sw * sw * sw * (sw * (sw * 6 - 15) + 10);
      h += S * e;
      pullBack = Math.pow(Math.sin(Math.PI * sw), 0.7);
      // Reaches a little high, then settles down onto the rung
      hook = bump(sw, 0.78, 0.22);
      flex = front
        ? keyed(sw, [0, 0.35, 0.8, 1], [1.35, 0.15, 1.7, 1.35])
        : keyed(sw, [0, 0.5, 1], [0.45, -0.1, 1.15]);
    }
    let y = (h - f.rootY) / U + 0.035 * hook;
    let x = f.lx + (front ? 0.012 : -0.004) - CLIMB.pull * pullBack;
    // Below the bottom rung the paw stands on the meadow
    const groundY = -f.rootY / U;
    if (y < groundY) y = groundY;
    if (!front) flex = THREE.MathUtils.lerp(0.3, flex, smoothstep(0, 8, h));
    // Above the last rung the paw lands on the deck, further in from the lip the higher it reaches
    const deckK = smoothstep(f.topY - 6, f.topY + 4, h);
    if (deckK > 0) {
      const deckY = (f.topY - f.rootY) / U;
      const past = (0.45 * Math.max(0, h - f.topY)) / U;
      const deckX = front ? Math.max(f.lx + 0.06, f.shoulderX + 0.05) + past : f.lx + 0.04 + past;
      x = THREE.MathUtils.lerp(x, deckX, deckK);
      y = THREE.MathUtils.lerp(Math.min(y, deckY + 0.06), deckY + 0.02 * hook, deckK);
      flex = THREE.MathUtils.lerp(flex, front ? 0.25 + 1.1 * Math.sin(f.angle) : 0.3, deckK);
    }
    // Scapula swings with the reach
    this.climbScapDx = front ? THREE.MathUtils.clamp(y + f.trail - f.frontMid, -0.2, 0.2) * 0.6 : 0;
    out.set(x, y, leg.restTip.z * (front ? 0.92 : 1));
    return flex;
  }

  private frontLeg(side: -1 | 1): LegRig | undefined {
    return this.legs.find((l) => l.def.front && l.def.side === side);
  }

  private applySwipe(scratchU: number, s: -1 | 1): void {
    const leg = this.frontLeg(s);
    if (!leg) return;
    let liftRx = 0;
    let sweepRy = 0;
    let flareRz = 0;
    let elbowRx = 0;
    let wristRx = 0;

    if (scratchU < 0.14) {
      // Wind-up: cock front leg high and outward
      const w = scratchU / 0.14;
      const e = 1 - (1 - w) * (1 - w);
      liftRx = 1.25 * e;
      sweepRy = -s * 0.45 * e;
      flareRz = s * 0.5 * e;
      elbowRx = -0.7 * e;
      wristRx = -0.3 * e;
    } else if (scratchU < 0.68) {
      // Explosive forward reach & cross-body horizontal claw rake
      const r = (scratchU - 0.14) / 0.54;
      const sweep = r < 0.5 ? 2 * r * r : 1 - Math.pow(-2 * r + 2, 2) / 2;
      const extPeak = Math.sin(r * Math.PI);
      liftRx = THREE.MathUtils.lerp(1.2, 0.95, sweep) + extPeak * 0.25;
      sweepRy = THREE.MathUtils.lerp(-s * 0.55, s * 0.58, sweep);
      flareRz = THREE.MathUtils.lerp(s * 0.48, -s * 0.28, sweep);
      elbowRx = THREE.MathUtils.lerp(-0.3, 0.2, extPeak);
      wristRx = 0.4 * extPeak;
    } else {
      // Smooth follow-through & return to stance
      const rec = (scratchU - 0.68) / 0.32;
      const easeOut = 1 - rec * rec;
      liftRx = 0.95 * easeOut;
      sweepRy = s * 0.58 * easeOut;
      flareRz = -s * 0.28 * easeOut;
      elbowRx = -0.2 * easeOut;
      wristRx = 0.15 * easeOut;
    }

    this.rotModel(leg.a, liftRx, sweepRy, flareRz);
    this.rotModel(leg.b, elbowRx, 0, 0);
    this.rotModel(leg.c, wristRx, sweepRy * 0.35, 0);
  }

  /**
   * Seated overhand throw (see `PITCH`): turns and leans the chest on top of the sit, keeps the eyes
   * on the target, and drives both front paws from their shoulders.
   */
  private applyPitch(pi: PitchPoseInputs, time: number): void {
    const s = pi.side;
    const arm = this.frontLeg(s);
    const guard = this.frontLeg(s === 1 ? -1 : 1);
    if (!arm || !guard) return;
    const t = pi.t ?? 0;
    const cock = pi.t === null ? THREE.MathUtils.clamp(pi.cock, 0, 1) : 1;
    // Charging draws the paw further back; the pull fades into the throw
    const pull = THREE.MathUtils.clamp(pi.charge, 0, 1) * (1 - smoothstep(0, 0.05, t));
    const strain = pull * pull * Math.sin(time * 34) * 0.012;
    const at = (vals: readonly number[]): number => flow(t, PITCH_KEYS, vals);

    const head = this.bones.get(this.profile.bones.head);
    head?.getWorldQuaternion(this.qHeadKeep);
    const twist = s * (at(PITCH.twist) - 0.14 * pull + strain) * cock;
    const lean = (at(PITCH.lean) + 0.05 * pull) * cock;
    const tilt = s * at(PITCH.tilt) * cock;
    const spine = [this.bones.get(this.profile.bones.spine0), this.bones.get(this.profile.bones.spine1)].filter(
      (b): b is THREE.Bone => Boolean(b)
    );
    for (const b of spine) this.rotModel(b, lean / spine.length, twist / spine.length, tilt / spine.length);
    // Eyes stay on the target: the neck takes part of the turn back, the head the rest
    const neck = this.bones.get(this.profile.bones.neck);
    if (neck && neck !== head) this.rotModel(neck, -0.45 * lean, -0.45 * twist, -0.45 * tilt);
    if (head?.parent) {
      head.parent.getWorldQuaternion(this.qParentWorld);
      head.quaternion.copy(this.qParentWorld.invert().multiply(this.qHeadKeep));
      head.updateMatrixWorld(true);
    }

    const W = PITCH.wrist;
    const L = PITCH.elbow;
    this.poseArm(
      arm,
      this.vPitchA.set(at(W.x) - 0.1 * pull + strain, at(W.y) - 0.03 * pull, s * (at(W.z) + 0.03 * pull)),
      this.vPitchB.set(at(L.x), at(L.y), s * at(L.z)),
      this.vPitchC.set(at(PITCH.paw.x), at(PITCH.paw.y), 0),
      at(PITCH.arm) * cock
    );
    this.poseArm(
      guard,
      this.vPitchA.set(0.74, -0.12 + 0.05 * pull, s * 0.06),
      this.vPitchB.set(-0.2, -0.9, -s * 0.35),
      this.vPitchC.set(0.9, -0.15, 0),
      at(PITCH.guard) * cock
    );
  }

  /**
   * Aim a front leg freely in the air: wrist at `wrist` (offset from the shoulder in arm lengths,
   * model axes), elbow toward `pole`, paw pointing along `paw`, blended in by `w`.
   */
  private poseArm(leg: LegRig, wrist: THREE.Vector3, pole: THREE.Vector3, paw: THREE.Vector3, w: number): void {
    if (w <= 1e-3) return;
    // The sit fits the arm length to the floor; off the floor it returns to its modeled length
    leg.b.position.lerp(leg.restBPos, w);
    leg.c.position.lerp(leg.restCPos, w);
    leg.a.updateMatrixWorld(true);
    const qa = this.qArmA.copy(leg.a.quaternion);
    const qb = this.qArmB.copy(leg.b.quaternion);
    const qc = this.qArmC.copy(leg.c.quaternion);
    const toWorld = this.alignedRoot.getWorldQuaternion(this.qSceneWorld);

    leg.a.getWorldPosition(this.vA);
    leg.b.getWorldPosition(this.vB);
    leg.c.getWorldPosition(this.vC);
    const la = this.vA.distanceTo(this.vB);
    const lb = this.vB.distanceTo(this.vC);
    this.vReachDir.copy(wrist).applyQuaternion(toWorld);
    const d = THREE.MathUtils.clamp(this.vReachDir.length() * (la + lb), Math.abs(la - lb) + 1e-4, (la + lb) * 0.995);
    this.vReachDir.normalize();
    const side = this.vPole.copy(pole).applyQuaternion(toWorld);
    side.addScaledVector(this.vReachDir, -side.dot(this.vReachDir)).normalize();
    const cosA = THREE.MathUtils.clamp((la * la + d * d - lb * lb) / (2 * la * d), -1, 1);
    const elbowW = this.vT
      .copy(this.vA)
      .addScaledVector(this.vReachDir, la * cosA)
      .addScaledVector(side, la * Math.sqrt(1 - cosA * cosA));
    const wristW = this.vPerp.copy(this.vA).addScaledVector(this.vReachDir, d);

    this.aimBone(leg.a, this.vB, elbowW);
    leg.c.getWorldPosition(this.vC);
    this.aimBone(leg.b, this.vC, wristW);
    leg.tip.getWorldPosition(this.vC);
    this.aimBone(leg.c, this.vC, this.vFoot.copy(paw).applyQuaternion(toWorld).multiplyScalar(la).add(wristW));
    if (w < 0.999) {
      leg.a.quaternion.copy(qa.slerp(leg.a.quaternion, w));
      leg.b.quaternion.copy(qb.slerp(leg.b.quaternion, w));
      leg.c.quaternion.copy(qc.slerp(leg.c.quaternion, w));
      leg.a.updateMatrixWorld(true);
    }
  }

  private applyThrow(throwU: number, s: -1 | 1): void {
    const leg = this.frontLeg(s);
    if (!leg) return;
    let liftRx = 0;
    let sweepRy = 0;
    let flareRz = 0;
    let elbowRx = 0;
    let wristRx = 0;

    if (throwU < 0.15) {
      const w = throwU / 0.15;
      const e = 1 - (1 - w) * (1 - w);
      liftRx = 0.9 * e;
      sweepRy = -s * 0.32 * e;
      flareRz = s * 0.38 * e;
      elbowRx = -0.65 * e;
      wristRx = -0.4 * e;
    } else if (throwU < 0.56) {
      const r = (throwU - 0.15) / 0.41;
      const pitchCurve = 1 - Math.pow(1 - r, 2.5);
      const extPeak = Math.sin(r * Math.PI);
      liftRx = THREE.MathUtils.lerp(0.9, 1.3, pitchCurve) + extPeak * 0.16;
      sweepRy = THREE.MathUtils.lerp(-s * 0.32, s * 0.18, pitchCurve);
      flareRz = THREE.MathUtils.lerp(s * 0.38, 0.0, pitchCurve);
      elbowRx = THREE.MathUtils.lerp(-0.65, 0.2, pitchCurve);
      wristRx = THREE.MathUtils.lerp(-0.4, 0.45, pitchCurve);
    } else {
      const rec = (throwU - 0.56) / 0.44;
      const easeOut = 1 - rec * rec;
      liftRx = 1.3 * easeOut;
      sweepRy = s * 0.18 * easeOut;
      elbowRx = 0.2 * easeOut;
      wristRx = 0.45 * easeOut;
    }

    this.rotModel(leg.a, liftRx, sweepRy, flareRz);
    this.rotModel(leg.b, elbowRx, 0, 0);
    this.rotModel(leg.c, wristRx, 0, 0);
  }

  /**
   * Cute feline self-grooming animation: raises one front paw up to mouth level for
   * 3 rhythmic licks, then arcs smoothly up over the cheek & ear for a face-wash swipe!
   */
  private applyGroom(healBlend: number, healPhase: number, s: -1 | 1): void {
    const leg = this.frontLeg(s);
    if (!leg) return;
    const b = THREE.MathUtils.clamp(healBlend, 0, 1);
    const cycle4 = ((healPhase % 4) + 4) % 4;

    let liftRx = 1.18;
    let sweepRy = s * 0.36;
    let flareRz = -s * 0.22;
    let elbowRx = -1.08;
    let wristRx = -0.58;

    if (cycle4 < 3.0) {
      // Rhythmic paw bob synced with each tongue lick
      const u = cycle4 % 1;
      const bob = Math.sin(u * Math.PI);
      liftRx = 1.16 + 0.1 * bob;
      sweepRy = s * (0.36 + 0.06 * bob);
      flareRz = -s * 0.24;
      elbowRx = -1.06 - 0.14 * bob;
      wristRx = -0.55 - 0.18 * bob;
    } else {
      // Cheek & ear face-wash circular sweep!
      const washU = cycle4 - 3.0;
      if (washU < 0.36) {
        const w = Math.sin((washU / 0.36) * Math.PI * 0.5);
        liftRx = THREE.MathUtils.lerp(1.18, 1.72, w);
        sweepRy = s * THREE.MathUtils.lerp(0.36, 0.14, w);
        flareRz = -s * THREE.MathUtils.lerp(0.22, -0.18, w);
        elbowRx = THREE.MathUtils.lerp(-1.08, -1.42, w);
        wristRx = THREE.MathUtils.lerp(-0.58, -0.78, w);
      } else if (washU < 0.78) {
        const r = (washU - 0.36) / 0.42;
        const wipe = Math.sin(r * Math.PI * 0.5);
        liftRx = THREE.MathUtils.lerp(1.72, 1.05, wipe);
        sweepRy = s * THREE.MathUtils.lerp(0.14, 0.46, wipe);
        flareRz = -s * THREE.MathUtils.lerp(-0.18, 0.28, wipe);
        elbowRx = THREE.MathUtils.lerp(-1.42, -0.95, wipe);
        wristRx = THREE.MathUtils.lerp(-0.78, -0.45, wipe);
      } else {
        const rec = (washU - 0.78) / 0.22;
        liftRx = THREE.MathUtils.lerp(1.05, 1.18, rec);
        sweepRy = s * THREE.MathUtils.lerp(0.46, 0.36, rec);
        flareRz = -s * THREE.MathUtils.lerp(0.28, 0.22, rec);
        elbowRx = THREE.MathUtils.lerp(-0.95, -1.08, rec);
        wristRx = THREE.MathUtils.lerp(-0.45, -0.58, rec);
      }
    }

    this.rotModel(leg.a, liftRx * b, sweepRy * b, flareRz * b);
    this.rotModel(leg.b, elbowRx * b, 0, 0);
    this.rotModel(leg.c, wristRx * b, s * 0.16 * b, 0);
  }

  /**
   * Computes 4 world-space claw-tip coordinates fanned across the striking front paw.
   * Call AFTER `root.updateMatrixWorld(true)`.
   */
  public populateClawTipsWorld(
    side: -1 | 1,
    outTips: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
  ): boolean {
    if (this.carried?.kind === 'pan' && this.carried.group.visible) {
      for (let i = 0; i < 4; i++) {
        this.carried.group.localToWorld(outTips[i].set(0, 22 + 6 * i, 0));
      }
      return true;
    }
    // Holding the scratcher: the swoosh trails come off its far end instead of the claws
    const sp = this.scratcher;
    if (sp && sp.group.visible && !this.debris.some((d) => d.launched)) {
      for (let i = 0; i < 4; i++) {
        outTips[i].set(0, sp.tipY * (0.55 + 0.15 * i), 0);
        sp.group.localToWorld(outTips[i]);
      }
      return true;
    }
    const leg = this.frontLeg(side);
    if (!leg) return false;

    leg.tip.getWorldPosition(this.vPawWorld);
    leg.a.getWorldPosition(this.vShoulderWorld);

    this.vReachDir.subVectors(this.vPawWorld, this.vShoulderWorld);
    if (this.vReachDir.lengthSq() < 1e-4) {
      this.vReachDir.set(1, 0, 0);
    } else {
      this.vReachDir.normalize();
    }

    // Project claw tips slightly ahead of the paw so slash trails lead cleanly in front of the cat
    this.vPawWorld.addScaledVector(this.vReachDir, 5.5);
    this.vFanAxis.crossVectors(this.vReachDir, this.vUp);
    if (this.vFanAxis.lengthSq() < 1e-4) {
      this.vFanAxis.set(0, 0, 1);
    } else {
      this.vFanAxis.normalize();
    }

    const offsets = [-3.6, -1.2, 1.2, 3.6];
    for (let i = 0; i < 4; i++) {
      outTips[i]
        .copy(this.vPawWorld)
        .addScaledVector(this.vFanAxis, offsets[i])
        .setY(Math.max(10, this.vPawWorld.y + (1.5 - Math.abs(i - 1.5)) * 1.1));
    }
    return true;
  }

  /**
   * Computes the world-space palm release coordinate of the throwing front paw.
   * Call AFTER `root.updateMatrixWorld(true)`.
   */
  public populateThrowPawWorld(side: -1 | 1, outPaw: THREE.Vector3): boolean {
    const leg = this.frontLeg(side);
    if (!leg) return false;

    leg.tip.getWorldPosition(outPaw);
    leg.c.getWorldPosition(this.vShoulderWorld);
    this.vReachDir.subVectors(outPaw, this.vShoulderWorld);
    if (this.vReachDir.lengthSq() > 1e-4) {
      this.vReachDir.normalize();
      outPaw.addScaledVector(this.vReachDir, 4.0);
    }
    outPaw.y = Math.max(12, outPaw.y);
    return true;
  }

  /**
   * Populates the mid-back dorsal surface position and orientation in `this.group`
   * (`poseRoot`-local) space so wearable props (like the Healing Pack backpack) sit
   * snugly on the cat's back across all animations and breeds.
   */
  public populateBackAnchorLocal(
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion
  ): boolean {
    if (!this.ready || !this.backAnchor) return false;
    this.group.updateMatrixWorld(true);
    this.backAnchor.getWorldPosition(outPos);
    this.group.worldToLocal(outPos);
    this.backAnchor.getWorldQuaternion(outQuat);
    this.group.getWorldQuaternion(this.qWorld).invert();
    outQuat.premultiply(this.qWorld);
    return true;
  }

  /** The breed's measured back and girth, for shaping the pack (null until the model is ready). */
  public getBackFit(): BackFit | null {
    return this.ready ? this.backFit : null;
  }

  /**
   * Path of the pack's straps around the posed torso, in the back anchor's frame. `anchorPos` and
   * `anchorQuat` are what `populateBackAnchorLocal` returned this frame. Null = keep the last shape.
   */
  public getStrapPath(
    anchorPos: THREE.Vector3, anchorQuat: THREE.Quaternion, dt: number
  ): Float32Array | null {
    if (!this.ready || !this.backFit) return null;
    if (this.backFit.strapsSettled && ++this.strapAge < strapInterval) return null;
    this.strapAge = 0;
    this.strapFrame
      .compose(anchorPos, anchorQuat, UNIT_SCALE)
      .premultiply(this.group.matrixWorld)
      .invert();
    return this.backFit.strapPath(this.strapFrame, dt);
  }

  /** Measured torso half-width in `poseRoot`-local units for fitting the vest. */
  public getTorsoHalfWidthLocal(): number {
    return this.backHalfWidth * this.profile.localScale;
  }

  public setRaisedFur(amount: number, wearingGear: boolean, shells: number, wet: number): void {
    for (const coat of this.coats) coat.update(shells, wet, amount, wearingGear);
  }

  public dispose(): void {
    this.disposed = true;
    for (const coat of this.coats) coat.dispose();
    this.coats.length = 0;
    this.poseMorphs.length = 0;
    for (const entry of this.materials) {
      entry.mat.dispose();
    }
    this.materials.length = 0;
    for (const d of this.lickTongueDisposables) {
      d.dispose();
    }
    this.lickTongueDisposables.length = 0;
    this.carried?.dispose();
    this.carried = null;
    this.scratcher?.dispose();
    this.scratcher = null;
    this.bones.clear();
    this.restQuats.clear();
    this.legs = [];
  }
}
