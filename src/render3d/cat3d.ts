import * as THREE from 'three';
import { getJumpableSurfaceAt } from '../arena';
import { GameEngine, JUMP_CROUCH_DURATION, JUMP_LAND_DURATION } from '../engine';
import { BREEDS, BreedLook } from '../render/cat';
import { CatBreed, DartProjectile, PlayerState, SlashEffect } from '../types';
import {
  applyBreedToFurUniforms,
  createPlushFurMaterial,
  FurPartKind,
  PlushFurMaterialHandle,
} from './furMaterial';
import { peeBeats, QuadrupedGlbRig } from './catGlbRig';
import {
  hissBeats,
  LASER_POINTER,
  laserBeats,
  pounceBeats,
  rampageBeats,
  ROOMBA_RIDE,
  roombaBeats,
  SCARE_PEE,
  SCRATCHER_RAMPAGE,
  yowlBeats,
} from '../skills';
import { CocoGlbRig } from './cocoGlb';
import { DidiGlbRig } from './didiGlb';
import { HanaGlbRig } from './hanaGlb';
import { HealPackProp } from './healPackProp';
import { MakiGlbRig } from './makiGlb';
import { MaodieGlbRig } from './maodieGlb';
import { MilkyGlbRig } from './milkyGlb';
import { MochaGlbRig } from './mochaGlb';
import { MomoGlbRig } from './momoGlb';
import { PicoGlbRig } from './picoGlb';
import { RoombaProp } from './roombaProp';
import { YoloGlbRig } from './yoloGlb';
import { getArenaSurfaceY } from './sceneBase3d';

const MAX_SHELLS = 24;
const CAT_SCALE = 1.31;
const SCRATCH_DURATION = 0.36;
const THROW_DURATION = 0.34;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

class Spring1D {
  public pos = 0;
  public vel = 0;

  public step(target: number, dt: number, omega: number, zeta: number): number {
    const clampedDt = Math.min(dt, 0.033);
    const force =
      -omega * omega * (this.pos - target) - 2 * zeta * omega * this.vel;
    this.vel += force * clampedDt;
    this.pos += this.vel * clampedDt;
    return this.pos;
  }

  public reset(val = 0): void {
    this.pos = val;
    this.vel = 0;
  }
}

class Spring2D {
  public x = new Spring1D();
  public y = new Spring1D();

  public step(
    tx: number,
    ty: number,
    dt: number,
    omega: number,
    zeta: number
  ): void {
    this.x.step(tx, dt, omega, zeta);
    this.y.step(ty, dt, omega, zeta);
  }
}

export interface SharedCatGeometries {
  body: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  ear: THREE.BufferGeometry;
  innerEar: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  armSegment: THREE.BufferGeometry;
  spreadPaw: THREE.BufferGeometry;
  hookedClaw: THREE.BufferGeometry;
  ruff: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  star: THREE.BufferGeometry;
  dispose: () => void;
}

export function createSharedCatGeometries(): SharedCatGeometries {
  // 1. Plump bean body: fuller rump, cozy arched back, soft round tummy
  const body = new THREE.SphereGeometry(1, 34, 24);
  {
    const pos = body.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nx = pos.getX(i);
      const ny = pos.getY(i);
      const nz = pos.getZ(i);
      const girth = 1.0 - 0.07 * nx + 0.04 * (1 - nx * nx);
      const x = nx * 14.6;
      const arch =
        -0.9 * nx * nx +
        (ny < 0 ? -0.6 * (1 - nx * nx) : 0.4 * (1 - nx * nx));
      const y = ny * 9.8 * girth + arch;
      const z = nz * 10.4 * girth;
      pos.setXYZ(i, x, y, z);
    }
    body.computeVertexNormals();
  }

  // 2. Big round chubby-cheeked plush head
  const head = new THREE.SphereGeometry(1, 34, 24);
  {
    const pos = head.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nx = pos.getX(i);
      const ny = pos.getY(i);
      const nz = pos.getZ(i);
      const cheek =
        1.0 + 0.15 * Math.max(0, -ny + 0.15) * (1.0 - ny * ny * 0.35);
      const frontFlat = nx > 0 ? 0.93 : 1.0;
      pos.setXYZ(i, nx * 10.6 * frontFlat, ny * 9.9, nz * 11.7 * cheek);
    }
    head.computeVertexNormals();
  }

  // 3. Soft rounded triangular cat ear (base at y=0, tip at y=9.2)
  const ear = new THREE.CylinderGeometry(0.24, 1.0, 1.0, 18, 8, false);
  {
    const pos = ear.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y01 = pos.getY(i) + 0.5;
      const z = pos.getZ(i);
      const dome = Math.sin(Math.min(1, y01) * Math.PI * 0.5);
      const taper = 1.0 - 0.12 * dome;
      const cup = (1.0 - z * z) * 0.5 * (1.0 - y01);
      pos.setXYZ(i, x * 3.1 * taper + cup, y01 * 9.2, z * 4.7 * taper);
    }
    ear.computeVertexNormals();
  }

  const innerEar = ear.clone();
  innerEar.scale(0.55, 0.72, 0.62);

  // 4. Stubby plush leg with rounded club paw (hip around y=+3.2, paw bottom at y=-4.8)
  const leg = new THREE.CapsuleGeometry(3.0, 3.6, 7, 14);
  {
    const pos = leg.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i) - 0.5;
      const z = pos.getZ(i);
      const pawFlare =
        y < -1.2 ? 1.0 + 0.16 * clamp01((-1.2 - y) / 3.0) : 1.0;
      const forwardToe =
        y < -1.8 && x > 0 ? 0.9 * clamp01((-1.8 - y) / 2.6) : 0;
      pos.setXYZ(i, x * pawFlare + forwardToe, y, z * pawFlare);
    }
    leg.computeVertexNormals();
  }

  // 4b. Articulated striking forelimb segment (extends along +X from 0 to +11.6,
  // long feline reach so the paw & claws sweep well clear of the big round head!)
  const armSegment = new THREE.CapsuleGeometry(2.95, 8.6, 6, 12);
  armSegment.rotateZ(-Math.PI / 2);
  armSegment.translate(5.6, 0, 0);

  // 4c. Splayed furry striking paw (wide fanned toes, y around -3.2 for breed mitten coloring)
  const spreadPaw = new THREE.SphereGeometry(1, 24, 16);
  {
    const pos = spreadPaw.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nx = pos.getX(i);
      const ny = pos.getY(i);
      const nz = pos.getZ(i);
      const fanW = 1.0 + 0.42 * Math.max(0, nx);
      const toeScallop =
        nx > 0.12 ? 0.72 * Math.cos(nz * Math.PI * 3.6) * Math.max(0, nx) : 0;
      pos.setXYZ(
        i,
        nx * 5.2 + 2.6 + toeScallop,
        ny * 2.5 - 3.2,
        nz * 5.2 * fanW
      );
    }
    spreadPaw.computeVertexNormals();
  }

  // 4d. Prominent curved, hooked feline claw (extends +X to 6.2 and hooks downward)
  const hookedClaw = new THREE.ConeGeometry(0.96, 6.2, 10, 9);
  hookedClaw.translate(0, 3.1, 0);
  hookedClaw.rotateZ(-Math.PI / 2);
  {
    const pos = hookedClaw.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const t = clamp01(x / 6.2);
      const hookDrop = -2.35 * t * t;
      pos.setXYZ(i, x * 0.96, y * 0.88 + hookDrop, z * 0.65);
    }
    hookedClaw.computeVertexNormals();
  }

  // 5. Fluffy scalloped neck ruff (for Maine Coon & Ragdoll)
  const ruff = new THREE.SphereGeometry(1, 28, 16);
  {
    const pos = ruff.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const nx = pos.getX(i);
      const ny = pos.getY(i);
      const nz = pos.getZ(i);
      const ang = Math.atan2(nz, nx);
      const puff = 1.0 + 0.08 * Math.sin(ang * 7.0);
      const chest = nx > 0 ? 1.15 : 0.88;
      pos.setXYZ(i, nx * 7.6 * puff * chest, ny * 5.6 * puff, nz * 9.4 * puff);
    }
    ruff.computeVertexNormals();
  }

  // 6. Unit tube [y: 0..1] for GPU cubic-Bezier tail deformation
  const tail = new THREE.CylinderGeometry(1, 1, 1, 16, 24, true);
  tail.translate(0, 0.5, 0);

  // 7. Cute 5-point 3D star for KO dizzy halo
  const starShape = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 === 0 ? 3.8 : 1.75;
    const sx = Math.cos(a) * rr;
    const sy = Math.sin(a) * rr;
    if (k === 0) starShape.moveTo(sx, sy);
    else starShape.lineTo(sx, sy);
  }
  starShape.closePath();
  const star = new THREE.ExtrudeGeometry(starShape, {
    depth: 1.4,
    bevelEnabled: true,
    bevelThickness: 0.45,
    bevelSize: 0.35,
    bevelSegments: 2,
  });
  star.center();

  return {
    body,
    head,
    ear,
    innerEar,
    leg,
    armSegment,
    spreadPaw,
    hookedClaw,
    ruff,
    tail,
    star,
    dispose: () => {
      body.dispose();
      head.dispose();
      ear.dispose();
      innerEar.dispose();
      leg.dispose();
      armSegment.dispose();
      spreadPaw.dispose();
      hookedClaw.dispose();
      ruff.dispose();
      tail.dispose();
      star.dispose();
    },
  };
}

interface FurMeshPart {
  mesh: THREE.InstancedMesh;
  handle: PlushFurMaterialHandle;
  part: FurPartKind;
  shellFactor: number;
}

interface LegRig {
  pivot: THREE.Group;
  furPart: FurMeshPart;
  beansGroup: THREE.Group;
  baseX: number;
  baseZ: number;
  phase: number;
  front: boolean;
}

interface StrikeArmRig {
  shoulderPivot: THREE.Group;
  elbowPivot: THREE.Group;
  wristPivot: THREE.Group;
  clawGroup: THREE.Group;
  clawTipNodes: THREE.Object3D[];
  pawReleaseNode: THREE.Object3D;
}

interface EarRig {
  pivot: THREE.Group;
  furPart: FurMeshPart;
  tuftGroup: THREE.Group;
  side: -1 | 1;
  spring: Spring1D;
}

interface EyeRig {
  root: THREE.Group;
  openGroup: THREE.Group;
  irisMat: THREE.MeshPhysicalMaterial;
  pupilMesh: THREE.Mesh;
  angryBrow: THREE.Mesh;
  blinkMesh: THREE.Mesh;
  hurtGroup: THREE.Group;
  koGroup: THREE.Group;
  side: -1 | 1;
}

export interface ActiveCatScratchInfo {
  active: boolean;
  /** Which paw is raking: -1 = Left paw (sweeps left->right), +1 = Right paw (sweeps right->left) */
  side: -1 | 1;
  /** 0..1 overall scratch animation progress */
  progress: number;
  /** True during the high-velocity claw-raking phase when claws carve trails in the air */
  emittingClaws: boolean;
  /** World-space 3D coordinates of the 4 physical claw tips */
  clawTipsWorld: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
}

export interface ActiveCatThrowInfo {
  active: boolean;
  /** Which paw is pitching the toy spring: -1 = Left paw, +1 = Right paw */
  side: -1 | 1;
  /** 0..1 overall throw animation progress */
  progress: number;
  /** World-space 3D coordinate of the throwing paw's palm release point */
  pawWorld: THREE.Vector3;
}

/**
 * Complete procedural 3D plush cat fighter with shell fur, breed features,
 * team collar & bell, articulated claw-scratching forelimb, soft contact shadow,
 * gameplay ground ring, and spring-damper procedural animation.
 */
export class PlushCat3D {
  public readonly root = new THREE.Group();

  private readonly groundGroup = new THREE.Group();
  private readonly contactShadow: THREE.Mesh;
  private readonly teamRingFill: THREE.Mesh;
  private readonly teamRingStroke: THREE.Mesh;
  private readonly facingChevron: THREE.Mesh;
  private readonly speedArcMesh: THREE.Mesh;
  private readonly meleeArcLine: THREE.Line;

  private readonly poseRoot = new THREE.Group();
  private readonly plushGroup = new THREE.Group();
  private readonly glbRigs: Partial<Record<CatBreed, QuadrupedGlbRig>> = {};
  private readonly bodyGroup = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly collarGroup = new THREE.Group();
  private readonly bellPivot = new THREE.Group();
  private readonly koHaloGroup = new THREE.Group();
  private readonly buffAuraGroup = new THREE.Group();
  private readonly buffTimerArcMesh: THREE.Mesh;
  private readonly buffTimerArcMat: THREE.MeshBasicMaterial;
  private lastBuffArcFrac = -1;
  private readonly zoomiesGroup = new THREE.Group();
  private readonly zoomiesGroundRing: THREE.Group;
  private readonly zoomiesRingA: THREE.Mesh;
  private readonly zoomiesRingB: THREE.Mesh;
  private readonly zoomiesShards: THREE.Group;
  private readonly zoomiesHeadFlame: THREE.Group;
  private readonly zoomiesFlameTongues: THREE.Mesh[] = [];
  private readonly zoomiesFlameEmbers: THREE.Group;
  private readonly zoomiesMats: THREE.MeshBasicMaterial[] = [];
  private readonly shieldGroup = new THREE.Group();
  private readonly shieldBubble: THREE.Mesh;
  private readonly shieldBubbleMat: THREE.MeshPhysicalMaterial;
  private readonly shieldRingA: THREE.Mesh;
  private readonly shieldRingB: THREE.Mesh;
  private readonly shieldHeadHalo: THREE.Group;
  private readonly shieldGems: THREE.Group;
  private readonly shieldBasicMats: THREE.MeshBasicMaterial[] = [];

  // Dedicated 3D Healing Pack backpack (classic white + red cross worn on the cat's back)
  // & self-licking healing aura (coexists cleanly with Zoomies / Shield!)
  private readonly healPack = new HealPackProp();
  private readonly roombaProp = new RoombaProp();
  private readonly backAnchorPosScratch = new THREE.Vector3();
  private readonly backAnchorQuatScratch = new THREE.Quaternion();
  private readonly packWorldPosScratch = new THREE.Vector3();
  private readonly packLocalAuraScratch = new THREE.Vector3();
  private readonly plushBackAnchor = new THREE.Object3D();
  private readonly koSleepSprites: { sprite: THREE.Sprite; mat: THREE.SpriteMaterial }[] = [];

  private readonly healAuraGroup = new THREE.Group();
  private readonly healGroundRing: THREE.Mesh;
  private readonly healGroundRingMat: THREE.MeshBasicMaterial;
  private readonly healCrosses: { group: THREE.Group; mat: THREE.MeshBasicMaterial }[] = [];

  private readonly furParts: FurMeshPart[] = [];
  private readonly ruffFur: FurMeshPart;
  private readonly tailFur: FurMeshPart;
  private readonly ears: [EarRig, EarRig];
  private readonly legs: LegRig[] = [];
  private readonly strikeArm: StrikeArmRig;
  private readonly eyes: [EyeRig, EyeRig];

  private readonly noseMat: THREE.MeshStandardMaterial;
  private readonly muzzleMat: THREE.MeshStandardMaterial;
  private readonly tuftMat: THREE.MeshStandardMaterial;
  private readonly collarMat: THREE.MeshStandardMaterial;
  private readonly calmMouthGroup = new THREE.Group();
  private readonly hissMouthGroup = new THREE.Group();
  private readonly chirpMouthMesh: THREE.Mesh;
  private readonly blepMesh: THREE.Mesh;
  private readonly lickMouthGroup = new THREE.Group();
  private readonly lickTongueBase = new THREE.Group();
  private readonly lickTongueTipPivot = new THREE.Group();

  private currentBreed: CatBreed;
  private currentShells = 16;
  private currentAlphaToCov = true;

  // Procedural animation, sit<->move transition, eat/lick, claw-scratch & spring-throw state
  private walkPhase = 0;
  private blinkTimer = 1.8 + Math.random() * 2.5;
  private wetTimer = 0;
  private loafSmooth = 0;
  private eatSmooth = 0;
  private healSmooth = 0;
  private vomitSmooth = 0;
  private scaredSmooth = 0;
  private confusedSmooth = 0;
  private huntSmooth = 0;
  private activeGlbRig: QuadrupedGlbRig | null = null;
  private idleSettleTimer = 0.2;
  private currentSitAmount = 1;
  private readonly sitSpring = new Spring1D();
  private koProgress = 0;
  private prevHurtTimer = 0;
  private prevJumpPhase: PlayerState['jumpPhase'] = 'grounded';
  private jumpAirSmooth = 0;
  private hitStopFrames = 0;
  private hitWobbleTimer = 0;
  private lastMeleeRange = -1;
  private lastMeleeAngle = -1;
  private lastSpeedArcRatio = -1;

  private seenSlashes = new WeakSet<SlashEffect>();
  private scratchActive = false;
  private scratchTimer = 0;
  private scratchSide: -1 | 1 = 1;
  private readonly scratchInfo: ActiveCatScratchInfo = {
    active: false,
    side: 1,
    progress: 0,
    emittingClaws: false,
    clawTipsWorld: [
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
    ],
  };

  private seenDarts = new WeakSet<DartProjectile>();
  private throwActive = false;
  private throwTimer = 0;
  private throwSide: -1 | 1 = 1;
  private readonly throwInfo: ActiveCatThrowInfo = {
    active: false,
    side: 1,
    progress: 0,
    pawWorld: new THREE.Vector3(),
  };

  private readonly headBobSpring = new Spring1D();
  private readonly headRollSpring = new Spring1D();
  private readonly headPitchSpring = new Spring1D();
  private readonly bellSpring = new Spring1D();
  private readonly tailSwaySpring = new Spring2D();

  private readonly worldQuatScratch = new THREE.Quaternion();
  private readonly droopVecScratch = new THREE.Vector3();
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(
    sharedGeo: SharedCatGeometries,
    furTexture: THREE.Texture,
    shadowTexture: THREE.Texture,
    initialPlayer: PlayerState
  ) {
    this.currentBreed = initialPlayer.breed;
    const look = BREEDS[this.currentBreed];

    // -------------------------------------------------------------------------
    // 1. Ground contact shadow + gameplay aiming/team ring
    // -------------------------------------------------------------------------
    const shadowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: shadowTexture,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    this.contactShadow = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(62, 56)),
      shadowMat
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.set(2.5, 0.1, 3.5);
    this.groundGroup.add(this.contactShadow);

