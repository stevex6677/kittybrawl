import * as THREE from 'three';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/**
 * Scale inside PlushCat3D.poseRoot (which itself scales by CAT_SCALE = 1.31).
 * milky.glb has nose-to-tail Z span [-0.5..+0.5] = 1.00 and shoulder height ~0.56.
 * 43.0 local units * 1.31 = ~56 world units nose-to-tail (~45 nose-to-rump), matching
 * the gameplay collision radius (22) and team ground ring (28).
 */
const MILKY_LOCAL_SCALE = 58.0;

/**
 * Timestamp (seconds) in `preset:quadruped:walk` where all four paws sit in their
 * most symmetric, balanced stance (FL z=-0.298, FR z=-0.304).
 */
const NEUTRAL_STANCE_TIME = 0.051;

interface MilkyTemplate {
  scene: THREE.Group;
  walkClip: THREE.AnimationClip | null;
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
      const walkClip = gltf.animations[0] ?? null;
      return { scene: gltf.scene, walkClip };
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
  const gltf = await new Promise<{
    scene: THREE.Group;
    animations: THREE.AnimationClip[];
  }>((resolve, reject) => {
    loader.parse(arrayBuffer, '', resolve as (g: unknown) => void, reject);
  });
  return {
    scene: gltf.scene,
    walkClip: gltf.animations[0] ?? null,
  };
}

export interface MilkyPoseInputs {
  alive: boolean;
  koProgress: number;
  speedRatio: number;
  sit: number;
  midSitTrans: number;
  sitBreath: number;
  loaf: number;
  eat: number;
  eatPhase: number;
  hurt: number;
  wet: number;
  turnLean: number;
  actionTwistY: number;
  scratchU: number | null;
  scratchSide: -1 | 1;
  throwU: number | null;
  throwSide: -1 | 1;
  animSimDt: number;
  time: number;
  playerId: 0 | 1;
  jumpCrouch?: number;
  jumpAir?: number;
  jumpVn?: number;
  jumpSpinePitch?: number;
}

