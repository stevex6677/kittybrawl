import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Scale of milky.glb inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * The stylized Smart Mesh model spans 1.0 model units nose-to-tail-tip along +X and
 * 0.71 units from the floor to the ear tips; paws rest at y = 0 in the bind pose.
 */
export const MILKY_LOCAL_SCALE = 60;

/**
 * poseRoot lift (poseRoot-local units, multiplied by baseS in PlushCat3D) that rests
 * Milky's flank on the floor once the KO roll has turned her 90 degrees onto her side.
 */
export const MILKY_KO_LIFT = 0.17 * MILKY_LOCAL_SCALE;

/**
 * Bone names in milky.glb (Three.js strips the `tripo::` colons).
 *
 * Tripo's quadruped auto-rig mislabels several chains on this mesh, so the names
 * below are mapped by bone position, not by their Tripo label:
 * - `tripo0_Right_Limb_0` is the chest/neck bone that carries BOTH front legs.
 * - `tripo0_Right_Limb_1..5` is the LEFT front leg (scapula, shoulder, elbow, wrist, toe).
 * - `bone_30..34` is the RIGHT front leg.
 * - `tripo0_Left_Limb_0..3` / `tripo1_Right_Limb_0..3` are the left / right hind legs
 *   (hip, knee, hock, toe).
 * - `tripo1_Left_Limb_0` is the tail tip.
 * - Only the right ear is rigged (`tripoHead_2/3`); the left ear is skinned to the skull.
 */
const BONE = {
  root: 'tripoRoot',
  spine0: 'tripoSpine_0',
  spine1: 'tripoSpine_1',
  neck: 'tripoHead_0',
  head: 'tripoHead_1',
  nose: 'bone_23',
  tail: [
    'tripoTail_0',
    'tripoTail_1',
    'tripoTail_2',
    'tripoTail_3',
    'tripoTail_4',
    'tripo1_Left_Limb_0',
  ],
} as const;

type LegKey = 'FL' | 'FR' | 'HL' | 'HR';

interface LegDef {
  key: LegKey;
  front: boolean;
  /** -1 = cat's left (-Z), +1 = cat's right (+Z) */
  side: -1 | 1;
  /** Front: [scapula, shoulder, elbow, wrist, toe]. Hind: [hip, knee, hock, toe]. */
  chain: string[];
  /** Gait phase offsets (cycles) for [walk, trot, gallop]. */
  offsets: [number, number, number];
}

const LEG_DEFS: LegDef[] = [
  {
    key: 'FL',
    front: true,
    side: -1,
    chain: [
      'tripo0_Right_Limb_1',
      'tripo0_Right_Limb_2',
      'tripo0_Right_Limb_3',
      'tripo0_Right_Limb_4',
      'tripo0_Right_Limb_5',
    ],
    offsets: [0, 0, 0],
  },
  {
    key: 'FR',
    front: true,
    side: 1,
    chain: ['bone_30', 'bone_31', 'bone_32', 'bone_33', 'bone_34'],
    offsets: [0.5, 0.5, 0.1],
  },
  {
    key: 'HL',
    front: false,
    side: -1,
    chain: [
      'tripo0_Left_Limb_0',
      'tripo0_Left_Limb_1',
      'tripo0_Left_Limb_2',
      'tripo0_Left_Limb_3',
    ],
    offsets: [0.75, 0.5, 0.5],
  },
  {
    key: 'HR',
    front: false,
    side: 1,
    chain: [
      'tripo1_Right_Limb_0',
      'tripo1_Right_Limb_1',
      'tripo1_Right_Limb_2',
      'tripo1_Right_Limb_3',
    ],
    offsets: [0.25, 0, -0.4],
  },
];