    const ringR = initialPlayer.radius + 6;
    this.teamRingFill = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(ringR, 40)),
      this.track(
        new THREE.MeshBasicMaterial({
          color: initialPlayer.color,
          transparent: true,
          opacity: 0.14,
          depthWrite: false,
        })
      )
    );
    this.teamRingFill.rotation.x = -Math.PI / 2;
    this.teamRingFill.position.y = 0.14;
    this.groundGroup.add(this.teamRingFill);

    this.teamRingStroke = new THREE.Mesh(
      this.track(new THREE.RingGeometry(ringR - 1.5, ringR + 1.3, 44)),
      this.track(
        new THREE.MeshBasicMaterial({
          color: initialPlayer.color,
          transparent: true,
          opacity: 0.82,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      )
    );
    this.teamRingStroke.rotation.x = -Math.PI / 2;
    this.teamRingStroke.position.y = 0.18;
    this.groundGroup.add(this.teamRingStroke);

    this.speedArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(ringR - 2.2, ringR + 2.2, 32, 1, -0.1, 0.2),
      this.track(
        new THREE.MeshBasicMaterial({
          color: initialPlayer.accentColor,
          transparent: true,
          opacity: 0.94,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      )
    );
    this.speedArcMesh.rotation.x = -Math.PI / 2;
    this.speedArcMesh.position.y = 0.22;
    this.speedArcMesh.visible = false;
    this.groundGroup.add(this.speedArcMesh);

    const chevShape = new THREE.Shape();
    chevShape.moveTo(ringR + 16, 0);
    chevShape.lineTo(ringR + 4, -9);
    chevShape.lineTo(ringR + 8, 0);
    chevShape.lineTo(ringR + 4, 9);
    chevShape.closePath();
    const chevGeo = this.track(new THREE.ShapeGeometry(chevShape));
    chevGeo.rotateX(Math.PI / 2);
    this.facingChevron = new THREE.Mesh(
      chevGeo,
      this.track(
        new THREE.MeshBasicMaterial({
          color: initialPlayer.accentColor,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      )
    );
    this.facingChevron.position.y = 0.25;
    this.groundGroup.add(this.facingChevron);

    this.meleeArcLine = new THREE.Line(
      new THREE.BufferGeometry(),
      this.track(
        new THREE.LineBasicMaterial({
          color: initialPlayer.color,
          transparent: true,
          opacity: 0.34,
        })
      )
    );
    this.meleeArcLine.position.y = 0.24;
    this.groundGroup.add(this.meleeArcLine);

    this.root.add(this.groundGroup);

    // -------------------------------------------------------------------------
    // 1b. Unique 3D Buff Status Visuals (No text — Fire Crown vs Shield Halo/Dome)
    // -------------------------------------------------------------------------
    this.root.add(this.buffAuraGroup);

    // Sweeping 3D ground duration ring that visibly drains over the 20s buff
    this.buffTimerArcMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ff9f1c',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.buffTimerArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(33.5, 37.0, 48, 1, 0, Math.PI * 2),
      this.buffTimerArcMat
    );
    this.buffTimerArcMesh.rotation.x = -Math.PI / 2;
    this.buffTimerArcMesh.position.y = 0.62;
    this.buffAuraGroup.add(this.buffTimerArcMesh);

    // (A) ZOOMIES FURY — Blazing 3D Fire atop the cat's head + spinning fiery ring & sparks
    this.zoomiesGroundRing = new THREE.Group();
    const zGroundMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ff9f1c',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.zoomiesMats.push(zGroundMat);
    const zBaseRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(28, 32.5, 40)),
      zGroundMat
    );
    zBaseRing.rotation.x = -Math.PI / 2;
    zBaseRing.position.y = 0.5;
    this.zoomiesGroundRing.add(zBaseRing);

    const zSpikeMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ffe066',
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.zoomiesMats.push(zSpikeMat);
    const spikeShape = new THREE.Shape();
    spikeShape.moveTo(41, 0);
    spikeShape.lineTo(31, -4.5);
    spikeShape.lineTo(33.5, 0);
    spikeShape.lineTo(31, 4.5);
    spikeShape.closePath();
    const spikeGeo = this.track(new THREE.ShapeGeometry(spikeShape));
    spikeGeo.rotateX(Math.PI / 2);
    for (let k = 0; k < 6; k++) {
      const sp = new THREE.Mesh(spikeGeo, zSpikeMat);
      sp.position.y = 0.55;
      sp.rotation.y = (k / 6) * Math.PI * 2;
      this.zoomiesGroundRing.add(sp);
    }
    this.zoomiesGroup.add(this.zoomiesGroundRing);

    const zArcMatA = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ff6b35',
        transparent: true,
        opacity: 0.68,
        depthWrite: false,
      })
    );
    const zArcMatB = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ffd166',
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    this.zoomiesMats.push(zArcMatA, zArcMatB);

    this.zoomiesRingA = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(28, 1.35, 8, 36)),
      zArcMatA
    );
    this.zoomiesRingA.position.y = 20;
    this.zoomiesRingA.rotation.x = Math.PI / 2 + 0.36;

    this.zoomiesRingB = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(25, 1.05, 8, 36)),
      zArcMatB
    );
    this.zoomiesRingB.position.y = 23;
    this.zoomiesRingB.rotation.x = Math.PI / 2 - 0.38;
    this.zoomiesGroup.add(this.zoomiesRingA, this.zoomiesRingB);

    this.zoomiesShards = new THREE.Group();
    const shardGeo = this.track(new THREE.OctahedronGeometry(2.8, 0));
    for (let k = 0; k < 6; k++) {
      const ang = (k / 6) * Math.PI * 2;
      const sh = new THREE.Mesh(shardGeo, k % 2 === 0 ? zArcMatB : zArcMatA);
      sh.scale.set(0.75, 1.9, 0.75);
      sh.position.set(
        Math.cos(ang) * 30,
        14 + (k % 3) * 8.5,
        Math.sin(ang) * 30
      );
      sh.rotation.z = 0.45;
      this.zoomiesShards.add(sh);
    }
    this.zoomiesGroup.add(this.zoomiesShards);

    // Sculpted blazing 3D flame crown hovering directly atop the cat's head!
    this.zoomiesHeadFlame = new THREE.Group();
    const flameOuterMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ff3d1f',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    const flameMidMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ff9500',
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      })
    );
    const flameCoreMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#fff275',
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
      })
    );
    this.zoomiesMats.push(flameOuterMat, flameMidMat, flameCoreMat);

    // Tapered teardrop flame cone geometry (base at y = 0, tip upward)
    const buildFlameGeo = (r: number, h: number): THREE.BufferGeometry => {
      const g = new THREE.ConeGeometry(r, h, 10, 6);
      g.translate(0, h * 0.5, 0);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const t = clamp01(y / h);
        const bulge = Math.sin(Math.pow(t, 0.55) * Math.PI);
        const scale = 0.42 + 0.78 * bulge;
        pos.setXYZ(i, x * scale, y, z * scale);
      }
      g.computeVertexNormals();
      return this.track(g);
    };

    const outerFlameGeo = buildFlameGeo(6.8, 18.5);
    const sideFlameGeo = buildFlameGeo(4.6, 13.5);
    const midFlameGeo = buildFlameGeo(5.0, 14.5);
    const coreFlameGeo = buildFlameGeo(3.0, 9.8);

    const centerOuter = new THREE.Mesh(outerFlameGeo, flameOuterMat);
    const sideL = new THREE.Mesh(sideFlameGeo, flameOuterMat);
    sideL.position.set(-4.2, 0.5, 2.2);
    sideL.rotation.z = 0.28;
    const sideR = new THREE.Mesh(sideFlameGeo, flameOuterMat);
    sideR.position.set(4.2, 0.5, -2.0);
    sideR.rotation.z = -0.26;
    const sideBack = new THREE.Mesh(sideFlameGeo, flameOuterMat);
    sideBack.position.set(0, 0.5, -4.0);
    sideBack.rotation.x = -0.24;

    const midFlame = new THREE.Mesh(midFlameGeo, flameMidMat);
    midFlame.position.set(0, 1.0, 0);
    const coreFlame = new THREE.Mesh(coreFlameGeo, flameCoreMat);
    coreFlame.position.set(0, 1.5, 0);

    this.zoomiesFlameTongues.push(
      centerOuter,
      sideL,
      sideR,
      sideBack,
      midFlame,
      coreFlame
    );
    this.zoomiesHeadFlame.add(
      centerOuter,
      sideL,
      sideR,
      sideBack,
      midFlame,
      coreFlame
    );

    // Rising embers floating off the top of the flame crown
    this.zoomiesFlameEmbers = new THREE.Group();
    const emberGeo = this.track(new THREE.OctahedronGeometry(1.6, 0));
    for (let k = 0; k < 4; k++) {
      const em = new THREE.Mesh(emberGeo, k % 2 === 0 ? flameCoreMat : flameMidMat);
      this.zoomiesFlameEmbers.add(em);
    }
    this.zoomiesHeadFlame.add(this.zoomiesFlameEmbers);
    this.zoomiesGroup.add(this.zoomiesHeadFlame);

    this.zoomiesGroup.visible = false;
    this.buffAuraGroup.add(this.zoomiesGroup);

    // (B) NINE LIVES SHIELD — Radiant translucent cyan protective bubble + orbiting star gems
    this.shieldBubbleMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#7ce8ff',
        emissive: '#0ea5e9',
        emissiveIntensity: 0.45,
        roughness: 0.08,
        metalness: 0.05,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.shieldBubble = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(32.5, 28, 20)),
      this.shieldBubbleMat
    );
    this.shieldBubble.position.y = 23;
    this.shieldBubble.scale.set(1.06, 0.94, 1.06);
    this.shieldBubble.renderOrder = 6;
    this.shieldGroup.add(this.shieldBubble);

    const sRingMatA = this.track(
      new THREE.MeshBasicMaterial({
        color: '#64dfdf',
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    const sRingMatB = this.track(
      new THREE.MeshBasicMaterial({
        color: '#e0f7ff',
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      })
    );
    const sGroundMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#64dfdf',
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.shieldBasicMats.push(sRingMatA, sRingMatB, sGroundMat);

    const sGroundHalo = new THREE.Mesh(
      this.track(new THREE.RingGeometry(28.5, 33.5, 42)),
      sGroundMat
    );
    sGroundHalo.rotation.x = -Math.PI / 2;
    sGroundHalo.position.y = 0.5;
    this.shieldGroup.add(sGroundHalo);

    this.shieldRingA = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(33.5, 1.15, 8, 40)),
      sRingMatA
    );
    this.shieldRingA.position.y = 23;
    this.shieldRingA.rotation.x = Math.PI / 2 + 0.18;

    this.shieldRingB = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(31.5, 0.85, 8, 36)),
      sRingMatB
    );
    this.shieldRingB.position.y = 23;
    this.shieldRingB.rotation.x = Math.PI / 2 - 0.34;
    this.shieldGroup.add(this.shieldRingA, this.shieldRingB);

    this.shieldGems = new THREE.Group();
    const gemMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#fff3b0',
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    this.shieldBasicMats.push(gemMat);
    const gemGeo = this.track(new THREE.OctahedronGeometry(3.2, 0));
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2;
      const gem = new THREE.Mesh(gemGeo, gemMat);
      gem.position.set(Math.cos(ang) * 34.5, 23 + (k % 2 === 0 ? 5 : -5), Math.sin(ang) * 34.5);
      this.shieldGems.add(gem);
    }
    this.shieldGroup.add(this.shieldGems);

    // Serene radiant celestial halo hovering above the cat's head (contrasts with Zoomies fire crown)
    this.shieldHeadHalo = new THREE.Group();
    const haloMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#b8f4ff',
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    this.shieldBasicMats.push(haloMat);
    const haloTorus = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(10.5, 1.35, 10, 32)),
      haloMat
    );
    haloTorus.rotation.x = Math.PI / 2;
    const haloInner = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(7.8, 0.65, 8, 28)),
      gemMat
    );
    haloInner.rotation.x = Math.PI / 2;
    this.shieldHeadHalo.add(haloTorus, haloInner);
    this.shieldGroup.add(this.shieldHeadHalo);

    this.shieldGroup.visible = false;
    this.buffAuraGroup.add(this.shieldGroup);

    // 1c. Soothing Emerald Self-Licking Healing Aura (ground ring + rising "+" crosses)
    this.healGroundRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#34d399',
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.healGroundRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(24, 30, 44)),
      this.healGroundRingMat
    );
    this.healGroundRing.rotation.x = -Math.PI / 2;
    this.healGroundRing.position.y = 0.56;
    this.healAuraGroup.add(this.healGroundRing);

    const crossBarV = this.track(new THREE.BoxGeometry(1.5, 4.8, 1.5));
    const crossBarH = this.track(new THREE.BoxGeometry(4.8, 1.5, 1.5));
    for (let i = 0; i < 6; i++) {
      const mat = this.track(
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#34d399' : '#a7f3d0',
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        })
      );
      const grp = new THREE.Group();
      const vBar = new THREE.Mesh(crossBarV, mat);
      const hBar = new THREE.Mesh(crossBarH, mat);
      grp.add(vBar, hBar);
      this.healAuraGroup.add(grp);
      this.healCrosses.push({ group: grp, mat });
    }
    this.healAuraGroup.visible = false;
    this.root.add(this.healAuraGroup);

    // -------------------------------------------------------------------------
    // 2. Furry Plush Body Parts (InstancedMesh Shell Rendering)
    // -------------------------------------------------------------------------
    this.root.add(this.poseRoot);
    this.poseRoot.add(this.plushGroup);
    this.poseRoot.add(this.healPack.group);
    this.poseRoot.add(this.roombaProp.root);
    this.getOrCreateGlbRig(this.currentBreed);
    this.plushGroup.add(this.bodyGroup);

    this.plushBackAnchor.position.set(-1.2, 10.0, 0);
    this.bodyGroup.add(this.plushBackAnchor);

    const bodyFur = this.makeFurPart(sharedGeo.body, furTexture, 'body', look, 1.0);
    this.bodyGroup.add(bodyFur.mesh);

    this.ruffFur = this.makeFurPart(sharedGeo.ruff, furTexture, 'ruff', look, 1.0);
    this.ruffFur.mesh.position.set(7.8, 4.4, 0);
    this.ruffFur.mesh.scale.set(1.16, 1.14, 1.18);
    this.ruffFur.mesh.visible = look.ruff;
    this.bodyGroup.add(this.ruffFur.mesh);

    this.tailFur = this.makeFurPart(sharedGeo.tail, furTexture, 'tail', look, 1.0);
    this.tailFur.mesh.frustumCulled = false;
    this.plushGroup.add(this.tailFur.mesh);

    // 4 stubby walking legs with pink toe beans
    const beanMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ff8ea6', roughness: 0.5 })
    );
    const clawIvoryMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#fffcf5',
        emissive: '#4d4234',
        emissiveIntensity: 0.22,
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.05,
      })
    );
    const padMainGeo = this.track(new THREE.SphereGeometry(1.3, 10, 8));
    const padToeGeo = this.track(new THREE.SphereGeometry(0.68, 8, 6));

    const legSpecs: { x: number; z: number; phase: number; front: boolean }[] = [
      { x: 6.2, z: -5.2, phase: 0, front: true },
      { x: 6.2, z: 5.2, phase: Math.PI, front: true },
      { x: -7.6, z: -5.4, phase: Math.PI, front: false },
      { x: -7.6, z: 5.4, phase: 0, front: false },
    ];

    for (const sp of legSpecs) {
      const pivot = new THREE.Group();
      pivot.position.set(sp.x, 9.5, sp.z);
      const furPart = this.makeFurPart(sharedGeo.leg, furTexture, 'leg', look, 0.65);
      furPart.mesh.position.set(0, -3.2, 0);
      pivot.add(furPart.mesh);

      const beansGroup = new THREE.Group();
      beansGroup.position.set(0.3, -7.8, 0);
      const mainPad = new THREE.Mesh(padMainGeo, beanMat);
      mainPad.scale.set(0.95, 0.42, 1.15);
      beansGroup.add(mainPad);
      for (const [bx, bz] of [
        [1.35, -1.1],
        [1.75, 0],
        [1.35, 1.1],
      ]) {
        const toe = new THREE.Mesh(padToeGeo, beanMat);
        toe.scale.set(1, 0.45, 0.9);
        toe.position.set(bx, 0.05, bz);
        beansGroup.add(toe);
      }
      pivot.add(beansGroup);

      this.plushGroup.add(pivot);
      this.legs.push({
        pivot,
        furPart,
        beansGroup,
        baseX: sp.x,
        baseZ: sp.z,
        phase: sp.phase,
        front: sp.front,
      });
    }

    // -------------------------------------------------------------------------
    // 2b. Articulated 3-Joint Striking Forelimb + Splayed Paw + 4 Hooked Claws!
    // -------------------------------------------------------------------------
    const shoulderPivot = new THREE.Group();
    const upperArm = this.makeFurPart(
      sharedGeo.armSegment,
      furTexture,
      'leg',
      look,
      0.7
    );
    shoulderPivot.add(upperArm.mesh);

    const elbowPivot = new THREE.Group();
    elbowPivot.position.set(10.6, 0, 0);
    shoulderPivot.add(elbowPivot);

    const forearm = this.makeFurPart(
      sharedGeo.armSegment,
      furTexture,
      'leg',
      look,
      0.7
    );
    forearm.mesh.scale.set(1.08, 0.95, 0.98);
    elbowPivot.add(forearm.mesh);

    const wristPivot = new THREE.Group();
    wristPivot.position.set(10.8, 0, 0);
    elbowPivot.add(wristPivot);

    // Wide splayed furry cat paw (offset +3.2 in Y to recenter its mitten-colored vertices)
    const pawFur = this.makeFurPart(
      sharedGeo.spreadPaw,
      furTexture,
      'leg',
      look,
      0.75
    );
    pawFur.mesh.position.set(0, 3.2, 0);
    wristPivot.add(pawFur.mesh);

    // Plump pink palm pad + 4 spread toe beans on underside (-Y) of the striking paw
    const strikePadMain = new THREE.Mesh(padMainGeo, beanMat);
    strikePadMain.scale.set(1.7, 0.62, 2.05);
    strikePadMain.position.set(2.6, -2.05, 0);
    wristPivot.add(strikePadMain);

    const clawSheathMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#4a3238', roughness: 0.55 })
    );
    const sheathGeo = this.track(new THREE.SphereGeometry(0.95, 8, 6));

    const clawGroup = new THREE.Group();
    const clawTipNodes: THREE.Object3D[] = [];
    const toeZOffsets = [-4.6, -1.55, 1.55, 4.6];
    const toeXOffsets = [6.0, 7.3, 7.3, 6.0];
    const toeSplayAngles = [0.26, 0.08, -0.08, -0.26];

    for (let i = 0; i < 4; i++) {
      const tz = toeZOffsets[i];
      const tx = toeXOffsets[i];

      const toeBean = new THREE.Mesh(padToeGeo, beanMat);
      toeBean.scale.set(1.55, 0.68, 1.3);
      toeBean.position.set(tx - 0.9, -1.7, tz * 0.88);
      wristPivot.add(toeBean);

      // Dark claw sheath base + gleaming hooked ivory claw so claws pop even on white paws & cream rug!
      const clawHolder = new THREE.Group();
      clawHolder.position.set(tx, -0.1, tz);
      clawHolder.rotation.y = toeSplayAngles[i];

      const sheath = new THREE.Mesh(sheathGeo, clawSheathMat);
      sheath.scale.set(1.1, 0.85, 0.8);
      clawHolder.add(sheath);

      const clawMesh = new THREE.Mesh(sharedGeo.hookedClaw, clawIvoryMat);
      clawMesh.castShadow = true;
      clawHolder.add(clawMesh);

      const tipNode = new THREE.Object3D();
      tipNode.position.set(5.8, -2.2, 0);
      clawHolder.add(tipNode);
      clawTipNodes.push(tipNode);

      clawGroup.add(clawHolder);
    }
    wristPivot.add(clawGroup);

    const pawReleaseNode = new THREE.Object3D();
    pawReleaseNode.position.set(5.2, 0.2, 0);
    wristPivot.add(pawReleaseNode);

    shoulderPivot.visible = false;
    this.plushGroup.add(shoulderPivot);
    this.strikeArm = {
      shoulderPivot,
      elbowPivot,
      wristPivot,
      clawGroup,
      clawTipNodes,
      pawReleaseNode,
    };

    // -------------------------------------------------------------------------
    // 3. Head, Floppy Ears, Breed Ear Tufts, Expressive Face, Collar & Bell
    // -------------------------------------------------------------------------
    this.headPivot.position.set(11.4, 24.2, 0);
    this.plushGroup.add(this.headPivot);

    const headFur = this.makeFurPart(sharedGeo.head, furTexture, 'head', look, 1.0);
    this.headPivot.add(headFur.mesh);

    const innerEarMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffb0c2',
        roughness: 0.78,
      })
    );
    this.tuftMat = this.track(
      new THREE.MeshStandardMaterial({
        color: look.stripe ?? look.furDark,
        roughness: 0.85,
      })
    );
    const wispMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#fff9f2',
        roughness: 0.85,
      })
    );
    const tuftConeGeo = this.track(new THREE.ConeGeometry(1.75, 6.8, 8));

    const buildEar = (side: -1 | 1): EarRig => {
      const pivot = new THREE.Group();
      pivot.position.set(-1.1, 7.6, side * 6.5);
      pivot.rotation.x = side * 0.28;
      pivot.rotation.z = -0.08;

      const furPart = this.makeFurPart(sharedGeo.ear, furTexture, 'ear', look, 0.65);
      pivot.add(furPart.mesh);

      const inner = new THREE.Mesh(sharedGeo.innerEar, innerEarMat);
      inner.position.set(1.25, 0.9, 0);
      pivot.add(inner);

      const tuftGroup = new THREE.Group();
      const mainTuft = new THREE.Mesh(tuftConeGeo, this.tuftMat);
      mainTuft.position.set(0.2, 10.6, side * 0.7);
      mainTuft.rotation.x = side * 0.22;
      const sideTuft = new THREE.Mesh(tuftConeGeo, this.tuftMat);
      sideTuft.scale.set(0.65, 0.75, 0.65);
      sideTuft.position.set(-0.3, 10.1, -side * 0.4);
      sideTuft.rotation.x = -side * 0.12;
      tuftGroup.add(mainTuft, sideTuft);

      for (const wz of [-0.9, 0.9]) {
        const wisp = new THREE.Mesh(tuftConeGeo, wispMat);
        wisp.scale.set(0.5, 0.65, 0.5);
        wisp.position.set(2.2, 3.2, wz);
        wisp.rotation.z = -1.05;
        wisp.rotation.y = wz * 0.35;
        tuftGroup.add(wisp);
      }
      tuftGroup.visible = look.earTufts;
      pivot.add(tuftGroup);

      this.headPivot.add(pivot);
      return {
        pivot,
        furPart,
        tuftGroup,
        side,
        spring: new Spring1D(),
      };
    };
    this.ears = [buildEar(-1), buildEar(1)];

    this.muzzleMat = this.track(
      new THREE.MeshStandardMaterial({
        color: look.point ? look.furMid : look.belly,
        roughness: 0.85,
      })
    );
    const padSphere = this.track(new THREE.SphereGeometry(1, 14, 12));
    for (const side of [-1, 1]) {
      const wPad = new THREE.Mesh(padSphere, this.muzzleMat);
      wPad.scale.set(2.2, 2.2, 2.9);
      wPad.position.set(9.4, -2.6, side * 2.25);
      this.headPivot.add(wPad);
    }
    const chinPad = new THREE.Mesh(padSphere, this.muzzleMat);
    chinPad.scale.set(1.8, 1.6, 2.3);
    chinPad.position.set(8.8, -4.6, 0);
    this.headPivot.add(chinPad);

    const blushMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ff7a9e',
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    for (const side of [-1, 1]) {
      const blush = new THREE.Mesh(padSphere, blushMat);
      blush.scale.set(0.9, 1.55, 2.45);
      blush.position.set(8.3, -2.1, side * 7.6);
      blush.rotation.y = -side * 0.42;
      this.headPivot.add(blush);
    }

    this.noseMat = this.track(
      new THREE.MeshStandardMaterial({
        color: look.nose,
        roughness: 0.34,
        metalness: 0.02,
      })
    );
    const noseMesh = new THREE.Mesh(padSphere, this.noseMat);
    noseMesh.scale.set(1.3, 1.15, 1.68);
    noseMesh.position.set(11.1, -1.2, 0);
    this.headPivot.add(noseMesh);

    const darkYarnMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#2b1c24', roughness: 0.7 })
    );
    const wArcGeo = this.track(
      new THREE.TorusGeometry(1.3, 0.36, 8, 14, Math.PI * 0.95)
    );
    for (const side of [-1, 1]) {
      const arc = new THREE.Mesh(wArcGeo, darkYarnMat);
      arc.rotation.y = Math.PI / 2;
      arc.rotation.x = Math.PI;
      arc.position.set(10.85, -2.55, side * 1.25);
      this.calmMouthGroup.add(arc);
    }
    this.headPivot.add(this.calmMouthGroup);

    const hissCav = new THREE.Mesh(
      padSphere,
      this.track(new THREE.MeshStandardMaterial({ color: '#7a2236', roughness: 0.6 }))
    );
    hissCav.scale.set(1.0, 1.95, 2.55);
    hissCav.position.set(10.65, -3.35, 0);
    this.hissMouthGroup.add(hissCav);
    const fangGeo = this.track(new THREE.ConeGeometry(0.52, 1.68, 7));
    fangGeo.rotateX(Math.PI);
    for (const side of [-1, 1]) {
      const fang = new THREE.Mesh(fangGeo, clawIvoryMat);
      fang.position.set(11.05, -2.3, side * 1.25);
      this.hissMouthGroup.add(fang);
    }
    this.hissMouthGroup.visible = false;
    this.headPivot.add(this.hissMouthGroup);

    // Cute fang-free playful "o" mouth when pitching a toy spring!
    this.chirpMouthMesh = new THREE.Mesh(
      padSphere,
      this.track(
        new THREE.MeshStandardMaterial({ color: '#9e2f4b', roughness: 0.55 })
      )
    );
    this.chirpMouthMesh.scale.set(0.85, 1.55, 1.35);
    this.chirpMouthMesh.position.set(10.85, -3.1, 0);
    this.chirpMouthMesh.visible = false;
    this.headPivot.add(this.chirpMouthMesh);

    this.blepMesh = new THREE.Mesh(
      padSphere,
      this.track(new THREE.MeshStandardMaterial({ color: '#ff789a', roughness: 0.45 }))
    );
    this.blepMesh.scale.set(0.85, 2.1, 1.55);
    this.blepMesh.position.set(10.85, -3.9, 0.3);
    this.blepMesh.rotation.z = 0.2;
    this.blepMesh.visible = false;
    this.headPivot.add(this.blepMesh);

    // Articulated wet-pink licking tongue & mouth rig for realistic treat-stick licking!
    const lickCav = new THREE.Mesh(
      padSphere,
      this.track(new THREE.MeshStandardMaterial({ color: '#7a2236', roughness: 0.55 }))
    );
    lickCav.scale.set(0.95, 1.45, 2.0);
    lickCav.position.set(10.55, -3.35, 0);
    this.lickMouthGroup.add(lickCav);

    const tongueMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#ff6d94',
        emissive: '#6e1934',
        emissiveIntensity: 0.14,
        roughness: 0.2,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
      })
    );
    this.lickTongueBase.position.set(10.35, -3.45, 0);
    const tongueRoot = new THREE.Mesh(padSphere, tongueMat);
    tongueRoot.scale.set(2.3, 0.62, 1.6);
    tongueRoot.position.set(1.6, 0, 0);
    this.lickTongueBase.add(tongueRoot);

    this.lickTongueTipPivot.position.set(3.2, 0, 0);
    const tongueTip = new THREE.Mesh(padSphere, tongueMat);
    tongueTip.scale.set(2.15, 0.5, 1.42);
    tongueTip.position.set(1.5, 0, 0);
    this.lickTongueTipPivot.add(tongueTip);

    this.lickTongueBase.add(this.lickTongueTipPivot);
    this.lickMouthGroup.add(this.lickTongueBase);
    this.lickMouthGroup.visible = false;
    this.headPivot.add(this.lickMouthGroup);

    const whiskerMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.4,
      })
    );
    const whiskerGeo = this.track(
      new THREE.CylinderGeometry(0.14, 0.26, 7.6, 6)
    );
    whiskerGeo.translate(0, 3.8, 0);
    whiskerGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (const k of [-1, 0, 1]) {
        const w = new THREE.Mesh(whiskerGeo, whiskerMat);
        w.position.set(9.1, -2.5 + k * 0.85, side * 4.1);
        if (side < 0) w.rotation.y = Math.PI;
        w.rotation.x = -side * (0.12 + k * 0.14);
        w.rotation.z = -0.18 + k * 0.14;
        this.headPivot.add(w);
      }
    }

    const buildEye = (side: -1 | 1): EyeRig => {
      const root = new THREE.Group();
      root.position.set(9.35, 1.05, side * 4.75);
      root.rotation.y = -side * 0.28;
      root.rotation.z = -0.06;
      root.scale.setScalar(1.14);

      const openGroup = new THREE.Group();
      const rimMesh = new THREE.Mesh(padSphere, darkYarnMat);
      rimMesh.scale.set(1.15, 3.55, 3.15);
      openGroup.add(rimMesh);

      const irisMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: look.eye,
          emissive: look.eyeDark,
          emissiveIntensity: 0.36,
          roughness: 0.1,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
        })
      );
      const irisMesh = new THREE.Mesh(padSphere, irisMat);
      irisMesh.scale.set(1.38, 3.05, 2.68);
      irisMesh.position.x = 0.22;
      openGroup.add(irisMesh);

      const pupilMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#0e0912',
          roughness: 0.08,
          clearcoat: 1.0,
        })
      );
      const pupilMesh = new THREE.Mesh(padSphere, pupilMat);
      pupilMesh.scale.set(1.1, 2.55, 1.78);
      pupilMesh.position.set(0.68, 0, 0);
      openGroup.add(pupilMesh);

      const sparkMat = this.track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
      const spark1 = new THREE.Mesh(padSphere, sparkMat);
      spark1.scale.set(0.62, 1.14, 1.0);
      spark1.position.set(1.5, 1.15, -0.85);
      const spark2 = new THREE.Mesh(padSphere, sparkMat);
      spark2.scale.set(0.45, 0.55, 0.55);
      spark2.position.set(1.44, -1.05, 0.85);

      const corneaMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: 0xffffff,
          roughness: 0.02,
          metalness: 0.0,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          ior: 1.52,
          envMapIntensity: 1.6,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
        })
      );
      const corneaDome = new THREE.Mesh(padSphere, corneaMat);
      corneaDome.scale.set(1.72, 3.22, 2.84);
      corneaDome.position.x = 0.42;

      openGroup.add(spark1, spark2, corneaDome);

      const browGeo = this.track(new THREE.CapsuleGeometry(0.52, 4.4, 4, 8));
      browGeo.rotateX(Math.PI / 2);
      const angryBrow = new THREE.Mesh(browGeo, darkYarnMat);
      angryBrow.position.set(1.15, 3.4, 0);
      angryBrow.rotation.x = side * 0.36;
      angryBrow.visible = false;
      openGroup.add(angryBrow);
      root.add(openGroup);

      const blinkArcGeo = this.track(
        new THREE.TorusGeometry(2.1, 0.48, 8, 16, Math.PI * 0.85)
      );
      const blinkMesh = new THREE.Mesh(blinkArcGeo, darkYarnMat);
      blinkMesh.rotation.y = Math.PI / 2;
      blinkMesh.rotation.z = 0.2;
      blinkMesh.position.x = 0.9;
      blinkMesh.visible = false;
      root.add(blinkMesh);

      const hurtGroup = new THREE.Group();
      const barGeo = this.track(new THREE.CapsuleGeometry(0.48, 3.4, 4, 8));
      barGeo.rotateX(Math.PI / 2);
      const h1 = new THREE.Mesh(barGeo, darkYarnMat);
      h1.position.set(0.95, 0.85, 0);
      h1.rotation.x = side * 0.52;
      const h2 = new THREE.Mesh(barGeo, darkYarnMat);
      h2.position.set(0.95, -0.85, 0);
      h2.rotation.x = -side * 0.52;
      hurtGroup.add(h1, h2);
      hurtGroup.visible = false;
      root.add(hurtGroup);

      const koGroup = new THREE.Group();
      const x1 = new THREE.Mesh(barGeo, whiskerMat);
      x1.position.x = 1.0;
      x1.rotation.x = 0.78;
      const x2 = new THREE.Mesh(barGeo, whiskerMat);
      x2.position.x = 1.0;
      x2.rotation.x = -0.78;
      koGroup.add(x1, x2);
      koGroup.visible = false;
      root.add(koGroup);

      this.headPivot.add(root);
      return {
        root,
        openGroup,
        irisMat,
        pupilMesh,
        angryBrow,
        blinkMesh,
        hurtGroup,
        koGroup,
        side,
      };
    };
    this.eyes = [buildEye(-1), buildEye(1)];

    // Team collar + golden jingle bell
    this.collarMat = this.track(
      new THREE.MeshStandardMaterial({
        color: initialPlayer.color,
        emissive: initialPlayer.color,
        emissiveIntensity: 0.18,
        roughness: 0.36,
        metalness: 0.08,
      })
    );
    const collarTorus = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(8.45, 1.9, 12, 28)),
      this.collarMat
    );
    collarTorus.rotation.x = Math.PI / 2;
    collarTorus.rotation.y = 0.16;
    collarTorus.scale.set(0.95, 1.05, 1);
    this.collarGroup.position.set(8.6, 16.4, 0);
    this.collarGroup.add(collarTorus);

    this.bellPivot.position.set(8.2, -0.4, 0);
    const bellMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffd24a',
        emissive: '#3d2500',
        roughness: 0.2,
        metalness: 0.78,
      })
    );
    const bellSphere = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(2.85, 16, 14)),
      bellMat
    );
    bellSphere.position.set(0.8, -1.7, 0);
    const bellBand = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(2.82, 0.36, 8, 20)),
      bellMat
    );
    bellBand.rotation.x = Math.PI / 2;
    bellBand.position.set(0.8, -1.6, 0);
    const bellSlit = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.4, 0.55, 3.6)),
      darkYarnMat
    );
    bellSlit.position.set(1.9, -2.4, 0);
    this.bellPivot.add(bellSphere, bellBand, bellSlit);
    this.collarGroup.add(this.bellPivot);
    this.plushGroup.add(this.collarGroup);

    // -------------------------------------------------------------------------
    // 4. KO Cozy Floating "Zzz" Sleep Bubbles (matches curled-up sleeping KO pose)
    // -------------------------------------------------------------------------
    const makeSleepZTexture = (): THREE.CanvasTexture => {
      const S = 128;
      const c = document.createElement('canvas');
      c.width = S;
      c.height = S;
      const g = c.getContext('2d');
      if (!g) throw new Error('2D context unavailable');
      g.clearRect(0, 0, S, S);
      g.font = '900 88px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = 14;
      g.strokeStyle = 'rgba(30, 41, 59, 0.85)';
      g.strokeText('Z', S / 2, S / 2 + 4);
      const grad = g.createLinearGradient(0, 22, 0, S - 22);
      grad.addColorStop(0, '#e0f2fe');
      grad.addColorStop(1, '#93c5fd');
      g.fillStyle = grad;
      g.fillText('Z', S / 2, S / 2 + 4);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    };
    const sleepZTex = this.track(makeSleepZTexture());
    for (let i = 0; i < 3; i++) {
      const mat = this.track(
        new THREE.SpriteMaterial({
          map: sleepZTex,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      const sprite = new THREE.Sprite(mat);
      this.koHaloGroup.add(sprite);
      this.koSleepSprites.push({ sprite, mat });
    }

    this.koHaloGroup.visible = false;
    this.root.add(this.koHaloGroup);

    // Start stationary cats in their polite upright sitting posture
    this.sitSpring.reset(1);
    this.setShellCount(this.currentShells, this.currentAlphaToCov);
  }

  /** World-space laser pointer grip between Hana's front paws (null = not holding it / no GLB rig). */
  public getLaserGripWorld(out: THREE.Vector3): THREE.Vector3 | null {
    return this.activeGlbRig ? this.activeGlbRig.getLaserGripWorld(out) : null;
  }

  public getScratchInfo(): ActiveCatScratchInfo {
    return this.scratchInfo;
  }

  public getThrowInfo(): ActiveCatThrowInfo {
    return this.throwInfo;
  }

  public getSitAmount(): number {
    return this.currentSitAmount;
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private makeFurPart(
    geo: THREE.BufferGeometry,
    furTex: THREE.Texture,
    part: FurPartKind,
    look: BreedLook,
    shellFactor: number
  ): FurMeshPart {
    const handle = createPlushFurMaterial(furTex, part, look);
    this.track(handle.material);
    this.track(handle.depthMaterial);

    const mesh = new THREE.InstancedMesh(geo, handle.material, MAX_SHELLS + 1);
    mesh.customDepthMaterial = handle.depthMaterial;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const identity = new THREE.Matrix4();
    for (let i = 0; i <= MAX_SHELLS; i++) {
      mesh.setMatrixAt(i, identity);
    }
    mesh.instanceMatrix.needsUpdate = true;

    const entry: FurMeshPart = { mesh, handle, part, shellFactor };
    this.furParts.push(entry);
    return entry;
  }

  public setShellCount(shells: number, useAlphaToCoverage: boolean): void {
    this.currentShells = shells;
    this.currentAlphaToCov = useAlphaToCoverage;
    for (const fp of this.furParts) {
      const partShells =
        fp.shellFactor < 1
          ? Math.max(4, Math.round(shells * fp.shellFactor))
          : shells;
      fp.mesh.count = Math.min(MAX_SHELLS, partShells) + 1;
      fp.handle.uniforms.uShellCount.value = Math.min(MAX_SHELLS, partShells);
      fp.handle.uniforms.uAlphaToCov.value = useAlphaToCoverage ? 1 : 0;
      if (fp.handle.material.alphaToCoverage !== useAlphaToCoverage) {
        fp.handle.material.alphaToCoverage = useAlphaToCoverage;
        fp.handle.material.needsUpdate = true;
      }
    }
  }

  public markSoaked(seconds = 2.2): void {
    this.wetTimer = Math.max(this.wetTimer, seconds);
  }

  private getOrCreateGlbRig(breed: CatBreed): QuadrupedGlbRig | null {
    if (
      breed !== 'milky' &&
      breed !== 'maki' &&
      breed !== 'maodie' &&
      breed !== 'hana' &&
      breed !== 'mocha' &&
      breed !== 'coco' &&
      breed !== 'pico' &&
      breed !== 'didi' &&
      breed !== 'yolo' &&
      breed !== 'momo'
    ) {
      return null;
    }
    let rig = this.glbRigs[breed];
    if (!rig) {
      rig =
        breed === 'milky'
          ? new MilkyGlbRig()
          : breed === 'maki'
            ? new MakiGlbRig()
            : breed === 'maodie'
              ? new MaodieGlbRig()
              : breed === 'hana'
                ? new HanaGlbRig()
                : breed === 'mocha'
                  ? new MochaGlbRig()
                  : breed === 'coco'
                    ? new CocoGlbRig()
                    : breed === 'pico'
                      ? new PicoGlbRig()
                      : breed === 'didi'
                        ? new DidiGlbRig()
                        : breed === 'yolo'
                          ? new YoloGlbRig()
                          : new MomoGlbRig();
      this.poseRoot.add(rig.group);
      this.glbRigs[breed] = rig;
    }
    return rig;
  }

  public resetTransient(): void {
    this.wetTimer = 0;
    this.loafSmooth = 0;
    this.eatSmooth = 0;
    this.vomitSmooth = 0;
    this.scaredSmooth = 0;
    this.confusedSmooth = 0;
    this.huntSmooth = 0;
    this.idleSettleTimer = 0.2;
    this.sitSpring.reset(1);
    this.koProgress = 0;
    this.hitStopFrames = 0;
    this.hitWobbleTimer = 0;
    this.prevHurtTimer = 0;
    this.prevJumpPhase = 'grounded';
    this.jumpAirSmooth = 0;
    this.scratchActive = false;
    this.scratchTimer = 0;
    this.scratchInfo.active = false;
    this.scratchInfo.emittingClaws = false;
    this.throwActive = false;
    this.throwTimer = 0;
    this.throwInfo.active = false;
    this.headBobSpring.reset();
    this.headRollSpring.reset();
    this.headPitchSpring.reset();
    this.bellSpring.reset();
    this.healPack.reset();
    this.roombaProp.root.visible = false;
    for (const rig of Object.values(this.glbRigs)) {
      if (rig) {
        rig.group.position.set(0, 0, 0);
        rig.group.rotation.set(0, 0, 0);
      }
    }
    for (const rig of Object.values(this.glbRigs)) {
      rig?.resetTransient();
    }
  }

  private syncBreedIfChanged(breed: CatBreed): BreedLook {
    const look = BREEDS[breed];
    if (breed === this.currentBreed) return look;
    this.currentBreed = breed;

    for (const fp of this.furParts) {
      applyBreedToFurUniforms(fp.handle.uniforms, look, fp.part);
    }
    this.ruffFur.mesh.visible = look.ruff;
    for (const ear of this.ears) {
      ear.tuftGroup.visible = look.earTufts;
    }
    this.tuftMat.color.set(look.stripe ?? look.furDark);
    this.noseMat.color.set(look.nose);
    this.muzzleMat.color.set(look.point ? look.furMid : look.belly);

    for (const eye of this.eyes) {
      eye.irisMat.color.set(look.eye);
      eye.irisMat.emissive.set(look.eyeDark);
    }
    return look;
  }

  private updateMeleePreviewArc(range: number, angleDeg: number): void {
    if (range === this.lastMeleeRange && angleDeg === this.lastMeleeAngle) return;
    this.lastMeleeRange = range;
    this.lastMeleeAngle = angleDeg;

    const half = ((angleDeg * Math.PI) / 180) * 0.5;
    const segs = 24;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = -half + (2 * half * i) / segs;
      pts.push(new THREE.Vector3(Math.cos(a) * range, 0, Math.sin(a) * range));
    }
    this.meleeArcLine.geometry.dispose();
    this.meleeArcLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  }

  public update(
    p: PlayerState,
    engine: GameEngine,
    simDt: number,
    dt: number,
    time: number,
    cloneId?: number
  ): void {
    const look = this.syncBreedIfChanged(p.breed);
    const cfg = engine.config;

    const floorSurfaceY = getArenaSurfaceY(engine.arena.id, p.pos.x, p.pos.y);
    const furnBelowY = getJumpableSurfaceAt(engine.arena, p.pos, -6);
    const shadowSurfaceY =
      p.groundZ > 0
        ? p.groundZ
        : furnBelowY > 0 && p.z >= furnBelowY - 11
          ? furnBelowY
          : floorSurfaceY;
    const catWorldY = Math.max(floorSurfaceY, p.z);
    const airHeight = Math.max(0, catWorldY - shadowSurfaceY);

    this.root.position.set(p.pos.x, 0, p.pos.y);
    this.groundGroup.position.set(0, shadowSurfaceY, 0);

    // Fire natural vestibular head/ear/bell impulse on touchdown!
    if (p.jumpPhase === 'land' && this.prevJumpPhase === 'airborne') {
      this.headBobSpring.vel -= 85;
      this.ears[0].spring.vel += 14;
      this.ears[1].spring.vel -= 12;
      this.bellSpring.vel += 11;
    }
    this.prevJumpPhase = p.jumpPhase;

    const airTarget = p.jumpPhase === 'airborne' ? 1 : 0;
    this.jumpAirSmooth +=
      (airTarget - this.jumpAirSmooth) * (1 - Math.exp(-simDt * 45));

    this.collarMat.color.set(p.color);
    this.collarMat.emissive.set(p.color);
    (this.teamRingFill.material as THREE.MeshBasicMaterial).color.set(p.color);
    (this.teamRingStroke.material as THREE.MeshBasicMaterial).color.set(p.color);
    (this.speedArcMesh.material as THREE.MeshBasicMaterial).color.set(p.accentColor);
    (this.facingChevron.material as THREE.MeshBasicMaterial).color.set(p.accentColor);
    const alive = p.hp > 0;
    this.teamRingFill.visible = alive;
    this.teamRingStroke.visible = alive;
    this.facingChevron.visible = alive;
    this.meleeArcLine.visible = alive;

    const speed = Math.hypot(p.vel.x, p.vel.y);
    const catMaxSpeed = Math.max(1, engine.getPlayerStats(p).maxSpeed);
    const speedRatio = clamp01(speed / catMaxSpeed);

    if (alive) {
      this.facingChevron.rotation.y = -p.facingAngle;
      this.meleeArcLine.rotation.y = -p.facingAngle;
      this.updateMeleePreviewArc(cfg.meleeRange, cfg.meleeAngle);

      if (speedRatio > 0.03) {
        this.speedArcMesh.visible = true;
        const quant = Math.round(speedRatio * 36) / 36;
        if (quant !== this.lastSpeedArcRatio) {
          this.lastSpeedArcRatio = quant;
          const ringR = p.radius + 6;
          this.speedArcMesh.geometry.dispose();
          this.speedArcMesh.geometry = new THREE.RingGeometry(
            ringR - 2.1,
            ringR + 2.1,
            28,
            1,
            -Math.PI * quant,
            Math.PI * 2 * quant
          );
        }
        this.speedArcMesh.rotation.z = -Math.atan2(p.vel.y, p.vel.x);
      } else {
        this.speedArcMesh.visible = false;
      }
    } else {
      this.speedArcMesh.visible = false;
    }

    // Detect fresh hit for 3-frame hit-stop freeze + elastic squash wobble
    if (p.hurtFlashTimer > this.prevHurtTimer + 0.02) {
      this.hitStopFrames = 3;
      this.hitWobbleTimer = 0.34;
      this.headBobSpring.vel -= 75;
      this.ears[0].spring.vel += 14;
      this.ears[1].spring.vel -= 12;
    }
    this.prevHurtTimer = p.hurtFlashTimer;

    const inHitStop = !engine.paused && this.hitStopFrames > 0;
    if (inHitStop) {
      this.hitStopFrames -= 1;
    }
    const animSimDt = inHitStop ? 0 : simDt;
    if (this.hitWobbleTimer > 0 && !engine.paused) {
      this.hitWobbleTimer = Math.max(0, this.hitWobbleTimer - dt);
    }

    this.walkPhase += animSimDt * (4.3 + speed * 0.044);
    this.wetTimer = Math.max(0, this.wetTimer - simDt);
    this.blinkTimer -= dt;
    if (this.blinkTimer < -0.13) {
      this.blinkTimer = 2.1 + Math.random() * 3.4;
    }

    const hurt = p.hurtFlashTimer > 0 ? clamp01(p.hurtFlashTimer / 0.16) : 0;
    const wet = clamp01(this.wetTimer / 1.4);

    // Braking "loaf" pose (only when actively braking out of movement)
    const rawLoaf =
      alive && p.currentBrakeFreq > 0.45 && speed > 14
        ? clamp01((p.currentBrakeFreq - 0.35) / 3.2) *
          (speed < catMaxSpeed * 0.55 ? 1.0 : 0.65)
        : 0;
    const loafRate = rawLoaf > this.loafSmooth ? 14 : 8;
    this.loafSmooth +=
      (rawLoaf - this.loafSmooth) * (1 - Math.exp(-animSimDt * loafRate));
    const loaf = alive ? this.loafSmooth : 0;

    // -------------------------------------------------------------------------
    // Trigger & Advance Realistic Multi-Phase Cat Claw Scratch (0.36s, alternating paws!)
    // -------------------------------------------------------------------------
    const slash = alive
      ? engine.slashes.find((s) =>
          cloneId !== undefined
            ? s.cloneId === cloneId
            : s.cloneId === undefined && s.ownerId === p.id
        )
      : undefined;
    if (slash && !this.seenSlashes.has(slash)) {
      this.seenSlashes.add(slash);
      // Alternate Left <-> Right paw on consecutive scratches, defaulting on fresh round
      // to whichever front paw faces more toward the camera so claws read boldly!
      if (!this.scratchActive) {
        const fy = Math.sin(p.facingAngle);
        const fx = Math.cos(p.facingAngle);
        const rightDepth = fy * 6.2 + fx * 5.2;
        const leftDepth = fy * 6.2 - fx * 5.2;
        if (Math.abs(rightDepth - leftDepth) > 4.5) {
          this.scratchSide = rightDepth >= leftDepth ? 1 : -1;
        } else {
          this.scratchSide = this.scratchSide === 1 ? -1 : 1;
        }
      } else {
        this.scratchSide = this.scratchSide === 1 ? -1 : 1;
      }
      this.scratchActive = true;
      // Scratch overrides any finishing throw follow-through
      this.throwActive = false;
      this.throwTimer = 0;
      this.scratchTimer =
        clamp01(slash.timer / Math.max(0.01, slash.duration)) *
        (SCRATCH_DURATION * 0.54);
    }

    if (this.scratchActive && alive) {
      this.scratchTimer += animSimDt;
      if (this.scratchTimer >= SCRATCH_DURATION) {
        this.scratchActive = false;
        this.scratchTimer = 0;
      }
    } else if (!alive) {
      this.scratchActive = false;
      this.scratchTimer = 0;
    }

    const scratchU = this.scratchActive
      ? clamp01(this.scratchTimer / SCRATCH_DURATION)
      : null;

    // -------------------------------------------------------------------------
    // Trigger & Advance Articulated Toy-Spring Throw Action (0.34s, pitcher fling!)
    // -------------------------------------------------------------------------
    if (alive && cloneId === undefined) {
      let freshDart: DartProjectile | undefined;
      for (const d of engine.darts) {
        if (d.ownerId === p.id && !this.seenDarts.has(d)) {
          this.seenDarts.add(d);
          if (d.distanceTraveled < 64 && !d.hasBounced && !d.grounded && d.stuckTimer <= 0) {
            freshDart = d;
          }
        }
      }
      if (freshDart && !this.scratchActive) {
        const fy = Math.sin(p.facingAngle);
        const fx = Math.cos(p.facingAngle);
        const rightDepth = fy * 6.2 + fx * 5.2;
        const leftDepth = fy * 6.2 - fx * 5.2;
        if (!this.throwActive && Math.abs(rightDepth - leftDepth) > 4.5) {
          this.throwSide = rightDepth >= leftDepth ? 1 : -1;
        } else {
          this.throwSide = this.throwSide === 1 ? -1 : 1;
        }
        this.throwActive = true;
        const elapsedEst =
          freshDart.distanceTraveled / Math.max(120, cfg.dartSpeed);
        this.throwTimer = Math.min(THROW_DURATION * 0.45, elapsedEst);
      }
    }

    if (this.throwActive && alive && !this.scratchActive) {
      this.throwTimer += animSimDt;
      if (this.throwTimer >= THROW_DURATION) {
        this.throwActive = false;
        this.throwTimer = 0;
      }
    } else if (!alive || this.scratchActive) {
      this.throwActive = false;
      this.throwTimer = 0;
    }

    const throwU =
      this.throwActive && !this.scratchActive
        ? clamp01(this.throwTimer / THROW_DURATION)
        : null;

    // Smoothly blend into/out of treat-licking crouch pose and Healing Pack self-grooming pose
    const rawEat = alive && p.isEating ? 1 : 0;
    const eatRate = rawEat > this.eatSmooth ? 15 : 11;
    this.eatSmooth +=
      (rawEat - this.eatSmooth) * (1 - Math.exp(-animSimDt * eatRate));
    const eat = alive ? clamp01(this.eatSmooth) : 0;

    const rawHeal = alive && p.isHealing ? 1 : 0;
    const healRate = rawHeal > this.healSmooth ? 12 : 16;
    this.healSmooth +=
      (rawHeal - this.healSmooth) * (1 - Math.exp(-animSimDt * healRate));
    const heal = alive ? clamp01(this.healSmooth) : 0;

    // Hairball Storm (vomiting) pose blend
    const casting = alive && p.skillActive === 'hairball-storm';
    const rawVomit = casting ? 1 : 0;
    this.vomitSmooth +=
      (rawVomit - this.vomitSmooth) * (1 - Math.exp(-animSimDt * (rawVomit > this.vomitSmooth ? 10 : 7)));
    const vomit = alive ? clamp01(this.vomitSmooth) : 0;
    // Rigs with a seated heave (Milky) sit down for the whole cast instead of crouching
    const vomitSeated = casting && Boolean(this.activeGlbRig?.profile.vomitSit);

    // Scaredy Pee: nervous aura blend, pee beat clock, and the activation jolt
    const rawScared = alive && p.skillActive === 'scare-pee' ? 1 : 0;
    this.scaredSmooth += (rawScared - this.scaredSmooth) * (1 - Math.exp(-animSimDt * 6));
    const scared = alive ? clamp01(this.scaredSmooth) : 0;
    const peeT = alive ? p.peeTimer : 99;
    const castT = p.skillActive === 'scare-pee' ? p.skillTimer : 99;
    const scareJolt =
      castT < SCARE_PEE.castStartle
        ? Math.sin((castT / SCARE_PEE.castStartle) * Math.PI)
        : 0;
    const pb = peeBeats(peeT);
    const startle = Math.max(pb.startle, scareJolt);

    // Hissteria: the caster's hiss clock, and the victims' daze while their controls are reversed
    const hissT = alive && p.skillActive === 'hissteria' ? p.skillTimer : -1;
    const hb = hissBeats(hissT);
    // (also: seeing stars after a laser crash, and looking around for the vanished dot)
    const rawConfused =
      alive && (p.reversedTimer > 0 || p.laserDazeTimer > 0 || p.laserLostTimer > 0) ? 1 : 0;
    this.confusedSmooth += (rawConfused - this.confusedSmooth) * (1 - Math.exp(-animSimDt * 5));
    const confused = alive ? clamp01(this.confusedSmooth) : 0;

    // Scratcher Rampage: standing up, growing huge, holding / swinging / slamming the scratcher
    const rampaging = alive && p.skillActive === 'scratcher-rampage';
    const rb = rampageBeats(rampaging ? p.skillTimer : -1, p.skillDuration);
    const giant = 1 + (SCRATCHER_RAMPAGE.growScale - 1) * rb.grow;

    // Laser Pointer: Hana sat up with the pointer, and the cats hunting her red dot
    const lasering = alive && p.skillActive === 'laser-pointer';
    const lb = laserBeats(lasering ? p.skillTimer : -1, p.skillDuration);
    const laserLookDown = lasering
      ? clamp01(70 / Math.max(40, Math.hypot(p.laserDot.x - p.pos.x, p.laserDot.y - p.pos.y)))
      : 0;
    const rawHunt = alive && p.laserHookedBy !== null && p.laserDazeTimer <= 0 ? 1 : 0;
    this.huntSmooth += (rawHunt - this.huntSmooth) * (1 - Math.exp(-animSimDt * 8));
    const huntAmt = alive ? clamp01(this.huntSmooth) : 0;
    const pounce = pounceBeats(p.laserPounceT >= 0 ? p.laserPounceT / LASER_POINTER.pounceDur : -1);

    // Coco's Bunny Kick (兔子蹬): caster choreography and pinned victim flail
    const bunnyActive = alive && p.skillActive === 'bunny-kick' && p.bunnyKickPhase !== 'none';
    const bunnyGrabbed = alive && p.bunnyGrabbedBy !== null;

    // Pico's Zoomies Yowl ("老吴老吴"): arched-back puff, airplane ears & two warbling battle yowls
    const yowlT = alive && p.skillActive === 'zoomies-yowl' ? p.skillTimer : -1;
    const yb = yowlBeats(yowlT);

    // Didi's Space Heater ("小太阳"): snappy placement pose + cozy warmth glow inside friendly ring
    const heaterPlaceT = alive && p.skillActive === 'space-heater' ? p.skillTimer : -1;
    const heaterWarm = alive ? clamp01(p.heaterWarmTimer / 0.22) : 0;

    // Momo's Roomba Ride (扫地机器人骑士): sleek designer robot vacuum with regal boss-cat perch
    const ridingRoomba = alive && p.skillActive === 'roomba-ride';
    const rmb = roombaBeats(ridingRoomba ? p.skillTimer : -1, p.skillDuration);

    // Subtle low-energy fatigue factor (0 when energy >= 30, rises gently to 1 at 0)
    const tired = alive ? clamp01((30 - p.energy) / 30) : 0;

    // -------------------------------------------------------------------------
    // Smooth Sit <-> Move Posture State Machine & Spring-Damper Transition
    // -------------------------------------------------------------------------
    const isMoving = speed > 14 || p.currentMoveFreq > 0.3;
    const isJumping = p.jumpPhase !== 'grounded';
    if (p.isHealing) {
      this.idleSettleTimer = 1;
    } else if (
      isMoving || loaf > 0.15 || eat > 0.08 || isJumping || (vomit > 0.05 && !vomitSeated) || pb.squat > 0.05 || startle > 0.05 || hissT >= 0 ||
      yowlT >= 0 || heaterPlaceT >= 0 || rampaging || bunnyActive || bunnyGrabbed || ridingRoomba || huntAmt > 0.05
    ) {
      this.idleSettleTimer = 0;
    } else {
      this.idleSettleTimer = Math.min(1, this.idleSettleTimer + animSimDt);
    }
    const wantsToSit =
      alive &&
      (p.isHealing ||
        vomitSeated ||
        (lasering && lb.sit > 0.05) ||
        (!isMoving &&
          !isJumping &&
          loaf <= 0.15 &&
          eat <= 0.08 &&
          vomit <= 0.05 &&
          pb.squat <= 0.05 &&
          startle <= 0.05 &&
          hissT < 0 &&
          yowlT < 0 &&
          heaterPlaceT < 0 &&
          !rampaging &&
          !lasering &&
          huntAmt <= 0.05 &&
          !bunnyActive &&
          !bunnyGrabbed &&
          this.idleSettleTimer >= 0.06)) &&
      !this.scratchActive &&
      !this.throwActive;

    // Snappy push-off when starting to move (~0.17s); cozy plush haunch settle when sitting (~0.27s)
    if (wantsToSit) {
      this.sitSpring.step(1, animSimDt, 11.2, 0.78);
    } else {
      this.sitSpring.step(0, animSimDt, 17.5, 0.86);
    }
    const rawSit = alive ? clamp01(this.sitSpring.pos) : 0;

    const isScratching = scratchU !== null;
    const isThrowing = throwU !== null;
    const angry = alive && (isScratching || hurt > 0.05);

    const baseS = look.scale * CAT_SCALE * (1 + hurt * 0.06) * giant;
    let squashY = 1.0;
    let squashXZ = 1.0;
    let jitterX = 0;
    let jitterZ = 0;

    if (inHitStop) {
      squashY = 0.73;
      squashXZ = 1.17;
      jitterX = (this.hitStopFrames % 2 === 0 ? 1 : -1) * 2.4;
      jitterZ = (this.hitStopFrames === 2 ? -1 : 1) * 1.6;
    } else if (this.hitWobbleTimer > 0) {
      const elapsed = 0.34 - this.hitWobbleTimer;
      const wob = Math.sin(elapsed * 54) * Math.exp(-elapsed * 10.5) * 0.24;
      squashY = 1.0 - wob;
      squashXZ = 1.0 / Math.sqrt(Math.max(0.5, squashY));
    }

    // -------------------------------------------------------------------------
    // KO Floppy Back-Flop vs Active Combat Pose
    // -------------------------------------------------------------------------
    const candidateGlbRig = this.getOrCreateGlbRig(p.breed);
    const activeGlbRig = candidateGlbRig?.isReady() ? candidateGlbRig : null;
    this.activeGlbRig = activeGlbRig;
    this.plushGroup.visible = !activeGlbRig;
    for (const rig of Object.values(this.glbRigs)) {
      if (rig) rig.group.visible = rig === activeGlbRig;
    }

    if (!alive) {
      this.strikeArm.shoulderPivot.visible = false;
      this.scratchInfo.active = false;
      this.scratchInfo.emittingClaws = false;
      this.throwInfo.active = false;
      this.chirpMouthMesh.visible = false;
      this.currentSitAmount = 0;

      // Cozy curled-up sleeping circle KO ("像猫睡觉一样盘成一个圈睡觉")
      this.koProgress = Math.min(1, this.koProgress + dt * 1.9);
      const k = this.koProgress;
      const ease = k * k * (3 - 2 * k);
      const sleepBreath = Math.sin(time * 2.0 + p.id * 1.9);
      const breathAmt = (sleepBreath * 0.5 + 0.5) * ease;

      this.poseRoot.position.set(jitterX, catWorldY, jitterZ);
      this.poseRoot.rotation.set(0, -p.facingAngle, 0);
      this.poseRoot.scale.set(
        baseS * squashXZ,
        baseS * squashY,
        baseS * squashXZ
      );

      if (activeGlbRig) {
        this.roombaProp.root.visible = false;
        activeGlbRig.group.position.set(0, 0, 0);
        activeGlbRig.group.rotation.set(0, 0, 0);
        activeGlbRig.update({
          alive: false,
          koProgress: k,
          speed: 0,
          worldScale: look.scale * CAT_SCALE,
          speedRatio: 0,
          sit: 0,
          midSitTrans: 0,
          sitBreath: 0,
          loaf: 0,
          eat: 0,
          eatPhase: 0,
          heal: 0,
          healPhase: 0,
          healSide: p.healGroomSide,
          hurt,
          wet,
          turnLean: 0,
          actionTwistY: 0,
          scratchU: null,
          scratchSide: this.scratchSide,
          throwU: null,
          throwSide: this.throwSide,
          airborne: 0,
          jumpCrouch: 0,
          jumpLand: 0,
          jumpAirU: 0,
          jumpRise: 0,
          animSimDt,
          time,
          playerId: p.id,
        });
      }

      // Procedural plush cat: curled sleeping cinnamon-roll circle on the floor
      this.bodyGroup.position.set(-1.5 * ease, 8.2 + 0.35 * breathAmt, 1.5 * ease);
      this.bodyGroup.rotation.set(-0.14 * ease, 0.42 * ease, 0.06 * ease);
      this.bodyGroup.scale.set(
        0.96,
        0.84 + 0.045 * breathAmt,
        1.12 + 0.03 * breathAmt
      );

      this.headPivot.position.set(
        THREE.MathUtils.lerp(12.2, 8.2, ease),
        THREE.MathUtils.lerp(18.5, 7.8 + 0.25 * breathAmt, ease),
        -8.2 * ease
      );
      this.headPivot.rotation.set(-0.22 * ease, 1.58 * ease, -0.32 * ease);
      this.collarGroup.position.set(
        THREE.MathUtils.lerp(8.8, 6.2, ease),
        THREE.MathUtils.lerp(16.0, 7.6, ease),
        -4.8 * ease
      );
      this.collarGroup.rotation.set(-0.12 * ease, 1.15 * ease, 0);

      // Tuck all four paws neatly under the curled body
      this.legs.forEach((leg) => {
        leg.pivot.visible = true;
        const side = leg.baseZ < 0 ? -1 : 1;
        leg.pivot.position.set(
          leg.baseX * (1 - 0.32 * ease),
          THREE.MathUtils.lerp(4.2, 3.0, ease),
          leg.baseZ * (1 - 0.35 * ease)
        );
        leg.pivot.rotation.set(
          -side * 0.45 * ease,
          0,
          (leg.front ? -1.15 : 1.15) * ease
        );
        leg.pivot.scale.setScalar(1 - 0.14 * ease);
      });

      // Wrap fluffy tail snugly around the curled side (-Z) toward the sleeping nose
      const tu = this.tailFur.handle.uniforms;
      tu.uTailP0.value.set(-11, 5.2, -0.8);
      tu.uTailP1.value.set(-12.5, 3.6, -12.0 * ease);
      tu.uTailP2.value.set(-1.5 * ease, 3.2, -16.2 * ease);
      tu.uTailP3.value.set(
        9.2 * ease,
        3.5 + 0.2 * breathAmt,
        (-12.2 + 0.4 * sleepBreath) * ease
      );

      // Peaceful closed sleeping eyes & cozy calm mouth
      for (const eye of this.eyes) {
        eye.openGroup.visible = false;
        eye.blinkMesh.visible = true;
        eye.hurtGroup.visible = false;
        eye.koGroup.visible = false;
      }
      this.calmMouthGroup.visible = true;
      this.hissMouthGroup.visible = false;
      this.lickMouthGroup.visible = false;
      this.blepMesh.visible = false;

      // Gently drifting pastel "Z z z" bubbles rising above the sleeping cat
      this.koHaloGroup.visible = ease > 0.25;
      this.koHaloGroup.position.set(0, catWorldY + 23 * baseS, 0);
      for (let i = 0; i < this.koSleepSprites.length; i++) {
        const entry = this.koSleepSprites[i];
        const cycle = (time * 0.42 + i / this.koSleepSprites.length) % 1;
        const swayX = (6 + Math.sin(cycle * Math.PI * 2 + i * 1.4) * 5.0) * baseS;
        const driftZ = Math.cos(cycle * Math.PI * 1.5 + i) * 3.0 * baseS;
        const riseY = cycle * 32 * baseS;
        const env = Math.sin(cycle * Math.PI);
        const sz = (6.2 + 6.2 * cycle) * baseS;
        entry.sprite.position.set(swayX, riseY, driftZ);
        entry.sprite.scale.set(sz, sz, 1);
        entry.mat.opacity = env * 0.95 * ease;
      }

      // Cozy round contact shadow beneath the curled sleeping circle
      this.contactShadow.scale.set(1.12 * look.scale, 1.12 * look.scale, 1);
      (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = 0.9;
    } else {
      this.koProgress = 0;
      this.koHaloGroup.visible = false;

      // -----------------------------------------------------------------------
      // Realistic Multi-Phase Feline Jump Biomechanics:
      // 1) Stop & Coil Crouch (0.20s) with haunch-wiggle + upward target gaze
      // 2) Explosive Takeoff Stretch & Hind Kick
      // 3) Mid-Air Arch & Front-Paw Landing Reach
      // 4) Soft Padded Shock-Absorption Landing (0.14s)
      // -----------------------------------------------------------------------
      const jumpCrouchU =
        p.jumpPhase === 'crouch'
          ? clamp01(1 - p.jumpCrouchTimer / JUMP_CROUCH_DURATION)
          : 0;
      const jumpCrouchAmt =
        p.jumpPhase === 'crouch'
          ? Math.sin(Math.min(1, jumpCrouchU * 1.45) * Math.PI * 0.5)
          : 0;
      // Authentic feline haunch-load butt-wiggle while coiling to spring!
      const crouchWiggle =
        p.jumpPhase === 'crouch'
          ? Math.sin(jumpCrouchU * Math.PI * 4.0) * jumpCrouchAmt
          : 0;
      const jumpingUpTarget = p.jumpTargetZ > p.z + 2;
      const jumpingDownTarget = p.jumpTargetZ < p.z - 2;

      const jumpLandU =
        p.jumpPhase === 'land'
          ? clamp01(1 - p.jumpLandTimer / JUMP_LAND_DURATION)
          : 1;
      const jumpLandComp =
        p.jumpPhase === 'land'
          ? Math.sin(jumpLandU * Math.PI) * Math.exp(-jumpLandU * 2.2)
          : 0;
      const airBlend = this.jumpAirSmooth;
      const vn = THREE.MathUtils.clamp(
        p.vz / Math.max(1, Math.max(360, cfg.jumpVelocity)),
        -1.25,
        1.15
      );

      // Deep crouch coil -> explosive vertical stretch -> soft landing squash!
      // (Plush only: GLB rigs pose a real coil/flight/landing instead of scaling the model.)
      if (activeGlbRig) {
        // Leave squashY / squashXZ untouched
      } else if (jumpCrouchAmt > 0.01) {
        const sy = 1 - 0.25 * jumpCrouchAmt;
        squashY *= sy;
        squashXZ /= Math.sqrt(Math.max(0.55, sy));
      } else if (airBlend > 0.01) {
        const stretch = Math.max(0, vn) * 0.2 * airBlend;
        const sy = 1 + stretch;
        squashY *= sy;
        squashXZ /= Math.sqrt(sy);
      } else if (jumpLandComp > 0.01) {
        const sy = 1 - 0.24 * jumpLandComp;
        squashY *= sy;
        squashXZ /= Math.sqrt(Math.max(0.55, sy));
      }

      const crouchPitch = jumpingUpTarget
        ? 0.28 * jumpCrouchAmt
        : jumpingDownTarget
          ? -0.14 * jumpCrouchAmt
          : 0.16 * jumpCrouchAmt;
      const jumpSpinePitch =
        crouchPitch +
        THREE.MathUtils.clamp(vn * 0.48, -0.4, 0.48) * airBlend -
        0.15 * jumpLandComp;
      const jumpBodyDrop =
        -5.4 * jumpCrouchAmt - 3.6 * jumpLandComp + Math.max(0, vn) * 1.6 * airBlend;

      const groundWalkFactor = 1 - airBlend;
      const bob =
        Math.abs(Math.sin(this.walkPhase)) *
        2.1 *
        speedRatio *
        (1 - loaf * 0.8) *
        groundWalkFactor;
      const waddleRoll =
        Math.sin(this.walkPhase) *
        0.105 *
        speedRatio *
        (1 - loaf) *
        groundWalkFactor;
      const sprintPitch = -0.11 * speedRatio * (1 - loaf) * groundWalkFactor;

      // -----------------------------------------------------------------------
      // Biomechanical Cat-Scratch & Toy-Spring Pitcher Throw Torso Dynamics
      // -----------------------------------------------------------------------
      let actionTwistY = 0;
      let actionRollX = 0;
      let actionPitchZ = 0;
      let lungeForward = 0;
      let strikeIntensity = 0;
      let throwBlend = 0;

      const sSide = this.scratchSide; // +1 = Right paw (+Z), -1 = Left paw (-Z)
      const tSide = this.throwSide;

      if (scratchU !== null) {
        if (scratchU < 0.14) {
          // Phase 1: Snappy wind-up / Coil back & rear up on hind paws
          const w = scratchU / 0.14;
          const easeW = 1 - (1 - w) * (1 - w);
          actionTwistY = -sSide * 0.44 * easeW;
          actionRollX = -sSide * 0.18 * easeW;
          actionPitchZ = 0.25 * easeW;
          lungeForward = -2.4 * easeW;
          strikeIntensity = easeW * 0.55;
        } else if (scratchU < 0.62) {
          // Phase 2: Explosive forward lunge + violent shoulder whip & claw rake!
          const r = (scratchU - 0.14) / 0.48;
          const whip = 1 - Math.pow(1 - r, 2.6);
          actionTwistY = THREE.MathUtils.lerp(-sSide * 0.44, sSide * 0.56, whip);
          actionRollX = THREE.MathUtils.lerp(-sSide * 0.18, sSide * 0.22, whip);
          actionPitchZ = THREE.MathUtils.lerp(0.25, -0.18, whip);
          lungeForward = THREE.MathUtils.lerp(-2.4, 7.4, Math.sin(r * Math.PI * 0.82));
          strikeIntensity = 1.0;
        } else {
          // Phase 3: Follow-through & smooth recovery
          const rec = (scratchU - 0.62) / 0.38;
          const easeOut = 1 - rec * rec;
          actionTwistY = sSide * 0.56 * easeOut;
          actionRollX = sSide * 0.22 * easeOut;
          actionPitchZ = -0.18 * easeOut;
          lungeForward = 4.2 * easeOut;
          strikeIntensity = easeOut;
        }
      } else if (throwU !== null) {
        // Athletic 3-phase pitcher throw for the coiled Toy Spring!
        if (throwU < 0.15) {
          // Phase 1: Quick pitcher wind-up coil
          const w = throwU / 0.15;
          const easeW = Math.sin(w * Math.PI * 0.5);
          actionTwistY = -tSide * 0.42 * easeW;
          actionRollX = -tSide * 0.14 * easeW;
          actionPitchZ = 0.22 * easeW;
          lungeForward = -2.0 * easeW;
          throwBlend = easeW;
        } else if (throwU < 0.56) {
          // Phase 2: Forward chest drive & overhand/three-quarter spring fling!
          const r = (throwU - 0.15) / 0.41;
          const whip = 1 - Math.pow(1 - r, 2.8);
          actionTwistY = THREE.MathUtils.lerp(-tSide * 0.42, tSide * 0.48, whip);
          actionRollX = THREE.MathUtils.lerp(-tSide * 0.14, tSide * 0.18, whip);
          actionPitchZ = THREE.MathUtils.lerp(0.22, -0.17, whip);
          lungeForward = THREE.MathUtils.lerp(-2.0, 6.2, Math.sin(r * Math.PI * 0.84));
          throwBlend = 1.0;
        } else {
          // Phase 3: Pitcher follow-through & smooth settle back to walk or sit
          const rec = (throwU - 0.56) / 0.44;
          const easeOut = Math.cos(rec * Math.PI * 0.5);
          actionTwistY = tSide * 0.48 * easeOut;
          actionRollX = tSide * 0.18 * easeOut;
          actionPitchZ = -0.17 * easeOut;
          lungeForward = 3.8 * easeOut;
          throwBlend = easeOut;
        }
      }

      // Smoothly lean out of the upright sit when lunging to scratch, pitching a spring, licking a treat, or jumping
      const sit =
        rawSit *
        (1 - strikeIntensity) *
        (1 - throwBlend * 0.82) *
        (1 - eat) *
        (1 - airBlend) *
        (1 - jumpCrouchAmt);
      this.currentSitAmount = sit;
      // Mid-transition crouch/push-off arc (peaks at sit = 0.5 during Sit <-> Move!)
      const midSitTrans = 4 * sit * (1 - sit);
      const sitBreath = Math.sin(time * 2.5 + p.id * 1.9) * sit;

      // Realistic cat-licking cadence:
      // - Treat eating (p.eatPhase ~4 laps/sec): head bows down toward floor treat, tongue scoops upward
      // - Self-licking Healing Pack (p.healPhase ~2.8 beats/sec): sits upright, raises front mitten paw
      //   for 3 rhythmic paw-licks, then sweeps paw over cheek & ear for a cozy face-wash!
      const gSide = p.healGroomSide;
      const lickU = ((p.eatPhase % 1) + 1) % 1;
      let tongueExt = 0;
      let tongueTipCurl = 0;
      let lickHeadDip = 0;
      let lickHeadFwd = 0;
      let healLickActive = false;
      let healWashSnuggle = 0;
      let healHeadPitchOff = 0;
      let healHeadYawOff = 0;
      let healHeadRollOff = 0;
      let healHeadDropY = 0;
      let healHeadFwdX = 0;

      if (eat > 0.01) {
        if (lickU < 0.46) {
          const w = lickU / 0.46;
          const ease = Math.sin(w * Math.PI * 0.5);
          tongueExt = ease;
          tongueTipCurl = -0.32 * ease; // tip dips onto the puree
          lickHeadDip = -1.65 * ease;
          lickHeadFwd = 1.55 * ease;
        } else if (lickU < 0.84) {
          const r = (lickU - 0.46) / 0.38;
          const scoop = Math.sin(r * Math.PI);
          tongueExt = Math.max(0, 1 - r * 1.15);
          tongueTipCurl = THREE.MathUtils.lerp(-0.32, 0.92, Math.min(1, r * 1.35)) + 0.25 * scoop;
          lickHeadDip = THREE.MathUtils.lerp(-1.65, 1.35, r); // gentle upward scoop nod!
          lickHeadFwd = THREE.MathUtils.lerp(1.55, -0.35, r);
        } else {
          const s = (lickU - 0.84) / 0.16;
          tongueExt = 0;
          tongueTipCurl = 0.15 * (1 - s);
          lickHeadDip = 1.35 * (1 - s);
          lickHeadFwd = -0.35 * (1 - s);
        }
      } else if (heal > 0.01) {
        const cycle4 = ((p.healPhase % 4) + 4) % 4;
        if (cycle4 < 3.0) {
          // Beats 0, 1, 2: rhythmic paw-licking laps!
          const u = cycle4 % 1;
          healLickActive = true;
          healHeadYawOff = -gSide * 0.2;
          healHeadRollOff = gSide * 0.14;
          if (u < 0.46) {
            const e = Math.sin((u / 0.46) * Math.PI * 0.5);
            tongueExt = e;
            tongueTipCurl = -0.26 * e;
            healHeadPitchOff = 0.28 + 0.14 * e;
            healHeadDropY = -1.8 - 0.95 * e;
            healHeadFwdX = 1.1 + 0.85 * e;
          } else if (u < 0.82) {
            const r = (u - 0.46) / 0.36;
            const scoop = Math.sin(r * Math.PI);
            tongueExt = Math.max(0, 1 - r * 1.15);
            tongueTipCurl =
              THREE.MathUtils.lerp(-0.26, 0.88, Math.min(1, r * 1.3)) + 0.22 * scoop;
            healHeadPitchOff = THREE.MathUtils.lerp(0.42, 0.15, r);
            healHeadDropY = THREE.MathUtils.lerp(-2.75, -1.0, r);
            healHeadFwdX = THREE.MathUtils.lerp(1.95, 0.7, r);
          } else {
            const s = (u - 0.82) / 0.18;
            tongueTipCurl = 0.12 * (1 - s);
            healHeadPitchOff = THREE.MathUtils.lerp(0.15, 0.28, s);
            healHeadDropY = THREE.MathUtils.lerp(-1.0, -1.8, s);
            healHeadFwdX = THREE.MathUtils.lerp(0.7, 1.1, s);
          }
        } else {
          // Beat 3: affectionate cheek & ear face-wash swipe!
          const washU = cycle4 - 3.0;
          healWashSnuggle = Math.sin(washU * Math.PI);
          healHeadYawOff = -gSide * (0.18 + 0.16 * healWashSnuggle);
          healHeadRollOff = gSide * (0.14 + 0.32 * healWashSnuggle);
          healHeadPitchOff = 0.22 - 0.18 * Math.sin(washU * Math.PI * 1.15);
          healHeadDropY = -1.3 + 0.55 * healWashSnuggle;
          healHeadFwdX = 0.7;
        }
      }
      const eatHeadSway = Math.sin(p.eatPhase * Math.PI) * 0.08 * eat;

      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      // Scaredy Pee: jump out of his fur (hop + puff), and a nervous shiver for the whole aura
      // Zoomies Yowl: puffs up like a furious furry bowling ball and pops on the rally climax
      const scareHop =
        startle * startle * 9 * baseS + hb.puff * 2.5 * baseS + yb.rallyBurst * 5.5 * baseS;
      const puff =
        1 + 0.12 * startle + 0.03 * scared + 0.14 * hb.puff + 0.14 * yb.puff + 0.09 * yb.rallyBurst;
      const shiver =
        Math.sin(time * 43 + p.id * 1.7) * (0.45 * scared + 0.7 * pb.squat) +
        yb.warble * 0.55;
      this.poseRoot.position.set(
        jitterX + fx * lungeForward * baseS - fy * shiver,
        catWorldY + scareHop,
        jitterZ + fy * lungeForward * baseS + fx * shiver
      );
      this.poseRoot.rotation.set(0, -p.facingAngle + actionTwistY, 0);
      this.poseRoot.scale.set(
        baseS * squashXZ * puff,
        baseS * squashY * (puff + 0.05 * startle),
        baseS * squashXZ * puff
      );

      // Blend horizontal standing/running spine <-> proud ~46-deg upright sitting spine <-> treat-eating crouch + jump pitch
      const standBodyY =
        13.0 -
        4.8 * loaf -
        2.6 * eat +
        bob * (1 - eat * 0.7) +
        jumpBodyDrop +
        Math.max(0, actionPitchZ) * 10.5;
      const sitBodyY = 13.6 + sitBreath * 0.35;
      const bodyY =
        THREE.MathUtils.lerp(standBodyY, sitBodyY, sit) - 1.9 * midSitTrans;
      const bodyX =
        THREE.MathUtils.lerp(-1.0 + 1.4 * eat, -2.2, sit) - 2.6 * jumpCrouchAmt;
      const sitSpinePitch = 0.8 * sit - 0.11 * midSitTrans;
      const eatSpinePitch = -0.26 * eat + lickHeadDip * 0.025 * eat;

      this.bodyGroup.position.set(bodyX, bodyY, crouchWiggle * 1.25);
      // Procedural plush cat (e.g. American Shorthair) pinned by Coco's Bunny Kick:
      // roll onto side, jolt on each kick thump, and flail limbs in panic!
      const grabRecoil = bunnyGrabbed ? Math.exp(-Math.max(0, p.bunnyKickHitAge) * 14) : 0;
      const grabSquirm = bunnyGrabbed ? Math.sin(time * 22 + p.id) : 0;
      const grabRollX = bunnyGrabbed ? -1.42 + 0.16 * grabSquirm + 0.18 * grabRecoil : 0;
      if (bunnyGrabbed) {
        this.bodyGroup.position.set(bodyX - 3.2 * grabRecoil, 10.5 + 1.8 * grabRecoil, grabSquirm * 1.4);
      }
      this.bodyGroup.rotation.set(
        (waddleRoll + actionRollX) * (1 - sit * 0.7) * (1 - eat * 0.8) +
          crouchWiggle * 0.16 +
          grabRollX,
        0,
        sprintPitch * (1 - sit) * (1 - eat) +
          sitSpinePitch +
          eatSpinePitch +
          actionPitchZ +
          jumpSpinePitch +
          (bunnyGrabbed ? 0.16 - 0.18 * grabRecoil : 0)
      );
      this.bodyGroup.scale.set(
        1 +
          0.05 * loaf +
          0.06 * strikeIntensity +
          0.04 * eat +
          0.12 * Math.abs(vn) * airBlend -
          0.1 * jumpCrouchAmt -
          0.04 * sit,
        1 -
          0.21 * loaf -
          0.07 * eat -
          0.06 * airBlend -
          0.08 * jumpCrouchAmt +
          (0.03 + sitBreath * 0.012) * sit,
        1 +
          0.14 * loaf +
          0.08 * eat -
          0.06 * airBlend +
          0.14 * jumpCrouchAmt +
          (0.07 + sitBreath * 0.012) * sit
      );
      // Keep Maine Coon / Ragdoll neck ruff centered around upright neck when sitting
      this.ruffFur.mesh.position.set(7.8 + 2.3 * sit + 1.1 * eat, 4.4 - 2.1 * sit - 1.2 * eat, 0);

      // Head rises proudly over upright chest when sitting, crouches over treats, or tracks jump target!
      const headBob = this.headBobSpring.step(
        bob * 0.85 * (1 - sit) * (1 - eat) +
          jumpBodyDrop * 0.75 +
          hurt * 1.8 -
          loaf * 5.2 +
          Math.max(0, actionPitchZ) * 11 +
          Math.max(0, jumpSpinePitch) * 7.5,
        animSimDt,
        21,
        0.38
      );
      const turnLean = Math.max(
        -0.35,
        Math.min(0.35, p.currentTurnRate * 0.048)
      );
      const idleHeadTilt =
        Math.sin(time * 1.45 + p.id * 2.1) * 0.045 * sit * (1 - heal);
      const headRoll = this.headRollSpring.step(
        turnLean * (1 - sit * 0.45) -
          waddleRoll * 0.6 * (1 - sit) * (1 - eat) +
          actionRollX * 0.7 +
          idleHeadTilt +
          eatHeadSway +
          healHeadRollOff * heal,
        animSimDt,
        18,
        0.42
      );
      const crouchHeadAim = jumpingUpTarget
        ? -0.34 * jumpCrouchAmt
        : jumpingDownTarget
          ? 0.24 * jumpCrouchAmt
          : -0.1 * jumpCrouchAmt;
      const headPitch = this.headPitchSpring.step(
        throwBlend * 0.14 +
          strikeIntensity * 0.16 -
          loaf * 0.1 -
          0.05 * sit * (1 - heal) +
          0.08 * midSitTrans +
          crouchHeadAim -
          jumpSpinePitch * 0.45 * airBlend +
          eat * (0.62 - lickHeadDip * 0.085) +
          heal * healHeadPitchOff +
          tired * (1 - eat) * (1 - heal) * 0.09,
        animSimDt,
        22,
        0.4
      );

      const standHeadX =
        11.4 + 2.6 * strikeIntensity + 2.1 * throwBlend - 2.2 * loaf + eat * (3.4 + lickHeadFwd);
      const headX =
        THREE.MathUtils.lerp(standHeadX, 5.8 + heal * healHeadFwdX, sit) + 0.8 * midSitTrans;
      const standHeadY = 23.8 + headBob - eat * (10.4 - lickHeadDip);
      const sitHeadY = 28.8 + sitBreath * 0.45 + hurt * 1.5 + heal * healHeadDropY;
      const headY =
        THREE.MathUtils.lerp(standHeadY, sitHeadY, sit) - 1.5 * midSitTrans;
      this.headPivot.position.set(headX, headY, 0);
      // Counter-rotate head yaw against torso twist so cat keeps eyes locked on target!
      this.headPivot.rotation.set(
        headRoll,
        -actionTwistY * 0.62 + healHeadYawOff * heal,
        -headPitch
      );

      const collarOffsetX = THREE.MathUtils.lerp(-2.7 - 1.2 * eat, -0.7, sit);
      this.collarGroup.position.set(headX + collarOffsetX, headY - 7.4 + 1.8 * eat, 0);
      this.collarGroup.rotation.z = -headPitch * 0.5 + 0.26 * sit;
      const bellSwing = this.bellSpring.step(
        Math.sin(this.walkPhase * 2) * 0.28 * speedRatio * (1 - sit) +
          turnLean * 1.1 +
          actionTwistY * 1.35 +
          throwBlend * 0.4 +
          eatHeadSway * 1.6,
        animSimDt,
        27,
        0.24
      );
      this.bellPivot.rotation.x = bellSwing;
      this.bellPivot.rotation.z =
        -Math.abs(bellSwing) * 0.35 - 0.12 * speedRatio * (1 - sit) - 0.18 * sit + 0.28 * eat;

      // Floppy ear springs: airplane ears during scratch, alert perked ears during jump prep / throw / treat licking,
      // and cozy ear brush fold on the groomed side during Healing Pack face-wash!
      const flatAmt = angry ? 1.0 : tired * (1 - eat) * (1 - heal) * 0.35;
      const perkAmt = !angry
        ? Math.max(
            isThrowing ? throwBlend * 0.45 : 0,
            jumpCrouchAmt * 0.65,
            eat * 0.32,
            heal * 0.18
          )
        : 0.0;
      const eatEarTwitch = eat > 0.3 ? Math.sin(p.eatPhase * Math.PI * 2) * 0.14 * eat : 0;
      const healEarBrushL = heal * healWashSnuggle * (gSide < 0 ? 0.62 : 0.1);
      const healEarBrushR = heal * healWashSnuggle * (gSide > 0 ? 0.62 : 0.1);
      const idleEarTwitch =
        sit > 0.6 && heal < 0.2 && Math.sin(time * 3.7 + p.id * 4.2) > 0.92
          ? Math.sin(time * 28) * 0.18 * sit
          : 0;
      this.ears[0].spring.step(
        -bob * 0.06 * (1 - sit) +
          turnLean * 0.55 -
          flatAmt * 0.75 +
          perkAmt * 0.4 +
          idleEarTwitch +
          eatEarTwitch -
          healEarBrushL,
        animSimDt,
        23,
        0.3
      );
      this.ears[1].spring.step(
        -bob * 0.06 * (1 - sit) -
          turnLean * 0.55 -
          flatAmt * 0.75 +
          perkAmt * 0.4 -
          eatEarTwitch * 0.7 -
          healEarBrushR,
        animSimDt,
        26,
        0.32
      );
      for (const ear of this.ears) {
        ear.pivot.rotation.x =
          ear.side * (0.28 + flatAmt * 0.58 - perkAmt * 0.16) +
          ear.side * ear.spring.pos * 0.35;
        ear.pivot.rotation.z =
          -0.08 - flatAmt * 0.28 + perkAmt * 0.22 + ear.spring.pos * 0.25;
      }

      // -----------------------------------------------------------------------
      // Position Articulated Forelimb (Melee Claw Scratch OR Toy-Spring Pitcher Throw!)
      // -----------------------------------------------------------------------
      let hiddenStubbyLeg: LegRig | null = null;

      if (scratchU !== null) {
        // Hide the stubby walking leg on the striking side while unfolded arm is active
        hiddenStubbyLeg = sSide > 0 ? this.legs[1] : this.legs[0];
        this.strikeArm.shoulderPivot.visible = true;

        this.strikeArm.shoulderPivot.position.set(
          9.4,
          bodyY + 3.6,
          sSide * 6.8
        );

        let shYaw = 0;
        let shPitch = 0;
        let shRoll = 0;
        let elbowYaw = 0;
        let wristYaw = 0;
        let wristRoll = 0;
        let pawEmphasis = 1.0;
        let clawScale = 1.0;

        if (scratchU < 0.14) {
          const w = scratchU / 0.14;
          const e = 1 - (1 - w) * (1 - w);
          shYaw = -sSide * (0.38 + 0.72 * e);
          shPitch = 0.64 * e;
          shRoll = -sSide * 0.52 * e;
          elbowYaw = sSide * 0.78 * e;
          wristYaw = sSide * 0.25 * e;
          wristRoll = sSide * 0.64 * e;
          pawEmphasis = 1.0 + 0.26 * e;
          clawScale = 0.55 + 0.7 * e;
        } else if (scratchU < 0.68) {
          const r = (scratchU - 0.14) / 0.54;
          const sweep = r < 0.5 ? 2 * r * r : 1 - Math.pow(-2 * r + 2, 2) / 2;

          shYaw = THREE.MathUtils.lerp(-sSide * 1.08, sSide * 0.84, sweep);
          shPitch =
            THREE.MathUtils.lerp(0.46, -0.22, sweep) +
            Math.sin(r * Math.PI) * 0.16;
          shRoll = -sSide * 0.38;
          const extCurve = Math.sin(r * Math.PI);
          elbowYaw = sSide * (0.12 + (1 - extCurve) * 0.36);
          wristYaw = sSide * (0.36 + 0.24 * sweep);
          wristRoll = sSide * 0.72;
          pawEmphasis = 1.18 + 0.22 * extCurve;
          clawScale = 1.22 + 0.18 * extCurve;
        } else {
          const rec = (scratchU - 0.68) / 0.32;
          const e = rec * rec;
          shYaw = THREE.MathUtils.lerp(sSide * 0.84, sSide * 0.2, e);
          shPitch = THREE.MathUtils.lerp(-0.22, -0.85, e);
          shRoll = THREE.MathUtils.lerp(-sSide * 0.38, 0, e);
          elbowYaw = THREE.MathUtils.lerp(sSide * 0.48, sSide * 1.35, e);
          wristYaw = sSide * 0.4 * (1 - e);
          wristRoll = sSide * 0.72 * (1 - e);
          pawEmphasis = THREE.MathUtils.lerp(1.14, 0.75, e);
          clawScale = Math.max(0.01, 1.0 - rec * 1.3);
        }

        this.strikeArm.shoulderPivot.rotation.set(shRoll, shYaw, shPitch);
        this.strikeArm.elbowPivot.rotation.set(0, elbowYaw, 0);
        const sweepProgress =
          scratchU < 0.14 ? 0 : scratchU > 0.68 ? 1 : (scratchU - 0.14) / 0.54;
        this.strikeArm.wristPivot.rotation.set(
          wristRoll * (1 - 0.55 * sweepProgress),
          wristYaw,
          0.18
        );
        this.strikeArm.wristPivot.scale.setScalar(pawEmphasis);
        this.strikeArm.clawGroup.visible = clawScale > 0.05;
        this.strikeArm.clawGroup.scale.setScalar(clawScale);
      } else if (throwU !== null) {
        // Articulated 3-Joint Toy-Spring Throw (soft mitten paw, claws retracted!)
        hiddenStubbyLeg = tSide > 0 ? this.legs[1] : this.legs[0];
        this.strikeArm.shoulderPivot.visible = true;
        this.strikeArm.clawGroup.visible = false;

        this.strikeArm.shoulderPivot.position.set(
          THREE.MathUtils.lerp(9.4, 7.6, sit),
          bodyY + 4.2 + 2.2 * sit,
          tSide * 6.6
        );

        let shYaw = 0;
        let shPitch = 0;
        let shRoll = 0;
        let elbowYaw = 0;
        let wristYaw = 0;
        let wristRoll = 0;
        let wristPitch = 0;
        let pawEmphasis = 1.0;

        if (throwU < 0.15) {
          // Phase 1: Cock throwing arm high & back beside shoulder/ear
          const w = throwU / 0.15;
          const e = 1 - (1 - w) * (1 - w);
          shYaw = -tSide * (0.35 + 0.68 * e);
          shPitch = 0.62 * e;
          shRoll = -tSide * 0.36 * e;
          elbowYaw = tSide * 0.96 * e;
          wristYaw = -tSide * 0.18 * e;
          wristRoll = tSide * 0.35 * e;
          wristPitch = 0.55 * e; // cupped upward holding the spring!
          pawEmphasis = 1.0 + 0.2 * e;
        } else if (throwU < 0.56) {
          // Phase 2: Full forward pitch extension straight past the nose + snappy wrist-flick release!
          const r = (throwU - 0.15) / 0.41;
          const pitchCurve = 1 - Math.pow(1 - r, 2.5);
          const extPeak = Math.sin(r * Math.PI);

          // Because torso twists +tSide * 0.48, shYaw around -tSide * 0.18 aims arm straight forward!
          shYaw = THREE.MathUtils.lerp(-tSide * 1.03, tSide * 0.24, pitchCurve);
          shPitch =
            THREE.MathUtils.lerp(0.62, -0.18, pitchCurve) + extPeak * 0.22;
          shRoll = THREE.MathUtils.lerp(-tSide * 0.36, -tSide * 0.12, pitchCurve);
          elbowYaw = THREE.MathUtils.lerp(
            tSide * 0.96,
            tSide * 0.1,
            Math.sin(Math.min(1, r * 1.25) * Math.PI * 0.5)
          );
          wristYaw = THREE.MathUtils.lerp(-tSide * 0.18, tSide * 0.16, pitchCurve);
          wristRoll = THREE.MathUtils.lerp(tSide * 0.35, tSide * 0.12, pitchCurve);
          // Snappy downward/forward wrist flick as the spring launches!
          wristPitch = THREE.MathUtils.lerp(0.55, -0.78, pitchCurve);
          pawEmphasis = 1.16 + 0.18 * extPeak;
        } else {
          // Phase 3: Pitcher follow-through across chest & smooth tuck
          const rec = (throwU - 0.56) / 0.44;
          const e = rec * rec;
          shYaw = THREE.MathUtils.lerp(tSide * 0.24, tSide * 0.38, e);
          shPitch = THREE.MathUtils.lerp(-0.18, -0.82, e);
          shRoll = THREE.MathUtils.lerp(-tSide * 0.12, 0, e);
          elbowYaw = THREE.MathUtils.lerp(tSide * 0.22, tSide * 1.32, e);
          wristYaw = tSide * 0.16 * (1 - e);
          wristRoll = tSide * 0.12 * (1 - e);
          wristPitch = THREE.MathUtils.lerp(-0.78, -0.2, e);
          pawEmphasis = THREE.MathUtils.lerp(1.16, 0.78, e);
        }

        this.strikeArm.shoulderPivot.rotation.set(shRoll, shYaw, shPitch);
        this.strikeArm.elbowPivot.rotation.set(0, elbowYaw, 0);
        this.strikeArm.wristPivot.rotation.set(wristRoll, wristYaw, wristPitch);
        this.strikeArm.wristPivot.scale.setScalar(pawEmphasis);
      } else if (heal > 0.08) {
        // Cozy Self-Licking Grooming Forelimb (soft mitten paw, claws retracted!):
        // Beats 0..2: hold paw neatly at muzzle height while bobbing subtly with each tongue lap
        // Beat 3: lift paw up beside ear & wipe smoothly down across the cheek!
        hiddenStubbyLeg = gSide > 0 ? this.legs[1] : this.legs[0];
        this.strikeArm.shoulderPivot.visible = true;
        this.strikeArm.clawGroup.visible = false;

        this.strikeArm.shoulderPivot.position.set(
          THREE.MathUtils.lerp(7.6, 5.6, heal),
          bodyY + 3.6 + 1.0 * sit,
          gSide * 5.9
        );

        const cycle4 = ((p.healPhase % 4) + 4) % 4;
        let shYaw = -gSide * 0.42;
        let shPitch = 0.22;
        let shRoll = -gSide * 0.18;
        let elbowYaw = gSide * 1.52;
        let elbowPitch = 0.34;
        let wristYaw = gSide * 0.36;
        let wristRoll = gSide * 0.82;
        let wristPitch = 0.14;

        if (cycle4 < 3.0) {
          // Paw-lick beats: tiny rhythmic bob toward the scooping tongue
          const u = cycle4 % 1;
          const lap = Math.sin(u * Math.PI);
          shPitch = 0.22 + 0.08 * lap;
          elbowYaw = gSide * (1.52 + 0.08 * lap);
          elbowPitch = 0.32 + 0.1 * lap;
          wristPitch = 0.12 + 0.22 * lap;
        } else {
          // Cheek & ear face-wash arc!
          const washU = cycle4 - 3.0;
          if (washU < 0.36) {
            const w = Math.sin((washU / 0.36) * Math.PI * 0.5);
            shYaw = -gSide * THREE.MathUtils.lerp(0.42, 0.54, w);
            shPitch = THREE.MathUtils.lerp(0.22, 0.68, w);
            shRoll = -gSide * THREE.MathUtils.lerp(0.18, 0.36, w);
            elbowYaw = gSide * THREE.MathUtils.lerp(1.52, 1.72, w);
            elbowPitch = THREE.MathUtils.lerp(0.34, 0.58, w);
            wristRoll = gSide * THREE.MathUtils.lerp(0.82, 1.15, w);
            wristPitch = THREE.MathUtils.lerp(0.14, -0.25, w);
          } else if (washU < 0.78) {
            const r = (washU - 0.36) / 0.42;
            const wipe = Math.sin(r * Math.PI * 0.5);
            shYaw = -gSide * THREE.MathUtils.lerp(0.54, 0.34, wipe);
            shPitch = THREE.MathUtils.lerp(0.68, 0.14, wipe);
            shRoll = -gSide * THREE.MathUtils.lerp(0.36, 0.12, wipe);
            elbowYaw = gSide * THREE.MathUtils.lerp(1.72, 1.44, wipe);
            elbowPitch = THREE.MathUtils.lerp(0.58, 0.26, wipe);
            wristRoll = gSide * THREE.MathUtils.lerp(1.15, 0.72, wipe);
            wristPitch = THREE.MathUtils.lerp(-0.25, 0.24, wipe);
          } else {
            const rec = (washU - 0.78) / 0.22;
            shYaw = -gSide * THREE.MathUtils.lerp(0.34, 0.42, rec);
            shPitch = THREE.MathUtils.lerp(0.14, 0.22, rec);
            shRoll = -gSide * THREE.MathUtils.lerp(0.12, 0.18, rec);
            elbowYaw = gSide * THREE.MathUtils.lerp(1.44, 1.52, rec);
            elbowPitch = THREE.MathUtils.lerp(0.26, 0.34, rec);
            wristRoll = gSide * THREE.MathUtils.lerp(0.72, 0.82, rec);
            wristPitch = THREE.MathUtils.lerp(0.24, 0.14, rec);
          }
        }

        // Smooth lift-in / lower-out when entering or leaving grooming
        const armBlend = THREE.MathUtils.smoothstep(heal, 0.08, 0.75);
        this.strikeArm.shoulderPivot.rotation.set(
          shRoll * armBlend,
          THREE.MathUtils.lerp(0, shYaw, armBlend),
          THREE.MathUtils.lerp(-0.85, shPitch, armBlend)
        );
        this.strikeArm.elbowPivot.rotation.set(
          0,
          elbowYaw * armBlend,
          elbowPitch * armBlend
        );
        this.strikeArm.wristPivot.rotation.set(
          wristRoll * armBlend,
          wristYaw * armBlend,
          wristPitch * armBlend
        );
        this.strikeArm.wristPivot.scale.setScalar(
          THREE.MathUtils.lerp(0.68, 0.82, armBlend)
        );
      } else {
        this.strikeArm.shoulderPivot.visible = false;
      }

      // -----------------------------------------------------------------------
      // Position Walking / Sitting / Transitioning Legs
      // -----------------------------------------------------------------------
      const walkLegScaleLen = Math.max(0.22, 1.0 - 0.72 * loaf);
      const turnShuffleAmp =
        sit * Math.min(1, Math.abs(p.currentTurnRate) * 0.24) * 1.25;

      for (const leg of this.legs) {
        if (leg === hiddenStubbyLeg) {
          leg.pivot.visible = false;
          continue;
        }
        if (loaf > 0.88 && !isScratching && !isThrowing && sit < 0.2) {
          leg.pivot.visible = false;
          continue;
        }
        leg.pivot.visible = true;
        const side = leg.baseZ < 0 ? -1 : 1;
        const ph = this.walkPhase + leg.phase;
        const stride = Math.sin(ph) * 0.62 * speedRatio * (1 - loaf) * (1 - sit);
        const lift =
          Math.max(0, Math.cos(ph)) * 2.4 * speedRatio * (1 - loaf) * (1 - sit);

        // Standing/Walking leg pose
        const actionBrace = Math.max(strikeIntensity, throwBlend * 0.75);
        const walkZ =
          (isScratching || isThrowing) && leg.front
            ? leg.baseZ * 1.22
            : leg.baseZ * (1 - 0.15 * loaf);
        const walkX =
          (isScratching || isThrowing) && leg.front
            ? leg.baseX + 1.8 * actionBrace
            : leg.baseX;
        const walkY = standBodyY - 2.6 + lift * 0.4;

        if (leg.front) {
          // Sitting front paws + realistic airborne feline front-paw tuck (ascent) -> landing reach (descent)!
          const transStep =
            midSitTrans * (side > 0 ? 1.5 : 0.65) +
            Math.max(0, Math.sin(time * 14 + leg.phase)) * turnShuffleAmp;
          const sitFrontX = 7.4;
          const sitFrontY = 12.6 + transStep;
          const sitFrontZ = leg.baseZ * 0.72;

          // Ascent: paws tucked/reaching forward; Descent: front paws extended down to absorb landing
          const riseT = clamp01((vn + 0.35) / 1.15);
          const airFrontX = THREE.MathUtils.lerp(walkX + 3.6, walkX + 2.5, riseT);
          const airFrontY = THREE.MathUtils.lerp(standBodyY - 4.0, standBodyY + 1.8, riseT);
          const airFrontRot = THREE.MathUtils.lerp(-0.52, -1.05, riseT);

          const baseX =
            THREE.MathUtils.lerp(walkX, sitFrontX, sit) +
            jumpCrouchAmt * 1.8 +
            jumpLandComp * 1.8;
          const baseY = THREE.MathUtils.lerp(walkY, sitFrontY, sit) - jumpCrouchAmt * 1.4;
          const baseZ = THREE.MathUtils.lerp(walkZ, sitFrontZ, sit);
          const baseRot =
            THREE.MathUtils.lerp(stride * groundWalkFactor, 0.08, sit) -
            0.35 * jumpCrouchAmt -
            0.22 * jumpLandComp;

          leg.pivot.position.set(
            THREE.MathUtils.lerp(baseX, airFrontX, airBlend),
            THREE.MathUtils.lerp(baseY, airFrontY, airBlend),
            baseZ
          );
          leg.pivot.rotation.set(
            0,
            0,
            THREE.MathUtils.lerp(baseRot, airFrontRot, airBlend)
          );
          leg.pivot.scale.set(
            1,
            THREE.MathUtils.lerp(
              THREE.MathUtils.lerp(walkLegScaleLen, 1.28, sit),
              1.08,
              airBlend
            ),
            1
          );
        } else {
          // Sitting hind legs + realistic explosive hind kick-back (ascent) -> forward tuck (descent)!
          const sitHindX = -4.6;
          const sitHindY = 3.3 + midSitTrans * 1.1;
          const sitHindZ = side * 6.8;

          const riseT = clamp01((vn + 0.3) / 1.1);
          const airHindX = THREE.MathUtils.lerp(walkX + 1.6, walkX - 3.2, riseT);
          const airHindY = THREE.MathUtils.lerp(standBodyY - 2.4, standBodyY - 0.8, riseT);
          const airHindRot = THREE.MathUtils.lerp(-0.28, 1.22, riseT);

          const baseX = THREE.MathUtils.lerp(walkX, sitHindX, sit) - jumpCrouchAmt * 2.2;
          const baseY = THREE.MathUtils.lerp(walkY, sitHindY, sit) - jumpCrouchAmt * 2.4;
          const baseZ = THREE.MathUtils.lerp(walkZ, sitHindZ, sit);
          const baseRot =
            THREE.MathUtils.lerp(stride * groundWalkFactor, 1.42, sit) +
            1.15 * jumpCrouchAmt;

          leg.pivot.position.set(
            THREE.MathUtils.lerp(baseX, airHindX, airBlend),
            THREE.MathUtils.lerp(baseY, airHindY, airBlend),
            baseZ
          );
          leg.pivot.rotation.set(
            side * 0.12 * sit,
            -side * 0.28 * sit,
            THREE.MathUtils.lerp(baseRot, airHindRot, airBlend)
          );
          leg.pivot.scale.set(
            1 + 0.08 * sit,
            THREE.MathUtils.lerp(
              THREE.MathUtils.lerp(walkLegScaleLen, 1.06, sit),
              1.12,
              airBlend
            ),
            1 + 0.06 * sit
          );
        }
        if (bunnyGrabbed) {
          const flail = Math.sin(time * (leg.front ? 27 : 29) + side * 1.7 + (leg.front ? 0 : 1.1));
          leg.pivot.position.set(leg.baseX, 11.2, side * (leg.front ? 6.5 : 7.0));
          leg.pivot.rotation.set(
            -1.42 + side * 0.45,
            side * 0.25 * flail,
            (leg.front ? 0.85 : 0.55) + 0.65 * flail
          );
          leg.pivot.scale.set(1, 1.05, 1);
        }
      }

      // Expressive springy Bezier tail:
      // - While moving/fighting: bouncy vertical counterbalance tail
      // - While licking a treat: happy contented tail wag!
      // - While sitting: curls gracefully low along the floor around the haunches with a lazy tip flick!
      const wagFreq = eat > 0.2 ? 5.2 : 2.3 + speedRatio * 4.2 - tired * 0.7;
      const targetSwayZ =
        Math.sin(time * wagFreq + p.id * 1.7) *
          (eat > 0.2 ? 9.0 : (5.5 + speedRatio * 3.0) * (1 - tired * 0.35)) *
          (1 - hurt) *
          (1 - jumpCrouchAmt) +
        crouchWiggle * 8.5 -
        turnLean * 18 -
        actionTwistY * 14;
      // Dynamic feline jump tail: drops low & twitches tensely during prep crouch, streams back on ascent, sweeps HIGH on descent!
      const jumpTailDeltaH =
        -11.5 * jumpCrouchAmt +
        (-11.0 * Math.max(0, vn) + 17.0 * Math.max(0, -vn)) * airBlend +
        4.5 * jumpLandComp;
      const targetTailH =
        standBodyY +
        13.5 -
        speedRatio * 5.5 -
        loaf * 8.5 -
        tired * 4.0 * (1 - eat) +
        eat * 5.5 +
        hurt * 10.5 +
        strikeIntensity * 4.5 +
        throwBlend * 3.8 +
        jumpTailDeltaH;
      this.tailSwaySpring.step(
        targetSwayZ,
        targetTailH,
        animSimDt,
        14.5,
        0.34
      );

      const swayZ = this.tailSwaySpring.x.pos;
      const tipY = Math.max(4.5, this.tailSwaySpring.y.pos);
      const bristle = Math.max(hurt, strikeIntensity * 0.45);

      // Floor-curled sitting tail control points (wraps around right/left flank based on player id)
      const curlDir = p.id === 0 ? 1 : -1;
      const idleTailFlick = Math.sin(time * 1.95 + p.id * 2.3);
      const runP0x = -13.2;
      const runP0y = standBodyY - 0.5;
      const runP0z = 0;
      const runP1x = -22.0;
      const runP1y = standBodyY - 1.8;
      const runP1z = 1.8 + swayZ * 0.32;
      const runP2x = -27.5 + bristle * 3.0;
      const runP2y = (standBodyY + tipY) * 0.5 + 3.0 + bristle * 4.0;
      const runP2z = 6.5 + swayZ * 0.72;
      const runP3x = -22.5 + bristle * 4.5 + loaf * 3.0;
      const runP3y = tipY;
      const runP3z = 10.2 + swayZ;

      const sitP0x = -9.2;
      const sitP0y = 4.2;
      const sitP0z = 0;
      const sitP1x = -16.2;
      const sitP1y = 3.5;
      const sitP1z = curlDir * (6.2 + idleTailFlick * 0.8);
      const sitP2x = -11.6;
      const sitP2y = 3.6;
      const sitP2z = curlDir * (13.8 + idleTailFlick * 1.7);
      const sitP3x = -1.8 + idleTailFlick * 1.6;
      const sitP3y = 4.5 + Math.max(0, idleTailFlick) * 1.3;
      const sitP3z = curlDir * (14.2 + idleTailFlick * 2.3);

      const tu = this.tailFur.handle.uniforms;
      tu.uTailP0.value.set(
        THREE.MathUtils.lerp(runP0x, sitP0x, sit),
        THREE.MathUtils.lerp(runP0y, sitP0y, sit),
        THREE.MathUtils.lerp(runP0z, sitP0z, sit)
      );
      tu.uTailP1.value.set(
        THREE.MathUtils.lerp(runP1x, sitP1x, sit),
        THREE.MathUtils.lerp(runP1y, sitP1y, sit),
        THREE.MathUtils.lerp(runP1z, sitP1z, sit)
      );
      tu.uTailP2.value.set(
        THREE.MathUtils.lerp(runP2x, sitP2x, sit),
        THREE.MathUtils.lerp(runP2y, sitP2y, sit),
        THREE.MathUtils.lerp(runP2z, sitP2z, sit)
      );
      tu.uTailP3.value.set(
        THREE.MathUtils.lerp(runP3x, sitP3x, sit),
        THREE.MathUtils.lerp(runP3y, sitP3y, sit),
        THREE.MathUtils.lerp(runP3z, sitP3z, sit)
      );

      // Face expressions:
      // - Eating or Self-Licking Heal: blissful happy closed ^ ^ eyes & animated wet-pink scooping tongue!
      // - Scratching: fierce slit pupils, furrowed brows, open hiss mouth with fangs
      // - Throwing toy spring: bright wide pupils, playful fang-free "o" chirp mouth!
      const happyClosedEyes = (eat > 0.35 || heal > 0.22) && hurt <= 0.06 && !angry;
      const blinking =
        (this.blinkTimer < 0 || happyClosedEyes) &&
        !angry &&
        !isThrowing &&
        jumpCrouchAmt < 0.05;
      const pupilNarrow = angry
        ? 0.48
        : isThrowing || jumpCrouchAmt > 0.1
          ? 2.08
          : 1.78;
      for (const eye of this.eyes) {
        eye.koGroup.visible = false;
        if (hurt > 0.06) {
          eye.openGroup.visible = false;
          eye.blinkMesh.visible = false;
          eye.hurtGroup.visible = true;
        } else if (blinking) {
          eye.openGroup.visible = false;
          eye.blinkMesh.visible = true;
          eye.hurtGroup.visible = false;
          // Happy eating/grooming eyes squeeze up slightly brighter & wider like joyful "^ ^" arcs
          eye.blinkMesh.scale.setScalar(happyClosedEyes ? 1.12 : 1.0);
        } else {
          eye.openGroup.visible = true;
          eye.blinkMesh.visible = false;
          eye.hurtGroup.visible = false;
          eye.pupilMesh.scale.z = pupilNarrow;
          eye.angryBrow.visible = angry;
        }
      }

      this.blepMesh.visible = false;
      const showHiss = isScratching && scratchU < 0.72 && hurt <= 0.06;
      const showChirp =
        !showHiss && isThrowing && throwU < 0.65 && hurt <= 0.06;
      const showEatLick = !showHiss && !showChirp && eat > 0.25 && hurt <= 0.06;
      const showHealLick =
        !showHiss &&
        !showChirp &&
        !showEatLick &&
        heal > 0.25 &&
        healLickActive &&
        hurt <= 0.06;
      const showLick = showEatLick || showHealLick;
      this.hissMouthGroup.visible = showHiss;
      this.chirpMouthMesh.visible = showChirp;
      this.lickMouthGroup.visible = showLick;
      this.calmMouthGroup.visible = !showHiss && !showChirp && !showLick;

      if (showLick) {
        const ext = tongueExt * (showEatLick ? eat : heal);
        if (showHealLick) {
          this.lickTongueBase.position.set(10.0 + ext * 2.5, -3.35 - ext * 0.25, gSide * (0.4 + ext * 0.7));
          this.lickTongueBase.rotation.set(0, -gSide * 0.22, -0.14 - ext * 0.24);
          const tongueScaleX = 0.34 + ext * 0.84;
          this.lickTongueBase.scale.set(tongueScaleX, 0.9, 0.88 + ext * 0.14);
        } else {
          this.lickTongueBase.position.set(10.1 + ext * 3.1, -3.45 - ext * 0.55, 0);
          this.lickTongueBase.rotation.set(0, 0, -0.22 - ext * 0.34);
          const tongueScaleX = 0.35 + ext * 0.95;
          this.lickTongueBase.scale.set(tongueScaleX, 0.95, 0.92 + ext * 0.16);
        }
        this.lickTongueTipPivot.rotation.set(0, 0, tongueTipCurl);
      }

      const airShadowScale = 1 / (1 + airHeight * 0.011);
      const airShadowOpacity = 0.92 / (1 + airHeight * 0.014);
      this.contactShadow.scale.set(
        (1.0 + 0.14 * loaf + 0.12 * strikeIntensity - 0.1 * sit) *
          look.scale *
          giant *
          airShadowScale,
        (1.0 + 0.1 * loaf + 0.06 * sit) * look.scale * giant * airShadowScale,
        1
      );
      (this.contactShadow.material as THREE.MeshBasicMaterial).opacity =
        airShadowOpacity;

      // Update Momo's 3D Roomba prop & elevate/seat the cat cleanly on its plush top deck
      this.roombaProp.update({
        beats: rmb,
        speed,
        turnLean,
        dashing: p.dashTimer > 0,
        bumpAge: p.roombaBumpAge,
        dt: animSimDt,
        time,
      });
      if (ridingRoomba) {
        this.contactShadow.scale.set(1.22 * look.scale, 1.22 * look.scale, 1);
      }

      if (activeGlbRig) {
        if (ridingRoomba) {
          const deckLift = rmb.mounted * ROOMBA_RIDE.deckHeightLocal + rmb.hopArc * 13.5;
          const deckShiftX = rmb.mounted * -2.8;
          const bumpJolt =
            p.roombaBumpAge >= 0 && p.roombaBumpAge < 0.25
              ? Math.sin((p.roombaBumpAge / 0.25) * Math.PI) * 0.09
              : 0;
          activeGlbRig.group.position.set(deckShiftX, deckLift, 0);
          activeGlbRig.group.rotation.set(
            THREE.MathUtils.clamp(turnLean, -1, 1) * 0.065 * rmb.mounted,
            0,
            bumpJolt
          );
        } else {
          activeGlbRig.group.position.set(0, 0, 0);
          activeGlbRig.group.rotation.set(0, 0, 0);
        }
        const rigSit = ridingRoomba ? rmb.mounted * 0.92 : sit;
        activeGlbRig.update({
          alive: true,
          koProgress: 0,
          speed: ridingRoomba ? 0 : speed,
          worldScale: look.scale * CAT_SCALE * giant,
          speedRatio: ridingRoomba ? 0 : speedRatio,
          sit: rigSit,
          midSitTrans: ridingRoomba ? rmb.hopArc : midSitTrans,
          sitBreath,
          loaf: ridingRoomba ? 0 : loaf,
          eat,
          eatPhase: p.eatPhase,
          heal,
          healPhase: p.healPhase,
          healSide: p.healGroomSide,
          vomit,
          vomitT: p.skillTimer,
          peeT,
          scareJolt,
          scared,
          hissT,
          yowlT,
          heaterPlaceT,
          heaterWarm,
          confused,
          rampage: rampaging
            ? {
                stand: rb.stand,
                draw: rb.draw,
                hold: rb.hold,
                raise: rb.raise,
                slam: rb.slam,
                sinceSlam: rb.sinceSlam,
                broken: rb.broken,
                roar: rb.roar,
                swingU: scratchU,
                swingSide: this.scratchSide,
              }
            : null,
          laser: lasering ? { sit: lb.sit, hold: lb.hold, click: lb.click, lookDown: laserLookDown } : null,
          hunt:
            huntAmt > 0.001
              ? {
                  stalk: huntAmt,
                  wiggle: pounce.wiggle * huntAmt,
                  leap: pounce.leap * huntAmt,
                  slap: pounce.slap * huntAmt,
                }
              : null,
          bunnyKick: bunnyActive ? { phase: p.bunnyKickPhase, t: p.bunnyKickPhaseTimer } : null,
          bunnyGrabbed: bunnyGrabbed ? { hitAge: p.bunnyKickHitAge } : null,
          hurt,
          wet,
          turnLean,
          actionTwistY,
          scratchU,
          scratchSide: this.scratchSide,
          throwU,
          throwSide: this.throwSide,
          airborne: airBlend,
          jumpCrouch: jumpCrouchAmt,
          jumpLand: jumpLandComp,
          jumpAirU:
            p.jumpPhase === 'airborne' && p.jumpAirDuration > 0
              ? clamp01(p.jumpAirElapsed / p.jumpAirDuration)
              : 0,
          jumpRise: THREE.MathUtils.clamp((p.jumpTargetZ - p.z) / 50, -1, 1),
          animSimDt,
          time,
          playerId: p.id,
        });
      }
    }

    // Mount & animate the classic white + red-cross Healing Pack backpack on the cat's back
    // (automatically vanishes cleanly on KO so the sleeping cat curls up without a bag!)
    let torsoHalfWidth = 10.6;
    if (
      activeGlbRig &&
      activeGlbRig.populateBackAnchorLocal(
        this.backAnchorPosScratch,
        this.backAnchorQuatScratch
      )
    ) {
      if (ridingRoomba) {
        this.backAnchorPosScratch
          .applyQuaternion(activeGlbRig.group.quaternion)
          .add(activeGlbRig.group.position);
        this.backAnchorQuatScratch.premultiply(activeGlbRig.group.quaternion);
      }
      this.healPack.group.position.copy(this.backAnchorPosScratch);
      this.healPack.group.quaternion.copy(this.backAnchorQuatScratch);
      torsoHalfWidth = activeGlbRig.getTorsoHalfWidthLocal();
    } else {
      this.poseRoot.updateMatrixWorld(true);
      this.plushBackAnchor.getWorldPosition(this.backAnchorPosScratch);
      this.poseRoot.worldToLocal(this.backAnchorPosScratch);
      this.plushBackAnchor.getWorldQuaternion(this.backAnchorQuatScratch);
      this.poseRoot.getWorldQuaternion(this.worldQuatScratch).invert();
      this.backAnchorQuatScratch.premultiply(this.worldQuatScratch);
      this.healPack.group.position.copy(this.backAnchorPosScratch);
      this.healPack.group.quaternion.copy(this.backAnchorQuatScratch);
    }

    const packCap = Math.max(1, p.healPackMax || cfg.tomeHealPackAmount);
    const hasHealPack = alive && p.healPackRemaining > 0.01;
    const packFill = hasHealPack ? clamp01(p.healPackRemaining / packCap) : 0;
    const supineBlend =
      bunnyActive &&
      (p.bunnyKickPhase === 'kick' ||
        p.bunnyKickPhase === 'whiff' ||
        p.bunnyKickPhase === 'launch')
        ? 1
        : 0;
    this.healPack.update({
      hasPack: hasHealPack,
      fillRatio: packFill,
      isHealing: alive && p.isHealing,
      alive,
      speedRatio,
      vz: p.vz,
      hurt,
      supineBlend,
      torsoHalfWidth,
      dt: animSimDt > 0 ? animSimDt : dt,
      time,
    });

    // Update matrices so backpack/claw-tip/throw-paw world positions and fur gravity droop are 100% current
    this.updateBuffAuras(p, catWorldY, alive, time);
    this.root.updateMatrixWorld(true);
    this.updateHealAura(heal, catWorldY, alive, time);

    // Populate live 3D world-space claw-tip positions for 4-claw scratch trail emitters!
    if (scratchU !== null && alive) {
      this.scratchInfo.active = true;
      this.scratchInfo.side = this.scratchSide;
      this.scratchInfo.progress = scratchU;
      this.scratchInfo.emittingClaws = scratchU >= 0.14 && scratchU <= 0.62;
      if (
        !activeGlbRig ||
        !activeGlbRig.populateClawTipsWorld(
          this.scratchSide,
          this.scratchInfo.clawTipsWorld
        )
      ) {
        for (let i = 0; i < 4; i++) {
          this.strikeArm.clawTipNodes[i].getWorldPosition(
            this.scratchInfo.clawTipsWorld[i]
          );
        }
      }
    } else {
      this.scratchInfo.active = false;
      this.scratchInfo.emittingClaws = false;
    }

    // Populate live 3D world-space throwing paw position so newborn springs launch straight out of the paw!
    if (throwU !== null && alive) {
      this.throwInfo.active = true;
      this.throwInfo.side = this.throwSide;
      this.throwInfo.progress = throwU;
      if (
        !activeGlbRig ||
        !activeGlbRig.populateThrowPawWorld(
          this.throwSide,
          this.throwInfo.pawWorld
        )
      ) {
        this.strikeArm.pawReleaseNode.getWorldPosition(this.throwInfo.pawWorld);
      }
    } else {
      this.throwInfo.active = false;
    }

    const gravBase = 0.95 + look.fluff * 1.15 + wet * 0.85;
    const dragX = -p.vel.x * 0.0032;
    const dragZ = -p.vel.y * 0.0032;

    for (const fp of this.furParts) {
      fp.handle.uniforms.uHurt.value = hurt;
      fp.handle.uniforms.uWet.value = wet;

      fp.mesh.getWorldQuaternion(this.worldQuatScratch);
      this.worldQuatScratch.invert();
      this.droopVecScratch
        .set(dragX, -gravBase * fp.shellFactor, dragZ)
        .applyQuaternion(this.worldQuatScratch)
        .divideScalar(baseS);
      fp.handle.uniforms.uLocalDroop.value.copy(this.droopVecScratch);
    }
  }

  private updateBuffAuras(
    p: PlayerState,
    catWorldY: number,
    alive: boolean,
    time: number
  ): void {
    const active = alive && p.activeBuff !== null && p.buffTimer > 0;
    this.buffAuraGroup.visible = active;
    if (!active) {
      this.zoomiesGroup.visible = false;
      this.shieldGroup.visible = false;
      return;
    }

    this.buffAuraGroup.position.set(0, catWorldY, 0);

    // Visual 3D duration ring around the cat's paws (sweeps smoothly from 100% -> 0% over 20s)
    const buffFrac = clamp01(
      p.buffTimer / Math.max(0.01, p.buffMaxDuration || 20)
    );
    const quantFrac = Math.round(buffFrac * 96) / 96;
    if (Math.abs(quantFrac - this.lastBuffArcFrac) > 0.005) {
      this.lastBuffArcFrac = quantFrac;
      this.buffTimerArcMesh.geometry.dispose();
      const arcAngle = Math.max(0.06, quantFrac * Math.PI * 2);
      this.buffTimerArcMesh.geometry = new THREE.RingGeometry(
        33.5,
        37.2,
        48,
        1,
        Math.PI / 2,
        arcAngle
      );
    }

    // Head-top world offset so the Fire Crown / Shield Halo tracks sitting vs standing & GLB cat heights!
    const sit = this.currentSitAmount;
    const isGlbCat =
      p.breed === 'milky' ||
      p.breed === 'maki' ||
      p.breed === 'maodie' ||
      p.breed === 'hana' ||
      p.breed === 'mocha' ||
      p.breed === 'coco' ||
      p.breed === 'pico' ||
      p.breed === 'didi' ||
      p.breed === 'yolo' ||
      p.breed === 'momo';
    const breedScale = BREEDS[p.breed].scale;
    const headFwd = isGlbCat ? 6 : 12 * (1 - sit * 0.45);
    const headTopY = isGlbCat ? 55 * breedScale : 46 + sit * 10;
    const hx = Math.cos(p.facingAngle) * headFwd;
    const hz = Math.sin(p.facingAngle) * headFwd;

    // Gentle rapid pulse warning in the final 3.5 seconds so both players anticipate expiry
    const expiring = p.buffTimer <= 3.5;
    const blink = expiring ? 0.42 + 0.58 * Math.abs(Math.sin(time * 12)) : 1.0;

    if (p.activeBuff === 'zoomies') {
      this.zoomiesGroup.visible = true;
      this.shieldGroup.visible = false;

      this.buffTimerArcMat.color.set('#ff9f1c');
      this.buffTimerArcMat.opacity = 0.88 * blink;

      // Animated blazing fire crown nestled right atop the cat's head!
      this.zoomiesHeadFlame.position.set(hx, headTopY - 2, hz);
      this.zoomiesHeadFlame.rotation.y = time * 1.6;
      const flameIntensity = 0.82 + 0.18 * buffFrac;
      this.zoomiesFlameTongues.forEach((tongue, idx) => {
        const f = time * (13 + idx * 2.1) + idx * 1.37;
        const stretchY = (0.86 + 0.24 * Math.sin(f)) * flameIntensity;
        const swayXZ = 0.92 + 0.14 * Math.cos(f * 1.2);
        tongue.scale.set(swayXZ, stretchY, swayXZ);
      });
      this.zoomiesFlameEmbers.children.forEach((em, idx) => {
        const cycle = (time * 1.85 + idx * 0.25) % 1;
        const ang = time * 3.5 + idx * 1.57;
        const rad = 2.2 + Math.sin(cycle * Math.PI) * 4.5;
        em.position.set(Math.cos(ang) * rad, 6 + cycle * 15, Math.sin(ang) * rad);
        em.scale.setScalar((1 - cycle) * 1.05);
      });

      this.zoomiesGroundRing.rotation.y = time * 4.8;
      const pulse = 1 + Math.sin(time * 11) * 0.06;
      this.zoomiesGroundRing.scale.setScalar(pulse);

      this.zoomiesRingA.rotation.z = time * 5.2;
      this.zoomiesRingB.rotation.z = -time * 6.4;
      this.zoomiesShards.rotation.y = time * 6.0;
      this.zoomiesShards.children.forEach((child, idx) => {
        child.position.y = 13 + (idx % 3) * 8 + Math.sin(time * 9 + idx * 1.4) * 3.5;
        child.rotation.y = time * 7;
      });

      const baseOpacities = [0.72, 0.85, 0.68, 0.78, 0.9, 0.94, 0.98];
      for (let i = 0; i < this.zoomiesMats.length; i++) {
        this.zoomiesMats[i].opacity = (baseOpacities[i] ?? 0.75) * blink;
      }
    } else if (p.activeBuff === 'nine-lives') {
      this.zoomiesGroup.visible = false;
      this.shieldGroup.visible = true;

      this.buffTimerArcMat.color.set('#64dfdf');
      this.buffTimerArcMat.opacity = 0.9 * blink;

      // Floating serene halo ring snugly above the cat's ears
      this.shieldHeadHalo.position.set(
        hx,
        headTopY + 4 + Math.sin(time * 4.0) * 1.8,
        hz
      );
      this.shieldHeadHalo.rotation.y = time * 2.2;
      this.shieldHeadHalo.rotation.z = Math.sin(time * 2.6) * 0.12;

      const blockFlash = clamp01(p.shieldBlockTimer / 0.28);
      const breathe = 1 + Math.sin(time * 3.4) * 0.035 + blockFlash * 0.14;
      this.shieldBubble.scale.set(1.06 * breathe, 0.94 * breathe, 1.06 * breathe);

      this.shieldBubbleMat.color.set(blockFlash > 0.1 ? '#ffffff' : '#7ce8ff');
      this.shieldBubbleMat.emissive.set(blockFlash > 0.1 ? '#ffe566' : '#0ea5e9');
      this.shieldBubbleMat.emissiveIntensity = 0.45 + blockFlash * 1.35;
      this.shieldBubbleMat.opacity = (0.28 + blockFlash * 0.34) * blink;

      this.shieldRingA.rotation.z = time * 1.9;
      this.shieldRingB.rotation.z = -time * 2.5;
      this.shieldGems.rotation.y = time * 2.4;
      this.shieldGems.children.forEach((gem, idx) => {
        gem.position.y = 22 + Math.sin(time * 3.6 + idx * 1.57) * 6.5;
        gem.rotation.y = time * 3.2;
        gem.rotation.x = time * 2.1;
      });

      const baseOpacities = [0.72, 0.65, 0.55, 0.92, 0.92];
      for (let i = 0; i < this.shieldBasicMats.length; i++) {
        this.shieldBasicMats[i].opacity =
          Math.min(1, (baseOpacities[i] ?? 0.7) + blockFlash * 0.28) * blink;
      }
    }
  }

  private updateHealAura(
    healBlend: number,
    catWorldY: number,
    alive: boolean,
    time: number
  ): void {
    const show = alive && healBlend > 0.03;
    this.healAuraGroup.visible = show;
    if (!show) return;

    this.healAuraGroup.position.set(0, catWorldY, 0);
    const pulse = 1 + Math.sin(time * 4.2) * 0.07;
    this.healGroundRing.scale.setScalar(pulse * (0.75 + 0.25 * healBlend));
    this.healGroundRingMat.opacity = (0.48 + 0.18 * Math.sin(time * 4.2)) * healBlend;

    // Emit rising healing '+' crosses directly from the worn medical backpack when visible
    const hasPackPos = this.healPack.getTopWorldPos(this.packWorldPosScratch);
    let ox = 0;
    let oy = 12;
    let oz = 0;
    if (hasPackPos) {
      this.healAuraGroup.updateMatrixWorld(true);
      this.packLocalAuraScratch.copy(this.packWorldPosScratch);
      this.healAuraGroup.worldToLocal(this.packLocalAuraScratch);
      ox = this.packLocalAuraScratch.x;
      oy = this.packLocalAuraScratch.y;
      oz = this.packLocalAuraScratch.z;
    }

    for (let i = 0; i < this.healCrosses.length; i++) {
      const entry = this.healCrosses[i];
      const cycle = (time * 0.78 + i / this.healCrosses.length) % 1;
      const ang = time * 1.5 + (i * Math.PI * 2) / this.healCrosses.length;
      const rad = hasPackPos
        ? 5.5 + cycle * 11.5
        : 22 + Math.sin(cycle * Math.PI) * 5.5;
      const y = (hasPackPos ? oy : 7) + cycle * 38;
      entry.group.position.set(
        ox + Math.cos(ang) * rad,
        y,
        oz + Math.sin(ang) * rad
      );
      entry.group.rotation.y = time * 1.8 + i;
      const env = Math.sin(cycle * Math.PI);
      entry.group.scale.setScalar((0.55 + 0.55 * env) * healBlend);
      entry.mat.opacity = env * 0.92 * healBlend;
    }
  }

  public dispose(): void {
    this.buffTimerArcMesh.geometry.dispose();
    this.healPack.dispose();
    this.roombaProp.dispose();
    for (const rig of Object.values(this.glbRigs)) {
      rig?.dispose();
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.meleeArcLine.geometry.dispose();
    this.speedArcMesh.geometry.dispose();
  }
}