/**
 * Photorealistic Tripo3D-modeled Milky quadruped rig with hybrid animation:
 * - In-place `preset:quadruped:walk` skeletal clip scaled to live movement speed
 * - Smooth neutral-stance settle + proud sitting haunch fold & breathing
 * - Braking loaf crouch, turn lean, head counter-aim, airplane ears & 7-bone tail wag
 * - 0.36s alternating front-leg claw swipe & 0.34s toy-spring pitcher throw
 * - Live world-space 4-claw tip emitters & paw release point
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

  private mixer: THREE.AnimationMixer | null = null;
  private walkAction: THREE.AnimationAction | null = null;
  private walkDuration = 2.5667;
  private walkClock = NEUTRAL_STANCE_TIME;

  private readonly bones = new Map<string, THREE.Bone>();
  private readonly restQuats = new Map<THREE.Bone, THREE.Quaternion>();

  // Glossy wet-pink licking tongue placed in poseRoot space at Milky's muzzle when eating treats
  private readonly lickTongueGroup = new THREE.Group();
  private readonly lickTongueTipPivot = new THREE.Group();
  private readonly lickTongueDisposables: { dispose: () => void }[] = [];

  // Scratch vectors/quaternions to keep per-frame allocations at zero
  private readonly qSceneInv = new THREE.Quaternion();
  private readonly qParentWorld = new THREE.Quaternion();
  private readonly qParentScene = new THREE.Quaternion();
  private readonly qModelDelta = new THREE.Quaternion();
  private readonly qLocalDelta = new THREE.Quaternion();
  private readonly eulerScratch = new THREE.Euler();
  private readonly vPawWorld = new THREE.Vector3();
  private readonly vShoulderWorld = new THREE.Vector3();
  private readonly vReachDir = new THREE.Vector3();
  private readonly vFanAxis = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3(0, 1, 0);

  constructor(preloadedTemplate?: MilkyTemplate) {
    this.group.visible = false;
    // Rotate glTF forward (-Z) -> poseRoot forward (+X), glTF right (+X) -> poseRoot right (+Z)
    this.modelPivot.rotation.y = -Math.PI / 2;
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
          // Cat fur is 100% dielectric (glTF defaults metallicFactor=1 with ORM map, which darkens diffuse fur)
          cm.metalness = 0.0;
          cm.metalnessMap = null;
          cm.roughness = 0.86;
          cm.color.setRGB(1.42, 1.40, 1.38);
          cm.envMapIntensity = 1.25;
          if (cm.normalScale) {
            cm.normalScale.set(0.75, 0.75);
          }
          const baseRoughness = 0.86;
          this.materials.push({ mat: cm, baseRoughness });
          return cm;
        });
        mesh.material = Array.isArray(mesh.material)
          ? clonedMats
          : clonedMats[0];
      }
    });

    this.modelPivot.add(cloned);

    if (tpl.walkClip) {
      this.walkDuration = Math.max(0.1, tpl.walkClip.duration);
      this.mixer = new THREE.AnimationMixer(cloned);
      this.walkAction = this.mixer.clipAction(tpl.walkClip);
      this.walkAction.play();
      this.mixer.setTime(NEUTRAL_STANCE_TIME);
    }

    this.ready = true;
  }

  public isReady(): boolean {
    return this.ready;
  }

  public resetTransient(): void {
    this.walkClock = NEUTRAL_STANCE_TIME;
    if (this.mixer) {
      this.mixer.setTime(NEUTRAL_STANCE_TIME);
    }
  }

  /**
   * Rotate `bone` by Euler angles `(rx, ry, rz)` expressed in glTF model space:
   * - `+X` (`rx`): cat's right axis (+rx swings downward legs forward toward `-Z`, or pitches spine upward/back)
   * - `+Y` (`ry`): cat's up axis (+ry turns head/limbs left `-X`, -ry turns right `+X`)
   * - `+Z` (`rz`): cat's backward axis (+rz rolls/abducts downward legs toward right `+X`)
   */
  private rotateBoneModelEuler(
    boneName: string,
    rx: number,
    ry: number,
    rz: number
  ): void {
    if (Math.abs(rx) < 1e-5 && Math.abs(ry) < 1e-5 && Math.abs(rz) < 1e-5) {
      return;
    }
    const bone = this.bones.get(boneName);
    if (!bone || !this.clonedScene) return;

    this.clonedScene.getWorldQuaternion(this.qSceneInv).invert();
    if (bone.parent) {
      bone.parent.updateWorldMatrix(true, false);
      bone.parent.getWorldQuaternion(this.qParentWorld);
      this.qParentScene.multiplyQuaternions(this.qSceneInv, this.qParentWorld);
    } else {
      this.qParentScene.identity();
    }

    this.eulerScratch.set(rx, ry, rz, 'YXZ');
    this.qModelDelta.setFromEuler(this.eulerScratch);

    // qLocalDelta = qParentScene^-1 * qModelDelta * qParentScene
    this.qLocalDelta
      .copy(this.qParentScene)
      .invert()
      .multiply(this.qModelDelta)
      .multiply(this.qParentScene);

    bone.quaternion.premultiply(this.qLocalDelta);
    bone.updateMatrix();
  }

  public update(inp: MilkyPoseInputs): void {
    if (!this.ready || !this.clonedScene) return;

    // 1. Reset all bones to rest bind pose first so non-animated bones (neck/head/ears) never drift
    for (const [bone, restQ] of this.restQuats.entries()) {
      bone.quaternion.copy(restQ);
    }

    // 2. Advance or settle the baked quadruped walk cycle (paused cleanly during jump crouch & flight)
    const jumpCrouch = inp.jumpCrouch ?? 0;
    const jumpAir = inp.jumpAir ?? 0;
    const jumpVn = inp.jumpVn ?? 0;
    const jumpSpinePitch = inp.jumpSpinePitch ?? 0;

    const activeWalk = inp.alive
      ? inp.speedRatio *
        (1 - inp.sit * 0.92) *
        (1 - inp.loaf * 0.75) *
        (1 - inp.eat * 0.95) *
        (1 - jumpCrouch * 0.95) *
        (1 - jumpAir)
      : 0;

    if (this.mixer) {
      if (activeWalk > 0.025) {
        const rate = 0.85 + activeWalk * 2.05;
        this.walkClock =
          (this.walkClock + inp.animSimDt * rate) % this.walkDuration;
      } else {
        // Shortest-arc wrap toward NEUTRAL_STANCE_TIME so all 4 paws settle symmetrically
        let diff = NEUTRAL_STANCE_TIME - this.walkClock;
        const half = this.walkDuration * 0.5;
        if (diff > half) diff -= this.walkDuration;
        if (diff < -half) diff += this.walkDuration;
        const settleRate = 1 - Math.exp(-inp.animSimDt * 11.5);
        this.walkClock =
          (this.walkClock + diff * settleRate + this.walkDuration) %
          this.walkDuration;
      }
      this.mixer.setTime(this.walkClock);
    }

    // Update world matrices up to clonedScene before applying top-down model-space bone layers
    this.group.rotation.set(0, 0, inp.alive ? jumpSpinePitch * 0.72 : 0);
    this.group.updateWorldMatrix(true, false);
    this.modelPivot.position.set(0, 0, 0);
    this.modelPivot.rotation.set(0, -Math.PI / 2, 0);

    if (!inp.alive) {
      this.lickTongueGroup.visible = false;
      // Floppy KO limbs & relaxed tail; shift modelPivot down around torso center so 90-deg side flop rests on the floor
      const k = inp.koProgress;
      const ease = 1 - Math.pow(1 - k, 3);
      this.modelPivot.position.set(0, -24.5 * ease, 0);
      this.modelPivot.updateMatrix();
      const wig = Math.sin(inp.time * 6.5 + inp.playerId) * 0.08;
      this.rotateBoneModelEuler('bone_22', -0.22 * k, wig, 0.14 * k);
      this.rotateBoneModelEuler('tripo0_Left_Limb_0', 0.32 * k + wig, 0, -0.28 * k);
      this.rotateBoneModelEuler('tripo0_Right_Limb_0', 0.28 * k - wig, 0, 0.28 * k);
      this.rotateBoneModelEuler('tripo1_Left_Limb_0', -0.25 * k - wig, 0, -0.24 * k);
      this.rotateBoneModelEuler('tripo1_Right_Limb_0', -0.25 * k + wig, 0, 0.24 * k);
      this.rotateBoneModelEuler('tripoTail_0', 0.45 * k, wig * 1.5, 0);
      this.rotateBoneModelEuler('tripoTail_2', 0.32 * k, 0, 0);
    } else {
      const sit = inp.sit;
      const loaf = inp.loaf;
      const eat = inp.eat;
      const scratchU = inp.scratchU;
      const throwU = inp.throwU;
      const isScratching = scratchU !== null;
      const isThrowing = throwU !== null;
      const angry = isScratching || inp.hurt > 0.05;

      // Realistic cat-licking cadence (~4 laps/sec) matching PlushCat3D
      const lickU = ((inp.eatPhase % 1) + 1) % 1;
      let tongueExt = 0;
      let tongueTipCurl = 0;
      let lickHeadPitch = 0;
      if (eat > 0.01) {
        if (lickU < 0.46) {
          const w = lickU / 0.46;
          const ease = Math.sin(w * Math.PI * 0.5);
          tongueExt = ease;
          tongueTipCurl = -0.32 * ease;
          lickHeadPitch = -0.18 * ease; // dip down onto puree
        } else if (lickU < 0.84) {
          const r = (lickU - 0.46) / 0.38;
          const scoop = Math.sin(r * Math.PI);
          tongueExt = Math.max(0, 1 - r * 1.15);
          tongueTipCurl =
            THREE.MathUtils.lerp(-0.32, 0.9, Math.min(1, r * 1.35)) + 0.24 * scoop;
          lickHeadPitch = THREE.MathUtils.lerp(-0.18, 0.14, r); // gentle upward scoop nod
        } else {
          const s = (lickU - 0.84) / 0.16;
          tongueExt = 0;
          tongueTipCurl = 0.14 * (1 - s);
          lickHeadPitch = 0.14 * (1 - s);
        }
      }

      // Vertical body offset: +3.1 keeps walk-clip paws flush with y=0 floor at scale 58
      const baseFloorY = 3.1;
      const idlePoiseDropY = -1.8 * sit - 1.2 * inp.midSitTrans;
      const loafDropY = -3.8 * loaf;
      const eatDropY = -2.8 * eat;
      const idleShiftX = -1.2 * sit + 2.4 * eat;
      this.modelPivot.position.set(
        idleShiftX,
        baseFloorY + idlePoiseDropY + loafDropY + eatDropY,
        0
      );
      this.modelPivot.updateMatrix();

      // ---------------------------------------------------------------------
      // A. Alert Feline Idle Poise, Breathing, Braking Loaf & Treat Crouch
      // ---------------------------------------------------------------------
      if (sit > 0.005 || loaf > 0.005 || eat > 0.005 || Math.abs(inp.turnLean) > 0.005) {
        const breathPitch = inp.sitBreath * 0.024;
        // Subtle poised feline stance when idle, or forward shoulder dip when licking a floor treat
        this.rotateBoneModelEuler(
          'tripoSpine_0',
          0.08 * sit + breathPitch - 0.05 * loaf - 0.16 * eat,
          -inp.turnLean * 0.25,
          inp.turnLean * 0.18
        );
        this.rotateBoneModelEuler(
          'tripoSpine_2',
          0.04 * sit - 0.04 * loaf - 0.14 * eat,
          -inp.turnLean * 0.2,
          0
        );
        this.rotateBoneModelEuler(
          'tripoSpine_4',
          0.02 * sit + 0.05 * loaf - 0.1 * eat,
          -inp.turnLean * 0.15,
          0
        );

        const airUp = Math.max(0, jumpVn) * jumpAir;
        const airDown = Math.max(0, -jumpVn) * jumpAir;
        const hipFold =
          0.1 * sit +
          0.48 * loaf +
          0.12 * eat +
          0.52 * jumpCrouch -
          0.42 * airUp +
          0.18 * airDown;
        const kneeFold =
          -0.16 * sit -
          0.88 * loaf -
          0.22 * eat -
          0.82 * jumpCrouch +
          0.35 * airUp -
          0.22 * airDown;
        const ankleFold =
          0.08 * sit + 0.4 * loaf + 0.1 * eat + 0.34 * jumpCrouch - 0.2 * airUp;
        this.rotateBoneModelEuler('tripo1_Left_Limb_0', hipFold, 0, 0);
        this.rotateBoneModelEuler('tripo1_Left_Limb_1', kneeFold, 0, 0);
        this.rotateBoneModelEuler('tripo1_Left_Limb_2', ankleFold, 0, 0);

        this.rotateBoneModelEuler('tripo1_Right_Limb_0', hipFold, 0, 0);
        this.rotateBoneModelEuler('tripo1_Right_Limb_1', kneeFold, 0, 0);
        this.rotateBoneModelEuler('tripo1_Right_Limb_2', ankleFold, 0, 0);

        const leftAttacking =
          (isScratching && inp.scratchSide < 0) ||
          (isThrowing && inp.throwSide < 0);
        const rightAttacking =
          (isScratching && inp.scratchSide > 0) ||
          (isThrowing && inp.throwSide > 0);

        const frontJumpPitch =
          -0.36 * jumpCrouch + 0.56 * airUp + 0.42 * airDown;
        const frontKneeJump =
          0.58 * jumpCrouch - 0.18 * airUp - 0.14 * airDown;
        if (!leftAttacking) {
          this.rotateBoneModelEuler(
            'tripo0_Left_Limb_0',
            -0.14 * sit - 0.52 * loaf - 0.28 * eat + frontJumpPitch,
            0,
            -0.08 * eat
          );
          this.rotateBoneModelEuler(
            'tripo0_Left_Limb_1',
            0.9 * loaf + 0.48 * eat + frontKneeJump,
            0,
            0
          );
        }
        if (!rightAttacking) {
          this.rotateBoneModelEuler(
            'tripo0_Right_Limb_0',
            -0.14 * sit - 0.52 * loaf - 0.28 * eat + frontJumpPitch,
            0,
            0.08 * eat
          );
          this.rotateBoneModelEuler(
            'tripo0_Right_Limb_1',
            0.9 * loaf + 0.48 * eat + frontKneeJump,
            0,
            0
          );
        }
      }

      // ---------------------------------------------------------------------
      // B. Neck, Head Counter-Aim, Treat-Lick Dip & Expressive Ears
      // ---------------------------------------------------------------------
      const idleTilt =
        Math.sin(inp.time * 1.45 + inp.playerId * 2.1) * 0.075 * sit +
        Math.sin(inp.eatPhase * Math.PI) * 0.07 * eat;
      const idleLookYaw =
        Math.sin(inp.time * 0.95 + inp.playerId * 1.7) * 0.085 * sit;
      const neckCounterPitch =
        -0.08 * sit - 0.1 * loaf - 0.46 * eat + lickHeadPitch * 0.45 * eat;
      const headCounterPitch =
        -0.06 * sit +
        (isScratching ? -0.1 : isThrowing ? -0.08 : 0) -
        0.34 * eat +
        lickHeadPitch * 0.75 * eat;
      const headCounterYaw = inp.actionTwistY * 0.55 + idleLookYaw - inp.turnLean * 0.35;

      this.rotateBoneModelEuler('bone_22', neckCounterPitch, headCounterYaw * 0.45, 0);
      this.rotateBoneModelEuler(
        'tripoHead_0',
        headCounterPitch,
        headCounterYaw * 0.55,
        idleTilt
      );

      // Airplane ears during claw swipe / hurt, alert perk during spring throw, happy twitch while licking
      if (angry) {
        this.rotateBoneModelEuler('tripoHead_3', 0.25, 0.2, 0.42);
        this.rotateBoneModelEuler('bone_32', 0.25, -0.2, -0.42);
      } else if (isThrowing) {
        this.rotateBoneModelEuler('tripoHead_3', -0.14, 0, -0.1);
        this.rotateBoneModelEuler('bone_32', -0.14, 0, 0.1);
      } else if (eat > 0.25) {
        const earTw = Math.sin(inp.eatPhase * Math.PI * 2) * 0.12 * eat;
        this.rotateBoneModelEuler('tripoHead_3', -0.12 * eat, 0, -0.08 * eat + earTw);
        this.rotateBoneModelEuler('bone_32', -0.12 * eat, 0, 0.08 * eat - earTw);
      } else if (
        sit > 0.6 &&
        Math.sin(inp.time * 3.7 + inp.playerId * 4.2) > 0.92
      ) {
        const tw = Math.sin(inp.time * 28) * 0.22 * sit;
        this.rotateBoneModelEuler('tripoHead_3', 0, 0, tw);
      }

      // Position wet-pink licking tongue right under Milky's lowered muzzle while eating
      const showMilkyLick = eat > 0.25 && !angry && !isThrowing;
      this.lickTongueGroup.visible = showMilkyLick;
      if (showMilkyLick) {
        const ext = tongueExt * eat;
        this.lickTongueGroup.position.set(
          21.5 + ext * 3.2,
          9.4 + lickHeadPitch * 6.5 - ext * 1.4,
          0
        );
        this.lickTongueGroup.rotation.set(0, 0, -0.58 - ext * 0.34);
        this.lickTongueGroup.scale.set(0.32 + ext * 0.9, 0.95, 0.92 + ext * 0.15);
        this.lickTongueTipPivot.rotation.set(0, 0, tongueTipCurl);
      }

      // ---------------------------------------------------------------------
      // C. Articulated Front-Leg Melee Claw Swipe (0.36s) & Spring Pitch (0.34s)
      // ---------------------------------------------------------------------
      if (scratchU !== null) {
        const s = inp.scratchSide; // +1 = Right paw (+X in glTF), -1 = Left paw (-X in glTF)
        const prefix = s > 0 ? 'tripo0_Right_Limb' : 'tripo0_Left_Limb';

        let liftRx = 0;
        let sweepRy = 0;
        let flareRz = 0;
        let elbowRx = 0;
        let wristRx = 0;

        if (scratchU < 0.14) {
          // Wind-up: cock front leg high and outward
          const w = scratchU / 0.14;
          const e = 1 - (1 - w) * (1 - w);
          liftRx = 0.95 * e;
          sweepRy = -s * 0.45 * e; // swing outward (s=+1 right -> ry<0 swings toward +X right)
          flareRz = s * 0.52 * e;
          elbowRx = -0.48 * e;
          wristRx = 0.25 * e;
        } else if (scratchU < 0.68) {
          // Explosive forward reach & cross-body horizontal claw rake!
          const r = (scratchU - 0.14) / 0.54;
          const sweep = r < 0.5 ? 2 * r * r : 1 - Math.pow(-2 * r + 2, 2) / 2;
          const extPeak = Math.sin(r * Math.PI);
          liftRx = THREE.MathUtils.lerp(1.22, 0.92, sweep) + extPeak * 0.22;
          // Sweep from outward (-s * 0.55) across centerline (+s * 0.58)!
          sweepRy = THREE.MathUtils.lerp(-s * 0.55, s * 0.58, sweep);
          flareRz = THREE.MathUtils.lerp(s * 0.48, -s * 0.28, sweep);
          elbowRx = THREE.MathUtils.lerp(-0.22, 0.28, extPeak);
          wristRx = 0.35 * extPeak;
        } else {
          // Smooth follow-through & return to stance
          const rec = (scratchU - 0.68) / 0.32;
          const easeOut = 1 - rec * rec;
          liftRx = 0.92 * easeOut;
          sweepRy = s * 0.58 * easeOut;
          flareRz = -s * 0.28 * easeOut;
          elbowRx = -0.18 * easeOut;
          wristRx = 0.15 * easeOut;
        }

        this.rotateBoneModelEuler(`${prefix}_0`, liftRx, sweepRy, flareRz);
        this.rotateBoneModelEuler(`${prefix}_1`, elbowRx, 0, 0);
        this.rotateBoneModelEuler(`${prefix}_2`, wristRx, sweepRy * 0.35, 0);
      } else if (throwU !== null) {
        const s = inp.throwSide;
        const prefix = s > 0 ? 'tripo0_Right_Limb' : 'tripo0_Left_Limb';

        let liftRx = 0;
        let sweepRy = 0;
        let flareRz = 0;
        let elbowRx = 0;
        let wristRx = 0;

        if (throwU < 0.15) {
          const w = throwU / 0.15;
          const e = 1 - (1 - w) * (1 - w);
          liftRx = 0.88 * e;
          sweepRy = -s * 0.32 * e;
          flareRz = s * 0.38 * e;
          elbowRx = -0.58 * e;
          wristRx = -0.35 * e;
        } else if (throwU < 0.56) {
          const r = (throwU - 0.15) / 0.41;
          const pitchCurve = 1 - Math.pow(1 - r, 2.5);
          const extPeak = Math.sin(r * Math.PI);
          liftRx = THREE.MathUtils.lerp(0.88, 1.28, pitchCurve) + extPeak * 0.16;
          sweepRy = THREE.MathUtils.lerp(-s * 0.32, s * 0.18, pitchCurve);
          flareRz = THREE.MathUtils.lerp(s * 0.38, 0.0, pitchCurve);
          elbowRx = THREE.MathUtils.lerp(-0.58, 0.26, pitchCurve);
          wristRx = THREE.MathUtils.lerp(-0.35, 0.48, pitchCurve);
        } else {
          const rec = (throwU - 0.56) / 0.44;
          const easeOut = 1 - rec * rec;
          liftRx = 1.15 * easeOut;
          sweepRy = s * 0.18 * easeOut;
          elbowRx = 0.2 * easeOut;
          wristRx = 0.3 * easeOut;
        }

        this.rotateBoneModelEuler(`${prefix}_0`, liftRx, sweepRy, flareRz);
        this.rotateBoneModelEuler(`${prefix}_1`, elbowRx, 0, 0);
        this.rotateBoneModelEuler(`${prefix}_2`, wristRx, 0, 0);
      }

      // ---------------------------------------------------------------------
      // D. Expressive 7-Bone Ringed Tail Wag & Sitting Curl
      // ---------------------------------------------------------------------
      const wagFreq = eat > 0.2 ? 5.2 : 2.4 + inp.speedRatio * 4.0;
      const wagAmp =
        eat > 0.2 ? 0.22 : (0.11 + inp.speedRatio * 0.12) * (1 - sit * 0.45);
      const wag =
        Math.sin(inp.time * wagFreq + inp.playerId * 1.7) * wagAmp -
        inp.turnLean * 0.35;
      const sitCurlSide = inp.playerId === 0 ? 1 : -1;
      const idleFlick = Math.sin(inp.time * 1.95 + inp.playerId * 2.3) * 0.1 * sit;

      // Proud upright ringed tail with gentle idle sway (matching Milky's outdoor walk photos!)
      this.rotateBoneModelEuler(
        'tripoTail_0',
        0.12 * sit + 0.32 * loaf - 0.12 * inp.hurt,
        wag * 0.5 + sitCurlSide * 0.12 * sit,
        wag * 0.45
      );
      this.rotateBoneModelEuler(
        'tripoTail_2',
        0.06 * sit,
        wag * 0.7 + sitCurlSide * 0.15 * sit + idleFlick,
        wag * 0.55
      );
      this.rotateBoneModelEuler(
        'tripoTail_4',
        -0.05 * sit,
        wag * 0.9 + sitCurlSide * 0.18 * sit + idleFlick * 1.4,
        wag * 0.65
      );
    }

    // 3. PBR Hurt Flash & Wet Fur Sheen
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

  /**
   * Computes 4 world-space claw-tip coordinates fanned across Milky's striking front paw.
   * Call AFTER `root.updateMatrixWorld(true)`.
   */
  public populateClawTipsWorld(
    side: -1 | 1,
    outTips: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]
  ): boolean {
    const pawName = side > 0 ? 'tripo0_Right_Limb_4' : 'tripo0_Left_Limb_4';
    const shName = side > 0 ? 'tripo0_Right_Limb_0' : 'tripo0_Left_Limb_0';
    const paw = this.bones.get(pawName);
    const sh = this.bones.get(shName);
    if (!paw || !sh) return false;

    paw.getWorldPosition(this.vPawWorld);
    sh.getWorldPosition(this.vShoulderWorld);

    this.vReachDir.subVectors(this.vPawWorld, this.vShoulderWorld);
    if (this.vReachDir.lengthSq() < 1e-4) {
      this.vReachDir.set(1, 0, 0);
    } else {
      this.vReachDir.normalize();
    }

    // Project claw tips slightly ahead of paw tip so slash trails lead cleanly in front of Milky
    this.vPawWorld.addScaledVector(this.vReachDir, 6.5);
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
    const pawName = side > 0 ? 'tripo0_Right_Limb_4' : 'tripo0_Left_Limb_4';
    const shName = side > 0 ? 'tripo0_Right_Limb_0' : 'tripo0_Left_Limb_0';
    const paw = this.bones.get(pawName);
    const sh = this.bones.get(shName);
    if (!paw || !sh) return false;

    paw.getWorldPosition(outPaw);
    sh.getWorldPosition(this.vShoulderWorld);
    this.vReachDir.subVectors(outPaw, this.vShoulderWorld);
    if (this.vReachDir.lengthSq() > 1e-4) {
      this.vReachDir.normalize();
      outPaw.addScaledVector(this.vReachDir, 4.5);
    }
    outPaw.y = Math.max(12, outPaw.y);
    return true;
  }

  public dispose(): void {
    this.disposed = true;
    if (this.mixer && this.clonedScene) {
      this.mixer.stopAllAction();
      this.mixer.uncacheRoot(this.clonedScene);
    }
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
  }
}