// -----------------------------------------------------------------------------
// Gait tuning (model units, 1.0 = nose-to-tail-tip)
// -----------------------------------------------------------------------------
/** Fraction of each cycle a paw is planted, for [walk, trot, gallop]. */
const GAIT_DUTY: [number, number, number] = [0.62, 0.45, 0.27];
/** Peak paw lift during swing, for [walk, trot, gallop]. */
const GAIT_LIFT_FRONT: [number, number, number] = [0.034, 0.05, 0.062];
const GAIT_LIFT_HIND: [number, number, number] = [0.03, 0.045, 0.056];
/** Longest stance sweep a leg can cover without over-extending. */
const MAX_STANCE_SWEEP = 0.26;
/** Walk -> trot and trot -> gallop blend windows (model units / s). */
const TROT_BLEND: [number, number] = [0.55, 1.1];
const GALLOP_BLEND: [number, number] = [1.7, 2.5];

/** Stride frequency (Hz) of each gait at model speed `v` (model units / s). */
function gaitFrequency(v: number, wTrot: number, wGallop: number): number {
  const fWalk = 1.25 + 0.9 * v;
  const fTrot = 1.7 + 0.7 * v;
  const fGallop = 2.3 + 0.48 * v;
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(fWalk, fTrot, wTrot), fGallop, wGallop);
}

function blend3(v: [number, number, number], wTrot: number, wGallop: number): number {
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(v[0], v[1], wTrot), v[2], wGallop);
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

/** Eased piecewise interpolation of `vals` over ascending `keys` (clamped at both ends). */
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

interface MilkyTemplate {
  scene: THREE.Group;
}

let templatePromise: Promise<MilkyTemplate> | null = null;

function resolveMilkyGlbUrl(): string {
  const base =
    (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ??
    '/';
  return `${base}models/milky.glb`;
}

export function loadMilkyTemplate(customUrl?: string): Promise<MilkyTemplate> {
  if (!templatePromise) {
    templatePromise = (async () => {
      await MeshoptDecoder.ready;
      const loader = new GLTFLoader();
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.loadAsync(customUrl ?? resolveMilkyGlbUrl());
      return { scene: gltf.scene };
    })();
  }
  return templatePromise;
}

/** For Node unit verification where buffer is parsed directly without XHR. */
export async function parseMilkyTemplateFromBuffer(
  arrayBuffer: ArrayBuffer
): Promise<MilkyTemplate> {
  await MeshoptDecoder.ready;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
    loader.parse(arrayBuffer, '', resolve as (g: unknown) => void, reject);
  });
  return { scene: gltf.scene };
}

export interface MilkyPoseInputs {
  alive: boolean;
  koProgress: number;
  /** Planar speed in world units / s (drives stride-locked gait). */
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
  heal: number;
  /** Continuous grooming phase (~2.8 beats/sec: 3 paw licks + 1 cheek/ear wash) */
  healPhase: number;
  /** Which front paw (-1 = left, +1 = right) is raised for grooming */
  healSide: -1 | 1;
  hurt: number;
  wet: number;
  turnLean: number;
  actionTwistY: number;
  scratchU: number | null;
  scratchSide: -1 | 1;
  throwU: number | null;
  throwSide: -1 | 1;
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
  playerId: 0 | 1;
}

interface LegRig {
  def: LegDef;
  scap: THREE.Bone | null;
  a: THREE.Bone;
  b: THREE.Bone;
  c: THREE.Bone;
  tip: THREE.Bone;
  /** Rest local positions of elbow/knee (`b`) and wrist/hock (`c`) for gentle sit reach. */
  restBPos: THREE.Vector3;
  restCPos: THREE.Vector3;
  /** Rest toe position in model space. */
  restTip: THREE.Vector3;
  /** Rest wrist/hock -> toe vector in model space. */
  restFoot: THREE.Vector3;
  /** Per-frame model-space toe target. */
  target: THREE.Vector3;
  /** Per-frame paw flex (radians about +Z) applied to restFoot. */
  flex: number;
  /** Per-frame horizontal offset from rest (drives scapula swing). */
  dx: number;
}

/**
 * Stylized Tripo Smart Mesh Milky with a fully procedural, stride-locked quadruped gait:
 * - Walk (lateral sequence) -> trot (diagonal pairs) -> gallop (bound) blended by speed
 * - Gait phase advances by distance travelled / stride length, so planted paws never skate
 * - Analytic 2-bone leg IK (+ scapula swing, wrist/hock paw flex) keeps all 4 paws on y = 0
 *   through sitting, braking crouch, treat-eating, jump coil/landing and turn leans
 * - Spine flex & pitch rocking at the gallop, stabilized head, streaming/wagging ringed tail
 * - 0.36s front-leg claw swipe & 0.34s toy-spring throw layered on top of the planted leg
 * - Live world-space 4-claw tip emitters, paw release point and nose-anchored lick tongue
 */
export class MilkyGlbRig {
  public readonly group = new THREE.Group();
  private readonly modelPivot = new THREE.Group();

  private ready = false;
  private disposed = false;

  private clonedScene: THREE.Object3D | null = null;
  private materials: {
    mat: THREE.MeshStandardMaterial;
    baseRoughness: number;
  }[] = [];

  private readonly bones = new Map<string, THREE.Bone>();
  private readonly restQuats = new Map<THREE.Bone, THREE.Quaternion>();
  private rootBone: THREE.Bone | null = null;
  private readonly rootRestPos = new THREE.Vector3();
  private readonly rootRestQuat = new THREE.Quaternion();
  /** Static transform: root's parent space <- model (clonedScene) space. */
  private readonly rootParentFromModel = new THREE.Matrix4();
  private readonly qRootParentFromModel = new THREE.Quaternion();
  private rootParentScale = 1;
  /** Model-space hip midpoint (sit/eat pivot) and body center (gait rocking pivot). */
  private readonly hipPivot = new THREE.Vector3(-0.2, 0.35, 0);
  private readonly bodyPivot = new THREE.Vector3(0, 0.34, 0);
  private legs: LegRig[] = [];

  // Gait state
  private gaitPhase = 0;
  private vSmooth = 0;
  private gaitAmp = 0;
  /** Jump height change, held from the coil through the whole flight. */
  private jumpRiseLatched = 0;
  private airULatched = 1;

  // Glossy wet-pink licking tongue placed in poseRoot space at Milky's muzzle when eating treats
  private readonly lickTongueGroup = new THREE.Group();
  private readonly lickTongueTipPivot = new THREE.Group();
  private readonly lickTongueDisposables: { dispose: () => void }[] = [];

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
  private readonly bodyDq = new THREE.Quaternion();
  private readonly bodyPivotNow = new THREE.Vector3();
  private readonly bodyOffset = new THREE.Vector3();

  constructor(preloadedTemplate?: MilkyTemplate) {
    this.group.visible = false;
    // milky.glb already faces +X (poseRoot forward) with +Z = cat's right flank.
    this.modelPivot.scale.setScalar(MILKY_LOCAL_SCALE);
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

    if (preloadedTemplate) {
      this.initFromTemplate(preloadedTemplate);
    } else {
      loadMilkyTemplate()
        .then((tpl) => {
          if (!this.disposed) {
            this.initFromTemplate(tpl);
          }
        })
        .catch((err) => {
          console.warn('[MilkyGlbRig] Failed to load milky.glb:', err);
        });
    }
  }

  private initFromTemplate(tpl: MilkyTemplate): void {
    const cloned = SkeletonUtils.clone(tpl.scene);
    this.clonedScene = cloned;

    cloned.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        const bone = obj as THREE.Bone;
        this.bones.set(bone.name, bone);
        this.restQuats.set(bone, bone.quaternion.clone());
      }
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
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
          }
          // Plush fur is fully dielectric (glTF omits metallicFactor -> defaults to 1, which darkens it)
          cm.metalness = 0.0;
          cm.metalnessMap = null;
          // Soft matte felt: ignore the baked roughness variation and keep a gentle sheen
          cm.roughnessMap = null;
          cm.roughness = 0.82;
          cm.color.setRGB(1.32, 1.32, 1.32);
          cm.envMapIntensity = 1.0;
          if (cm.normalScale) {
            cm.normalScale.set(0.55, 0.55);
          }
          this.materials.push({ mat: cm, baseRoughness: 0.82 });
          return cm;
        });
        mesh.material = Array.isArray(mesh.material)
          ? clonedMats
          : clonedMats[0];
      }
    });

    // Capture rest-pose model-space data before attaching (matrixWorld == model space here)
    cloned.position.set(0, 0, 0);
    cloned.quaternion.identity();
    cloned.scale.setScalar(1);
    cloned.updateMatrixWorld(true);

    const root = this.bones.get(BONE.root) ?? null;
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

    const hipL = this.bones.get(LEG_DEFS[2].chain[0]);
    const hipR = this.bones.get(LEG_DEFS[3].chain[0]);
    if (hipL && hipR) {
      this.hipPivot
        .copy(hipL.getWorldPosition(this.vA))
        .add(hipR.getWorldPosition(this.vB))
        .multiplyScalar(0.5);
    }

    this.legs = [];
    for (const def of LEG_DEFS) {
      const names = def.front ? def.chain.slice(1) : def.chain;
      const [a, b, c, tip] = names.map((n) => this.bones.get(n));
      if (!a || !b || !c || !tip) continue;
      const restTip = tip.getWorldPosition(new THREE.Vector3());
      const restFoot = restTip.clone().sub(c.getWorldPosition(new THREE.Vector3()));
      this.legs.push({
        def,
        scap: def.front ? (this.bones.get(def.chain[0]) ?? null) : null,
        a,
        b,
        c,
        tip,
        restBPos: b.position.clone(),
        restCPos: c.position.clone(),
        restTip,
        restFoot,
        target: new THREE.Vector3(),
        flex: 0,
        dx: 0,
      });
    }

    this.modelPivot.add(cloned);
    this.ready = true;
  }

  public isReady(): boolean {
    return this.ready;
  }

  public resetTransient(): void {
    this.gaitPhase = 0;
    this.vSmooth = 0;
    this.gaitAmp = 0;
    this.jumpRiseLatched = 0;
    this.airULatched = 1;
  }

  // ---------------------------------------------------------------------------
  // Bone helpers (all angles/axes in model space: +X forward, +Y up, +Z right)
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

  private rot(name: string, pitch: number, yaw: number, roll: number): void {
    this.rotModel(this.bones.get(name), pitch, yaw, roll);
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
  private solveLeg(leg: LegRig, sit = 0): void {
    // Scapula follows the reach so the shoulder joint travels with the stride;
    // when sitting upright, counter-rotate the scapula downward and gently lengthen the
    // front upper/lower arm segments so straight vertical front legs stay planted on y = 0.
    if (leg.scap) {
      const strideSwing = THREE.MathUtils.clamp(leg.dx * 2.8, -0.5, 0.5) * (1 - sit);
      this.rotModel(leg.scap, strideSwing - 0.72 * sit, 0, 0);
    }
    if (leg.def.front && sit > 0.001) {
      const reachScale = 1 + 0.17 * sit;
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
    const la = this.vA.distanceTo(this.vB);
    const lb = this.vB.distanceTo(this.vTmp2);

    // Bend direction (elbow back / knee forward) taken from the current unsolved chain
    this.vDir.subVectors(this.vTmp2, this.vA).normalize();
    this.vPole.subVectors(this.vB, this.vA);
    this.vPole.addScaledVector(this.vDir, -this.vPole.dot(this.vDir));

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
  }

  public update(inp: MilkyPoseInputs): void {
    if (!this.ready || !this.clonedScene) return;

    // 1. Reset all bones to the symmetric standing bind pose
    for (const [bone, restQ] of this.restQuats.entries()) {
      bone.quaternion.copy(restQ);
    }
    if (this.rootBone) {
      this.rootBone.position.copy(this.rootRestPos);
    }
    for (const leg of this.legs) {
      leg.b.position.copy(leg.restBPos);
      leg.c.position.copy(leg.restCPos);
    }

    this.modelPivot.position.set(0, 0, 0);
    this.modelPivot.rotation.set(0, 0, 0);
    this.group.updateWorldMatrix(true, false);
    this.clonedScene.updateMatrixWorld(true);
    this.clonedScene.getWorldQuaternion(this.qSceneInv).invert();

    if (!inp.alive) {
      this.updateKo(inp);
    } else {
      this.updateAlive(inp);
    }

    // PBR Hurt Flash & Wet Fur Sheen
    for (const entry of this.materials) {
      if (inp.hurt > 0.01) {
        entry.mat.emissive.setRGB(0.85, 0.22, 0.14);
        entry.mat.emissiveIntensity = inp.hurt * 0.52;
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

  private updateKo(inp: MilkyPoseInputs): void {
    this.lickTongueGroup.visible = false;
    // PlushCat3D rolls poseRoot 90 deg about +X (onto her right flank). Shift the body's
    // mid-height back over the shadow so the roll pivots around her torso, not her paws.
    const k = inp.koProgress;
    const ease = 1 - Math.pow(1 - k, 3);
    this.modelPivot.position.set(0, -0.3 * MILKY_LOCAL_SCALE * ease, 0);
    this.modelPivot.updateMatrixWorld(true);
    this.clonedScene!.getWorldQuaternion(this.qSceneInv).invert();

    const wig = Math.sin(inp.time * 6.5 + inp.playerId) * 0.08;
    this.rot(BONE.neck, -0.25 * k, wig, 0.12 * k);
    this.rot(BONE.head, -0.15 * k, 0, 0.1 * k);
    // Floppy limbs drooping toward the floor (her right side)
    for (const leg of this.legs) {
      const fl = leg.def.front ? 1 : -1;
      const w = leg.def.side > 0 ? wig : -wig;
      this.rotModel(leg.a, fl * 0.35 * k + w, 0, 0.3 * k);
      this.rotModel(leg.b, -fl * 0.25 * k, 0, 0);
    }
    this.rot(BONE.tail[0], 0.9 * k, wig * 1.5, 0.2 * k);
    this.rot(BONE.tail[2], 0.35 * k, 0, 0);
    this.rot(BONE.tail[4], 0.25 * k, 0, 0);
  }

  private updateAlive(inp: MilkyPoseInputs): void {
    const dt = Math.max(0, inp.animSimDt);
    const sit = inp.sit;
    const loaf = inp.loaf;
    const eat = inp.eat;
    const heal = THREE.MathUtils.clamp(inp.heal, 0, 1);
    const gSide = inp.healSide;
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

    // -------------------------------------------------------------------------
    // A. Stride-locked gait clock
    // -------------------------------------------------------------------------
    const unitsPerModel = MILKY_LOCAL_SCALE * Math.max(0.05, inp.worldScale);
    const vModel = Math.max(0, inp.speed) / unitsPerModel;
    this.vSmooth += (vModel - this.vSmooth) * (1 - Math.exp(-dt * 12));
    const v = this.vSmooth;

    const wTrot = smoothstep(TROT_BLEND[0], TROT_BLEND[1], v);
    const wGallop = smoothstep(GALLOP_BLEND[0], GALLOP_BLEND[1], v);
    const duty = blend3(GAIT_DUTY, wTrot, wGallop);
    // Never let a planted paw cover more ground than the leg can reach: step faster instead
    const freq = Math.max(gaitFrequency(v, wTrot, wGallop), (v * duty) / MAX_STANCE_SWEEP);
    // Distance the body travels while a paw is planted == the paw's sweep, so it never skates
    const sweep = (duty * v) / freq;

    const gaitGate = (1 - sit) * (1 - eat) * (1 - heal) * (1 - air) * (1 - crouch * 0.85);
    const ampTarget = smoothstep(0.015, 0.16, v) * gaitGate;
    this.gaitAmp += (ampTarget - this.gaitAmp) * (1 - Math.exp(-dt * 14));
    const amp = this.gaitAmp;
    this.gaitPhase = fract(this.gaitPhase + freq * dt);
    const ph = this.gaitPhase;
    const TAU = Math.PI * 2;

    // Gait body motion (weighted per gait)
    const wWalk = 1 - wTrot;
    const wTrotOnly = wTrot * (1 - wGallop);
    const walkBob = -0.006 * Math.cos(TAU * 2 * (ph - duty * 0.5));
    const trotBob = -0.012 * Math.cos(TAU * 2 * (ph - duty * 0.5));
    const gallopBob = 0.012 * Math.cos(TAU * 2 * (ph - 0.46));
    const gaitBob =
      amp *
      (walkBob * wWalk * (1 - wGallop) + trotBob * wTrotOnly + gallopBob * wGallop);
    const gallopPitch = -0.075 * Math.cos(TAU * (ph - 0.16)) * wGallop * amp;
    const gallopFlex = Math.cos(TAU * (ph - 0.42)) * wGallop * amp;
    const walkSway = 0.025 * Math.sin(TAU * ph) * wWalk * (1 - wGallop) * amp;
    const runCrouch = (0.012 * wTrot + 0.03 * wGallop) * amp;

    // -------------------------------------------------------------------------
    // B. Whole-body posture (root): sit, eat, crouch, jump, lean
    // -------------------------------------------------------------------------
    const sitPitch = 0.86 * sit - 0.06 * inp.midSitTrans;
    const eatPitch = -0.2 * eat;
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
    const actionPitch = (isScratching || isThrowing ? 0.05 : 0) * (1 - sit);
    const bodyPitch = sitPitch + eatPitch + jumpPitch + gallopPitch + actionPitch + 0.02 * loaf;
    const bodyRoll = inp.turnLean * 0.1 * (1 - sit) + walkSway;
    const bodyYaw = 0;

    const hipW = Math.min(1, sit + eat);
    this.vTmp.copy(this.bodyPivot).lerp(this.hipPivot, hipW);
    this.bodyOffset.set(
      0.03 * eat - 0.025 * Math.max(crouch, launchCoil),
      gaitBob -
        runCrouch -
        0.255 * sit -
        0.02 * inp.midSitTrans -
        0.07 * loaf -
        0.025 * eat -
        0.12 * Math.max(crouch, launchCoil) -
        0.075 * land,
      0
    );
    this.applyBodyTransform(this.vTmp, bodyPitch, bodyRoll, bodyYaw, this.bodyOffset);

    // -------------------------------------------------------------------------
    // C. Spine flex, stabilized head, idle look & treat-lick nod
    // -------------------------------------------------------------------------
    const breath = inp.sitBreath * 0.02 * sit;
    // S-curve arch/extension: mid-back rises/falls while the shoulders stay at reach height
    // Same S-curve in flight: long extension off the push, back rounding as the hinds gather
    const airFlex = keyed(airU, AIR_KEYS, [0.35, -1, -0.35, 0.55, 0.25]) * air + 0.35 * crouch;
    const spineFlex0 = 0.11 * gallopFlex + 0.09 * airFlex + 0.06 * sit;
    const spineFlex1 = -0.17 * gallopFlex - 0.13 * airFlex + breath - 0.08 * eat - 0.02 * sit;
    this.rot(BONE.spine0, spineFlex0, -inp.turnLean * 0.18, 0);
    this.rot(BONE.spine1, spineFlex1, -inp.turnLean * 0.14, 0);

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
      const cycle4 = ((inp.healPhase % 4) + 4) % 4;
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

    const idleTilt =
      Math.sin(inp.time * 1.45 + inp.playerId * 2.1) * 0.075 * sit * (1 - heal) +
      Math.sin(inp.eatPhase * Math.PI) * 0.06 * eat +
      healHeadRoll * heal;
    const idleLookYaw =
      Math.sin(inp.time * 0.95 + inp.playerId * 1.7) * 0.12 * sit * (1 - heal);
    // Keep the gaze level while the body rocks, pitches into a sit or bows to a treat
    const stabilize = -(bodyPitch - eatPitch) * 0.85 - (spineFlex0 + spineFlex1) * 0.75;
    const neckPitch =
      stabilize - 0.5 * eat + lickHeadPitch * 0.4 * eat + healHeadPitch * 0.45 * heal;
    // Chin-up toward the high gameplay camera while idle/sitting so her face stays readable
    const idleChinUp =
      (0.07 + 0.12 * sit) * (1 - eat) * (1 - heal) * (1 - wGallop * amp) * (1 - air);
    // Eyes locked on the landing spot: up at a high target while coiling, down as she drops in
    const jumpLook =
      (0.16 * riseUp - 0.2 * riseDown) * crouch +
      keyed(airU, AIR_KEYS, [0.16 * riseUp - 0.2 * riseDown, 0.04, -0.04, -0.16, -0.12]) * air;
    const headPitch =
      idleChinUp +
      jumpLook +
      (isScratching ? -0.1 : isThrowing ? -0.06 : 0) -
      0.3 * eat +
      lickHeadPitch * 0.8 * eat +
      healHeadPitch * 0.75 * heal;
    const headYaw =
      inp.actionTwistY * 0.55 + idleLookYaw - inp.turnLean * 0.35 + healHeadYaw * heal;
    this.rot(BONE.neck, neckPitch, headYaw * 0.45, 0);
    this.rot(BONE.head, headPitch, headYaw * 0.55, idleTilt);

    // -------------------------------------------------------------------------
    // D. Expressive ringed tail: upright walk, streaming gallop, curled sit
    // -------------------------------------------------------------------------
    const wagFreq = eat > 0.2 ? 5.2 : 2.2 + inp.speedRatio * 3.0;
    const wagAmp =
      eat > 0.2
        ? 0.2
        : (0.1 + inp.speedRatio * 0.08) *
          (1 - sit * 0.5) *
          (1 - wGallop * 0.5) *
          (1 - 0.8 * Math.max(air, crouch));
    const wag =
      Math.sin(inp.time * wagFreq + inp.playerId * 1.7) * wagAmp - inp.turnLean * 0.3;
    const sitCurlSide = inp.playerId === 0 ? 1 : -1;
    const idleFlick = Math.sin(inp.time * 1.95 + inp.playerId * 2.3) * 0.12 * sit;
    // Tail: low and still in the coil, streams out behind in flight, and curls snugly around
    // the haunch just above the floor when sitting upright
    const stream = Math.max(wGallop * amp, 0.85 * air, 0.9 * crouch);
    const tailCounter = -bodyPitch * 0.5 * (1 - sit);
    this.rot(
      BONE.tail[0],
      tailCounter + 0.75 * stream + 0.24 * sit + 0.3 * loaf - 0.1 * inp.hurt + 0.12 * gallopFlex,
      wag * 0.45 + sitCurlSide * 0.72 * sit,
      wag * 0.3
    );
    this.rot(
      BONE.tail[1],
      0.25 * stream + 0.24 * sit,
      wag * 0.5 + sitCurlSide * 0.68 * sit,
      -sitCurlSide * 0.14 * sit
    );
    this.rot(
      BONE.tail[2],
      -0.1 * stream + 0.06 * sit,
      wag * 0.6 + sitCurlSide * 0.68 * sit + idleFlick,
      wag * 0.3 - sitCurlSide * 0.16 * sit
    );
    this.rot(
      BONE.tail[3],
      -0.15 * stream + 0.12 * sit,
      wag * 0.7 + sitCurlSide * 0.6 * sit + idleFlick * 1.3,
      0
    );
    this.rot(BONE.tail[4], -0.1 * stream + 0.18 * sit, wag * 0.8 + idleFlick * 1.5, 0);

    // -------------------------------------------------------------------------
    // E. Leg IK: planted stance, arcing swing, posture & airborne tucks
    // -------------------------------------------------------------------------
    this.clonedScene!.updateMatrixWorld(true);
    this.mSceneWorld.copy(this.clonedScene!.matrixWorld);
    const liftFront = blend3(GAIT_LIFT_FRONT, wTrot, wGallop) * amp;
    const liftHind = blend3(GAIT_LIFT_HIND, wTrot, wGallop) * amp;
    const stepSweep = sweep * amp;

    for (const leg of this.legs) {
      const def = leg.def;
      const off = blend3(def.offsets, wTrot, wGallop);
      const p = fract(ph + off);
      let dx = 0;
      let dy = 0;
      let flex = 0;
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
        dx += -0.105 * sit - 0.015 * eat + 0.02 * loaf + 0.015 * crouch;
      } else {
        dx += 0.095 * sit + 0.01 * loaf - 0.02 * crouch;
        dx -= 0.015 * wGallop * amp;
        // Sitting: hock settles onto the floor behind the paw
        // Coil: hocks sink toward the floor to load the haunches
        flex += 1.15 * sit + 0.35 * loaf + 0.85 * crouch;
      }

      leg.target.copy(leg.restTip);
      leg.target.x += dx;
      leg.target.y += dy;
      if (def.front && sit > 0.001) {
        leg.target.z *= 1 - 0.22 * sit;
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

      leg.dx = dx;
      leg.flex = flex;
      this.solveLeg(leg, sit);
    }

    // -------------------------------------------------------------------------
    // F. Claw Swipe (0.36s), Spring Pitch (0.34s), or Self-Licking Grooming
    // -------------------------------------------------------------------------
    if (scratchU !== null) {
      this.applySwipe(scratchU, inp.scratchSide);
    } else if (throwU !== null) {
      this.applyThrow(throwU, inp.throwSide);
    } else if (heal > 0.02) {
      this.applyGroom(heal, inp.healPhase, gSide);
    }

    // -------------------------------------------------------------------------
    // G. Treat-licking / self-grooming tongue anchored to the nose bone
    // -------------------------------------------------------------------------
    const angry = isScratching || inp.hurt > 0.05;
    const showEatLick = eat > 0.25 && !angry && !isThrowing;
    const showHealLick = !showEatLick && heal > 0.25 && healLickActive && !angry && !isThrowing;
    const showLick = showEatLick || showHealLick;
    this.lickTongueGroup.visible = showLick;
    const nose = this.bones.get(BONE.nose);
    if (showLick && nose) {
      const ext = tongueExt * (showEatLick ? eat : heal);
      nose.getWorldPosition(this.vTmp);
      this.group.worldToLocal(this.vTmp);
      if (showHealLick) {
        this.lickTongueGroup.position.set(
          this.vTmp.x + 0.5 + ext * 2.1,
          this.vTmp.y - 2.1 - ext * 0.7,
          this.vTmp.z + gSide * (0.45 + ext * 0.65)
        );
        this.lickTongueGroup.rotation.set(0, -gSide * 0.25, -0.32 - ext * 0.2);
        this.lickTongueGroup.scale.set(0.24 + ext * 0.55, 0.82, 0.82 + ext * 0.14);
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
      liftRx = 1.15 * easeOut;
      sweepRy = s * 0.18 * easeOut;
      elbowRx = 0.15 * easeOut;
      wristRx = 0.3 * easeOut;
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
   * Computes 4 world-space claw-tip coordinates fanned across Milky's striking front paw.
   * Call AFTER `root.updateMatrixWorld(true)`.
   */
  public populateClawTipsWorld(
    side: -1 | 1,
    outTips: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
  ): boolean {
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

    // Project claw tips slightly ahead of the paw so slash trails lead cleanly in front of Milky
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
   * Computes the world-space palm release coordinate of Milky's throwing front paw.
   * Call AFTER `root.updateMatrixWorld(true)`.
   */
  public populateThrowPawWorld(side: -1 | 1, outPaw: THREE.Vector3): boolean {
    const leg = this.frontLeg(side);
    if (!leg) return false;

    leg.tip.getWorldPosition(outPaw);
    leg.a.getWorldPosition(this.vShoulderWorld);
    this.vReachDir.subVectors(outPaw, this.vShoulderWorld);
    if (this.vReachDir.lengthSq() > 1e-4) {
      this.vReachDir.normalize();
      outPaw.addScaledVector(this.vReachDir, 4.0);
    }
    outPaw.y = Math.max(12, outPaw.y);
    return true;
  }

  public dispose(): void {
    this.disposed = true;
    for (const entry of this.materials) {
      entry.mat.dispose();
    }
    this.materials.length = 0;
    for (const d of this.lickTongueDisposables) {
      d.dispose();
    }
    this.lickTongueDisposables.length = 0;
    this.bones.clear();
    this.restQuats.clear();
    this.legs = [];
  }
}
