import { waterCharge } from '../bathroom';
import { canMeleeItem, TOSS_RECOVERY, TOSS_WINDUP } from '../kitchenItems';
import * as THREE from 'three';
import { getJumpableSurfaceAt } from '../arena';
import { GameEngine, JUMP_CROUCH_DURATION, JUMP_LAND_DURATION, SPRING_AIM_DELAY, throwCharge } from '../engine';
import { BREEDS, BreedLook } from '../render/cat';
import { CatBreed, DartProjectile, PlayerState, SlashEffect } from '../types';
import {
  applyBreedToFurUniforms,
  createPlushFurMaterial,
  FurPartKind,
  PlushFurMaterialHandle,
} from './furMaterial';
import { peeBeats, PITCH_DURATION, QuadrupedGlbRig, type ClimbPoseInputs, type PitchPoseInputs } from './catGlbRig';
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
import { ShieldVestProp } from './shieldVestProp';
import { MakiGlbRig } from './makiGlb';
import { MaodieGlbRig } from './maodieGlb';
import { MilkyGlbRig } from './milkyGlb';
import { MochaGlbRig } from './mochaGlb';
import { MomoGlbRig } from './momoGlb';
import { PicoGlbRig } from './picoGlb';
import { RoombaProp } from './roombaProp';
import { YoloGlbRig } from './yoloGlb';
import { getSideColor } from '../ui/players';
import { getArenaSurfaceY } from './sceneBase3d';
import { LADDER_RUNG_REACH, ladderRungLayout, TREEHOUSE } from '../treehouse';

const MAX_SHELLS = 24;
const CAT_SCALE = 1.31;
const SCRATCH_DURATION = 0.36;
const THROW_DURATION = 0.34;
/** A cat that stops stays on its feet this long (s) before sitting, so short stops don't bob it up and down */
const SIT_SETTLE_DELAY = 0.2;
/** Model-space yaw of the procedural plush cat's tucked sleeping face (its curled headPivot yaw). */
const PLUSH_KO_FACE_YAW = 1.48;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smoothstep01 = (v: number): number => {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
};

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

/** Shortest signed turn (radians) equivalent to `a`. */
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

export interface ActiveCatThrowInfo {
  active: boolean;
  /** Which paw is pitching the toy spring: -1 = Left paw, +1 = Right paw */
  side: -1 | 1;
  /** 0..1 overall throw animation progress */
  progress: number;
  /** Seated overhand throw: the spring rides the paw until the arm has come over */
  pitched: boolean;
  /** 0..1 how far a spring / snowball held in the cocked paw has been picked up (0 = empty paw) */
  holding: number;
  /** 0..1 throw charge while aiming */
  charge: number;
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
  private readonly teamHaloMesh: THREE.Mesh;
  private readonly teamHaloMat: THREE.ShaderMaterial;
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
  private readonly zoomiesArc: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly shieldArc: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private readonly raisedFur = new Spring1D();
  private readonly backMount = new THREE.Group();
  private readonly shieldVest = new ShieldVestProp();
  private readonly healPack = new HealPackProp();
  private readonly roombaProp = new RoombaProp();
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
  private lastHealWasAlly = false;
  private vomitSmooth = 0;
  private scaredSmooth = 0;
  private confusedSmooth = 0;
  private huntSmooth = 0;
  private gunBlend = 0;
  /** Wind-up of the seated throw: 0 = paws on the floor, 1 = paw drawn back behind the ear */
  private readonly aimSpring = new Spring1D();
  /** The current throw is the seated overhand one (otherwise a flick on the run) */
  private throwSeated = false;
  private lastAimCharge = 0;
  /** Way round the curled-up KO cat turns to show its face, kept continuous */
  private koTurn: number | null = null;
  /** Heading the body is drawn at: swings round to `facingAngle` instead of flipping there */
  private heading = 0;
  private headingVel = 0;
  private headingInited = false;
  private turnLeanSmooth = 0;
  private recoilSmooth = 0;
  private tossSmooth = 0;
  private actionTwistSmooth = 0;
  private actionRollSmooth = 0;
  private actionPitchSmooth = 0;
  private lungeSmooth = 0;
  /** Bunny Kick latch: the engine drops both cats to the floor at once; the bodies fall there */
  private readonly latchGlide = new THREE.Vector3();
  private readonly lastDrawnPos = new THREE.Vector3();
  private prevLatched: boolean | null = null;
  private readonly vGlide = new THREE.Vector3();
  private strikeSmooth = 0;
  private throwBlendSmooth = 0;
  private readonly rigGroupPos = new THREE.Vector3();
  private readonly rigGroupRot = new THREE.Vector3();
  private rigGroupInited = false;
  private activeGlbRig: QuadrupedGlbRig | null = null;
  /** Every player's cat by id (set by the renderer), so a cat can lick another one's actual fur. */
  public peers: readonly PlushCat3D[] = [];
  /** World units the licking cat edges toward (+) or away from (-) the cat it licks. */
  private lickShift = 0;
  /** Smoothed speed while sidling up to the cat it is about to lick (the engine glides it there). */
  private sidleSpeed = 0;
  private readonly prevSidlePos = new THREE.Vector2();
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
  private scratchIsPillow = false;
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
    pitched: false,
    holding: 0,
    charge: 0,
    pawWorld: new THREE.Vector3(),
  };

  private readonly headBobSpring = new Spring1D();
  private readonly headRollSpring = new Spring1D();
  private readonly headPitchSpring = new Spring1D();
  private readonly bellSpring = new Spring1D();
  private readonly tailSwaySpring = new Spring2D();

  private readonly worldQuatScratch = new THREE.Quaternion();
  private readonly droopVecScratch = new THREE.Vector3();
  private plushPaddleActive = false;
  private plushGunnerActive = false;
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

    const ringR = initialPlayer.radius + 7;
    const haloOuterR = ringR + 22;
    const sideColor = getSideColor(initialPlayer);
    this.teamHaloMat = this.track(
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        uniforms: {
          uColor: { value: new THREE.Color(sideColor) },
          uRingR: { value: ringR },
          uOuterR: { value: haloOuterR },
          uIsTeam: { value: initialPlayer.team !== null ? 1 : 0 },
          uTime: { value: 0 },
          uPhase: { value: initialPlayer.id * 1.37 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vLocalPos;
          void main() {
            vLocalPos = position.xy;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uRingR;
          uniform float uOuterR;
          uniform float uIsTeam;
          uniform float uTime;
          uniform float uPhase;
          varying vec2 vLocalPos;

          void main() {
            float d = length(vLocalPos);
            if (d > uOuterR) discard;

            float pulse = 0.5 + 0.5 * sin(uTime * 3.2 + uPhase);

            // 1. Soft luminous inner pool + outward glowing halo aura
            float innerT = clamp(d / max(1.0, uRingR), 0.0, 1.0);
            float innerMask = smoothstep(uRingR + 1.0, uRingR - 2.0, d);
            float innerFill = innerMask * mix(0.14, 0.34, pow(innerT, 1.6)) * mix(0.68, 1.0, uIsTeam);

            float outDist = max(0.0, d - uRingR);
            float glowSpan = mix(9.5, 17.5, uIsTeam);
            float outNorm = clamp(outDist / glowSpan, 0.0, 1.0);
            float outerGlow = pow(1.0 - outNorm, 2.25)
              * smoothstep(uRingR - 2.5, uRingR + 0.5, d)
              * mix(0.28, 0.60 + 0.10 * pulse, uIsTeam);
            // Smoothly fade to zero before the quad boundary
            outerGlow *= 1.0 - smoothstep(uOuterR - 3.0, uOuterR, d);

            vec3 col = uColor * 1.12;
            float a = clamp(innerFill + outerGlow, 0.0, 0.85);

            // 2. Crisp dark contrast backing lip around the main ring (readable on snow, wood, water)
            float rimShadow = smoothstep(5.0, 3.3, abs(d - uRingR)) * 0.62;
            vec3 darkCol = vec3(0.012, 0.018, 0.042);
            {
              float outA = rimShadow + a * (1.0 - rimShadow);
              if (outA > 0.0001) {
                col = (darkCol * rimShadow + col * a * (1.0 - rimShadow)) / outA;
              }
              a = outA;
            }

            // 3. Vivid main team ring with gently breathing bright luminous core
            float ringA = smoothstep(3.35, 2.0, abs(d - uRingR));
            float hotCore = smoothstep(1.4, 0.0, abs(d - uRingR)) * (0.40 + 0.14 * pulse);
            vec3 ringCol = mix(uColor, vec3(1.0), hotCore * 0.62);
            {
              float outA = ringA + a * (1.0 - ringA);
              if (outA > 0.0001) {
                col = (ringCol * ringA + col * a * (1.0 - ringA)) / outA;
              }
              a = outA;
            }

            if (a < 0.004) discard;
            gl_FragColor = vec4(col, a);
            #include <colorspace_fragment>
          }
        `,
      })
    );
    this.teamHaloMesh = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(haloOuterR * 2, haloOuterR * 2)),
      this.teamHaloMat
    );
    this.teamHaloMesh.rotation.x = -Math.PI / 2;
    this.teamHaloMesh.position.y = 0.16;
    this.groundGroup.add(this.teamHaloMesh);

    this.speedArcMesh = new THREE.Mesh(
      new THREE.RingGeometry(ringR - 5.5, ringR - 3.1, 32, 1, -0.1, 0.2),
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
          color: sideColor,
          toneMapped: false,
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
    // 1b. Buff timers stay outside the solid team ring, even during jumps.
    // -------------------------------------------------------------------------
    this.groundGroup.add(this.buffAuraGroup);

    // Separate rings let a team rally and a shield expire independently.
    const durationArc = (radius: number, width: number, color: string) => {
      const arc = new THREE.Mesh(
        this.track(new THREE.RingGeometry(radius, radius + width, 96, 1, Math.PI / 2)),
        this.track(new THREE.MeshBasicMaterial({
          color, toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide,
        }))
      );
      arc.rotation.x = -Math.PI / 2;
      arc.position.y = 0.62;
      this.buffAuraGroup.add(arc);
      return arc;
    };
    this.zoomiesArc = durationArc(ringR + 6, 4, '#ffa312');
    this.shieldArc = durationArc(ringR + 12, 3, '#64dfdf');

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
    this.poseRoot.add(this.backMount);
    this.backMount.add(this.shieldVest.mesh, this.healPack.group);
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

  /** World-space left & right front paw grip points while paddling a Water Park kayak. */
  public getPaddleGripWorld(outLeft: THREE.Vector3, outRight: THREE.Vector3): boolean {
    if (this.activeGlbRig && this.activeGlbRig.group.visible) {
      return this.activeGlbRig.getPaddleGripWorld(outLeft, outRight);
    }
    if (!this.plushPaddleActive || this.legs.length < 2) return false;
    // Procedural plush cat fallback: legs[0] is front-left (-Z), legs[1] is front-right (+Z)
    this.legs[0].pivot.localToWorld(outLeft.set(0, -10.5, 0));
    this.legs[1].pivot.localToWorld(outRight.set(0, -10.5, 0));
    return true;
  }

  /** World-space paw grip point while holding & firing the Water Park bow water gun. */
  public getGunGripWorld(outGrip: THREE.Vector3): boolean {
    if (this.activeGlbRig && this.activeGlbRig.group.visible) {
      return this.activeGlbRig.getGunGripWorld(outGrip);
    }
    if (!this.plushGunnerActive || this.legs.length < 2) return false;
    this.legs[1].pivot.localToWorld(outGrip.set(0, -10.0, 0));
    return true;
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

  public prepareBreed(breed: CatBreed) {
    return this.getOrCreateGlbRig(breed)?.loadState ?? 'ready';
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
    this.gunBlend = 0;
    this.aimSpring.reset();
    this.throwSeated = false;
    this.koTurn = null;
    this.headingInited = false;
    this.headingVel = 0;
    this.turnLeanSmooth = 0;
    this.recoilSmooth = 0;
    this.tossSmooth = 0;
    this.actionTwistSmooth = 0;
    this.actionRollSmooth = 0;
    this.actionPitchSmooth = 0;
    this.lungeSmooth = 0;
    this.lickShift = 0;
    this.sidleSpeed = 0;
    this.latchGlide.set(0, 0, 0);
    this.prevLatched = null;
    this.strikeSmooth = 0;
    this.throwBlendSmooth = 0;
    this.rigGroupPos.set(0, 0, 0);
    this.rigGroupRot.set(0, 0, 0);
    this.rigGroupInited = false;
    this.idleSettleTimer = 0.2;
    this.sitSpring.reset(1);
    this.koProgress = 0;
    this.hitStopFrames = 0;
    this.hitWobbleTimer = 0;
    this.prevHurtTimer = 0;
    this.prevJumpPhase = 'grounded';
    this.jumpAirSmooth = 0;
    this.scratchActive = false;
    this.scratchIsPillow = false;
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
    this.shieldVest.mesh.visible = false;
    this.healPack.group.position.y = 0;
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

  /**
   * Turn the drawn heading toward `angle` on a critically damped spring (rate `omega`), the short way
   * round but without reversing a turn already under way. Returns the heading.
   */
  private turnTo(angle: number, dt: number, omega: number): number {
    if (!this.headingInited) {
      this.heading = angle;
      this.headingVel = 0;
      this.headingInited = true;
    }
    let left = wrapAngle(angle - this.heading);
    // Near a half turn both ways are as short: keep turning the way it already goes
    if (Math.abs(left) > 2.6 && left * this.headingVel < 0) left -= Math.sign(left) * Math.PI * 2;
    // Closed-form step: exact at any frame rate
    const e = Math.exp(-omega * dt);
    const j = this.headingVel - omega * left;
    const target = this.heading + left;
    this.heading = target + (-left + j * dt) * e;
    this.headingVel = (this.headingVel - j * omega * dt) * e;
    return this.heading;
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

    const floorSurfaceY = getArenaSurfaceY(engine.arena, p.pos.x, p.pos.y);
    const furnBelowY = getJumpableSurfaceAt(engine.arena, p.pos, -6, p.z + 11);
    const shadowSurfaceY =
      p.groundZ > 0
        ? p.groundZ
        : furnBelowY > 0 && p.z >= furnBelowY - 11
          ? furnBelowY
          : floorSurfaceY;
    const wp = p.waterpark;
    const inKayak = p.hp > 0 && wp != null && wp.kayakId !== null;
    const kayak = inKayak ? engine.kayaks.find((k) => k.id === wp!.kayakId) ?? null : null;
    const isKayakDriver = inKayak && kayak !== null && wp!.seat === 'driver';
    const isKayakGunner = inKayak && kayak !== null && wp!.seat === 'gunner';
    this.plushPaddleActive = isKayakDriver;
    this.plushGunnerActive = isKayakGunner;
    const kayakBob = kayak ? Math.sin(time * 2.4 + kayak.id * 1.9) * 1.6 : 0;
    const koWaterSink =
      p.hp <= 0 && wp?.fellInWater && wp.fallSplashed
        ? Math.min(34, Math.max(0, wp.fallTimer - 0.35) * 20)
        : 0;
    const restWorldY =
      p.hp <= 0 && wp?.fellInWater
        ? p.z - koWaterSink
        : Math.max(floorSurfaceY, p.z) + kayakBob;
    const latched =
      p.bunnyGrabbedBy !== null || (p.skillActive === 'bunny-kick' && (p.bunnyKickPhase === 'kick' || p.bunnyKickPhase === 'whiff'));
    const glide = this.latchGlide;
    if (latched && this.prevLatched === false) {
      glide.copy(this.lastDrawnPos).sub(this.vGlide.set(p.pos.x, restWorldY, p.pos.y)).clampLength(0, 70);
    }
    this.prevLatched = latched;
    glide.multiplyScalar(Math.exp(-simDt * 30));
    const catWorldY = restWorldY + glide.y;
    this.lastDrawnPos.set(p.pos.x + glide.x, catWorldY, p.pos.y + glide.z);
    const airHeight = inKayak ? 0 : Math.max(0, catWorldY - shadowSurfaceY);

    this.root.position.set(this.lastDrawnPos.x, 0, this.lastDrawnPos.z);
    const inTunnel = p.tunnelState !== null;
    const sunkGone = koWaterSink >= 32;
    this.root.visible = !inTunnel && !sunkGone;
    if (inTunnel || sunkGone) {
      this.headingInited = false;
      return;
    }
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

    const alive = p.hp > 0;
    const sideColor = getSideColor(p);
    this.collarMat.color.set(sideColor);
    this.collarMat.emissive.set(sideColor);
    this.teamHaloMat.uniforms.uColor.value.set(sideColor);
    this.teamHaloMat.uniforms.uRingR.value = p.radius + 7;
    this.teamHaloMat.uniforms.uIsTeam.value = p.team !== null ? 1 : 0;
    this.teamHaloMat.uniforms.uTime.value = time;
    (this.speedArcMesh.material as THREE.MeshBasicMaterial).color.set(p.accentColor);
    (this.facingChevron.material as THREE.MeshBasicMaterial).color.set(sideColor);
    (this.meleeArcLine.material as THREE.LineBasicMaterial).color.set(sideColor);
    // Keep the direction marker clear of the outermost active timer.
    const markerOffset = p.shieldTimer > 0 ? 13 : p.zoomiesTimer > 0 ? 8 : 0;
    this.facingChevron.position.x = Math.cos(p.facingAngle) * markerOffset;
    this.facingChevron.position.z = Math.sin(p.facingAngle) * markerOffset;
    const showGroundRing = alive && !inKayak;
    this.teamHaloMesh.visible = showGroundRing;
    this.facingChevron.visible = showGroundRing;
    this.meleeArcLine.visible = showGroundRing && !engine.arena.waterpark;

    // Sidling up to a teammate to lick it: real steps first, then the head goes down
    const sidling = alive && (p.reviveTargetId !== null || (p.isHealing && p.healTargetId !== null));
    if (simDt > 1e-4) {
      const moved = Math.hypot(p.pos.x - this.prevSidlePos.x, p.pos.y - this.prevSidlePos.y) / simDt;
      // Up at once (so the head doesn't dip before the steps), easing out as it arrives
      this.sidleSpeed = sidling
        ? Math.max(Math.min(moved, 160), this.sidleSpeed * Math.exp(-simDt * 18))
        : 0;
      this.prevSidlePos.set(p.pos.x, p.pos.y);
    }
    const travelSpeed = inKayak ? 0 : Math.max(Math.hypot(p.vel.x, p.vel.y), this.sidleSpeed);
    const coasting = !!p.bath?.coasting;
    const speed = coasting ? 0 : travelSpeed;
    const catMaxSpeed = Math.max(1, engine.getPlayerStats(p).maxSpeed);
    const travelRatio = clamp01(travelSpeed / catMaxSpeed);
    const speedRatio = coasting ? 0 : travelRatio;

    if (showGroundRing) {
      this.facingChevron.rotation.y = -p.facingAngle;
      this.meleeArcLine.rotation.y = -p.facingAngle;
      this.updateMeleePreviewArc(engine.meleeRangeOf(p), (engine.meleeArcOf(p) * 180) / Math.PI);

      if (travelRatio > 0.03) {
        this.speedArcMesh.visible = true;
        const quant = Math.round(travelRatio * 36) / 36;
        if (quant !== this.lastSpeedArcRatio) {
          this.lastSpeedArcRatio = quant;
          const ringR = p.radius + 7;
          this.speedArcMesh.geometry.dispose();
          this.speedArcMesh.geometry = new THREE.RingGeometry(
            ringR - 5.5,
            ringR - 3.1,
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

    if (!coasting) this.walkPhase += animSimDt * (4.3 + speed * 0.044);
    this.wetTimer = Math.max(0, this.wetTimer - simDt);
    this.blinkTimer -= dt;
    if (this.blinkTimer < -0.13) {
      this.blinkTimer = 2.1 + Math.random() * 3.4;
    }

    const hurt = p.hurtFlashTimer > 0 ? clamp01(p.hurtFlashTimer / 0.16) : 0;
    const wetLevel = Math.max(p.bath?.wet ?? 0, p.backyard?.wet ?? 0);
    const wet = clamp01(Math.max(this.wetTimer / 1.4, wetLevel / 3));
    // Standing under a bathroom dryer stand while still damp: ears flatten, fur ruffles, eyes close.
    const drying = !!p.bath?.nearDryer && (p.bath?.wet ?? 0) > 0 && p.hp > 0;

    // Victory celebration: if this winning cat is beside the defeated sleeping cat, lie down (loaf) & lick it!
    const victoryGrooming = Boolean(
      alive &&
        engine.dramaticFinish?.isMatchWin &&
        engine.dramaticFinish.phase === 'celebrate' &&
        engine.dramaticFinish.activelyGroomingIds.includes(p.id)
    );

    // Braking "loaf" pose (or low snow-packing crouch on Snowy Backyard, or cozy lying down while victory-licking)
    const packingSnow = alive && Boolean(p.snowBackyard?.packing);
    // Vine-ladder climb: rear up onto the rungs while stepping in, cling on the way up and hand back
    // to the normal gait while hauling over the deck lip
    const climbState = alive ? (p.treehouse?.climb ?? null) : null;
    const climbLadder = climbState
      ? (engine.arena.treehouse?.ladders.find((l) => l.id === climbState.ladderId) ?? null)
      : null;
    const climbingVine = climbLadder !== null;
    let climbPose: ClimbPoseInputs | null = null;
    let climbTravelSpeed = 0;
    if (climbState && climbLadder) {
      const u = climbState.progress;
      const mountEnd = TREEHOUSE.ladderMountFrac;
      const overStart = 1 - TREEHOUSE.ladderDismountFrac;
      const fx = Math.cos(climbLadder.faceAngle);
      const fy = Math.sin(climbLadder.faceAngle);
      const rungs = ladderRungLayout(climbLadder);
      climbPose = {
        active:
          smoothstep01(u / mountEnd) *
          (1 - smoothstep01((u - overStart) / (TREEHOUSE.ladderDismountFrac * 0.6))),
        rootY: catWorldY,
        ladderDist:
          (climbLadder.hang.x + fx * LADDER_RUNG_REACH - p.pos.x) * fx +
          (climbLadder.hang.y + fy * LADDER_RUNG_REACH - p.pos.y) * fy,
        firstRungY: rungs.first,
        rungSpacing: rungs.spacing,
        topY: climbLadder.topZ,
      };
      // Walking pace of the approach and of the final scramble onto the deck (the engine moves the
      // cat directly, so its velocity reads zero)
      const leg =
        u < mountEnd
          ? Math.hypot(climbLadder.hang.x - climbState.startPos.x, climbLadder.hang.y - climbState.startPos.y) /
            (mountEnd * TREEHOUSE.ladderClimbTime)
          : u > overStart
            ? Math.hypot(climbLadder.top.x - climbLadder.hang.x, climbLadder.top.y - climbLadder.hang.y) /
              (TREEHOUSE.ladderDismountFrac * TREEHOUSE.ladderClimbTime)
            : 0;
      climbTravelSpeed = leg;
    }
    const rawLoaf = victoryGrooming
      ? 1.0
      : packingSnow
        ? 0.54
        : alive && p.currentBrakeFreq > 0.45 && speed > 14
          ? clamp01((p.currentBrakeFreq - 0.35) / 3.2) *
            (speed < catMaxSpeed * 0.55 ? 1.0 : 0.65)
          : 0;
    const loafRate = victoryGrooming ? 8 : rawLoaf > this.loafSmooth ? 14 : 8;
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
      this.scratchIsPillow = slash.kind === 'pillow';
      // Scratch overrides any finishing throw follow-through
      this.throwActive = false;
      this.throwTimer = 0;
      this.scratchTimer =
        clamp01(slash.timer / Math.max(0.01, slash.duration)) *
        (SCRATCH_DURATION * 0.54);
    }

    const isDramaticStrikeHitstop = Boolean(
      alive &&
        this.scratchActive &&
        engine.dramaticFinish?.isMatchWin &&
        engine.dramaticFinish.killerId === p.id &&
        engine.dramaticFinish.phase === 'hitstop'
    );

    const isWhiffHolding = Boolean(
      alive &&
        cloneId === undefined &&
        p.meleePhase === 'recover' &&
        !p.meleeHitDealt
    );

    if (this.scratchActive && alive) {
      const holdTime = SCRATCH_DURATION * 0.64;
      this.scratchTimer += animSimDt;
      // Sync paw strike extension to actual hit contact so slow-mo never shows the enemy flying before the paw reaches them
      if (isDramaticStrikeHitstop) {
        this.scratchTimer = Math.max(this.scratchTimer, SCRATCH_DURATION * 0.4);
      } else if (p.meleeHitDealt && this.scratchTimer < SCRATCH_DURATION * 0.34) {
        // Hit early: rush the paw through the rest of the wind-up instead of skipping it
        this.scratchTimer = Math.min(SCRATCH_DURATION * 0.34, this.scratchTimer + simDt * 3);
      } else if (isWhiffHolding && this.scratchTimer > holdTime) {
        // Whiff recovery freeze: hold the extended end-of-swipe pose until the recovery window ends
        this.scratchTimer = holdTime;
      }
      if (this.scratchTimer >= SCRATCH_DURATION) {
        this.scratchActive = false;
        this.scratchIsPillow = false;
        this.scratchTimer = 0;
      }
    } else if (!alive) {
      this.scratchActive = false;
      this.scratchIsPillow = false;
      this.scratchTimer = 0;
    }

    const scratchU = this.scratchActive
      ? clamp01(this.scratchTimer / SCRATCH_DURATION)
      : null;
    const clawScratchU = this.scratchIsPillow ? null : scratchU;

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
      if (!p.bath && !inKayak && freshDart && !this.scratchActive) {
        const fy = Math.sin(p.facingAngle);
        const fx = Math.cos(p.facingAngle);
        const rightDepth = fy * 6.2 + fx * 5.2;
        const leftDepth = fy * 6.2 - fx * 5.2;
        // Precision throws keep the same cocked paw as the aiming pose.
        if (!freshDart.precision) {
          if (!this.throwActive && Math.abs(rightDepth - leftDepth) > 4.5) {
            this.throwSide = rightDepth >= leftDepth ? 1 : -1;
          } else {
            this.throwSide = this.throwSide === 1 ? -1 : 1;
          }
        }
        this.throwActive = true;
        // Aimed and standing throws are pitched overhand from the sit; on the run it's a quick flick
        this.throwSeated =
          Boolean(this.activeGlbRig) && p.jumpPhase !== 'airborne' && (freshDart.precision || speed <= 14);
        const elapsedEst =
          freshDart.distanceTraveled / Math.max(120, cfg.dartSpeed);
        this.throwTimer = this.throwSeated
          ? Math.min(0.02, elapsedEst)
          : Math.min(THROW_DURATION * 0.45, elapsedEst + (freshDart.precision ? THROW_DURATION * 0.15 : 0));
      }
    }

    if (this.throwActive && alive && !this.scratchActive && !inKayak) {
      this.throwTimer += animSimDt;
      const interrupted = this.throwSeated && this.throwTimer > 0.16 && (speed > 14 || p.jumpPhase !== 'grounded');
      if (interrupted || this.throwTimer >= (this.throwSeated ? PITCH_DURATION : THROW_DURATION)) {
        this.throwActive = false;
        this.throwTimer = 0;
      }
    } else if (!alive || this.scratchActive || inKayak) {
      this.throwActive = false;
      this.throwTimer = 0;
    }

    // Aiming a spring or snowball: sit down and draw the paw back behind the ear, ready to throw
    const canAim = alive && !p.bath && !inKayak && !p.kitchenItem && !this.scratchActive && !this.throwActive;
    const aiming = canAim && p.springHoldTime >= SPRING_AIM_DELAY && Boolean(p.springAim);
    if (aiming && this.aimSpring.pos < 0.02) {
      // Throw with the paw on the camera's side, so the wind-up reads clearly
      const camSide = Math.cos(p.facingAngle);
      if (Math.abs(camSide) > 0.35) this.throwSide = camSide > 0 ? 1 : -1;
    }
    if (!canAim || p.jumpPhase === 'airborne') this.aimSpring.reset();
    else this.aimSpring.step(aiming ? 1 : 0, animSimDt, aiming ? 15 : 13, 1);
    const aimPose = clamp01(this.aimSpring.pos);
    // Letting go of the aim keeps the charge it had while the arm comes down
    const aimCharge = aiming ? throwCharge(p) : this.lastAimCharge;
    const pitching = this.throwActive && this.throwSeated;
    const revivingAlly = alive && p.reviveTargetId !== null;
    const finishingToss = alive && !inKayak && p.itemFollowThrough > 0 && !p.skillActive &&
      !this.scratchActive && !this.throwActive && aimPose <= 0.005 && !p.isEating && !p.isHealing && !revivingAlly &&
      p.bunnyGrabbedBy === null && p.laserHookedBy === null;
    const throwU = finishingToss
      ? 0.48 + 0.52 * (1 - p.itemFollowThrough / TOSS_RECOVERY)
      : aimPose > 0.005 ? aimPose * 0.15
      : this.throwActive && !this.scratchActive
        ? clamp01(this.throwTimer / (pitching ? PITCH_DURATION : THROW_DURATION))
        : null;
    const pitch: PitchPoseInputs | null =
      pitching && !this.scratchActive
        ? { side: this.throwSide, cock: 1, charge: this.lastAimCharge, t: this.throwTimer }
        : aimPose > 0.002
          ? { side: this.throwSide, cock: aimPose, charge: aimCharge, t: null }
          : null;
    if (aiming) this.lastAimCharge = aimCharge;
    else if (!pitching && aimPose <= 0.002) this.lastAimCharge = 0;

    // Smoothly blend into/out of treat-licking crouch pose and Healing Pack self-grooming pose
    const rawEat = alive && (p.isEating || (inKayak && Boolean(wp?.eatingFish))) ? 1 : 0;
    const eatRate = rawEat > this.eatSmooth ? 15 : 14;
    this.eatSmooth +=
      (rawEat - this.eatSmooth) * (1 - Math.exp(-animSimDt * eatRate));
    const eat = alive ? clamp01(this.eatSmooth) : 0;

    const healingAlly = alive && ((p.isHealing && p.healTargetId !== null) || revivingAlly || victoryGrooming);
    if (p.isHealing || revivingAlly || victoryGrooming) {
      this.lastHealWasAlly = victoryGrooming || revivingAlly || p.healTargetId !== null;
    }
    const rawHeal =
      alive && (p.isHealing || revivingAlly || victoryGrooming) ? 1 - THREE.MathUtils.smoothstep(this.sidleSpeed, 25, 70) : 0;
    const activeHealPhase = revivingAlly ? p.revivePhase : p.healPhase;
    const lickedId = revivingAlly
      ? p.reviveTargetId
      : victoryGrooming
        ? engine.dramaticFinish!.victimId
        : healingAlly
          ? p.healTargetId
          : null;
    const lickTarget =
      lickedId !== null
        ? (this.peers[lickedId]?.activeGlbRig?.getLickTarget(engine.players[lickedId].hp <= 0) ?? null)
        : null;
    const healRate = rawHeal > this.healSmooth ? 12 : 16;
    this.healSmooth +=
      (rawHeal - this.healSmooth) * (1 - Math.exp(-animSimDt * healRate));
    const heal = alive ? clamp01(this.healSmooth) : 0;
    const healAlly = this.lastHealWasAlly;
    const allyHeal = healAlly ? heal : 0;
    const selfHeal = healAlly ? 0 : heal;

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
      castT < SCARE_PEE.castStartle && peeT >= SCARE_PEE.poseDuration
        ? Math.sin((castT / SCARE_PEE.castStartle) * Math.PI)
        : 0;
    const pb = peeBeats(peeT);
    const startle = Math.max(pb.startle, scareJolt);

    // Hissteria: the caster's hiss clock, and the victims' daze while their controls are reversed
    const hissT = alive && p.skillActive === 'hissteria' ? p.skillTimer : -1;
    const hb = hissBeats(hissT);
    // (also: seeing stars after a laser crash or falling-prop bonk, and looking around for the vanished dot)
    const rawConfused =
      alive && (p.reversedTimer > 0 || p.laserDazeTimer > 0 || p.stunTimer > 0 || p.laserLostTimer > 0) ? 1 : 0;
    this.confusedSmooth += (rawConfused - this.confusedSmooth) * (1 - Math.exp(-animSimDt * 5));
    const confused = alive ? clamp01(this.confusedSmooth) : 0;

    // Scratcher Rampage: standing up, growing huge, holding / swinging / slamming the scratcher
    const rampaging = alive && p.skillActive === 'scratcher-rampage';
    const canCarry = alive && !p.skillActive && p.bunnyGrabbedBy === null && p.laserHookedBy === null &&
      !p.isHealing && !revivingAlly && !p.isEating && throwU === null;
    const gunRequested = canCarry && !p.kitchenItem && scratchU === null &&
      !!p.bath && (p.springHoldTime > 0 || p.bath.recoil > 0);
    if (!alive || p.skillActive || p.bunnyGrabbedBy !== null || p.laserHookedBy !== null || p.kitchenItem) {
      this.gunBlend = 0;
    } else if (gunRequested) {
      this.gunBlend = Math.min(1, this.gunBlend + animSimDt / 0.14);
    } else {
      const lowerDur = scratchU !== null || p.isHealing || revivingAlly || p.isEating ? 0.08 : 0.22;
      this.gunBlend = Math.max(0, this.gunBlend - animSimDt / lowerDur);
    }
    const gunStand = THREE.MathUtils.smoothstep(this.gunBlend, 0, 1);
    const gunHold = THREE.MathUtils.smoothstep(this.gunBlend, 0.15, 0.85);
    const gun = gunStand > 0.001
      ? {kind:'gun' as const, state:'held' as const, age:1, variant:undefined} : null;
    const readyAge = p.bath?.powerReadyAt == null ? 0 : engine.simTime - p.bath.powerReadyAt;
    const carried = canCarry && ((p.kitchenItem && canMeleeItem(p.kitchenItem.kind)) || scratchU === null)
      ? p.kitchenItem ?? gun
      : gun;
    const carryActive = Boolean(p.kitchenItem) || gunRequested;
    const carryRise = finishingToss
      ? THREE.MathUtils.smoothstep(p.itemFollowThrough, 0, TOSS_RECOVERY)
      : carried?.kind === 'gun' ? gunStand
      : carried?.state === 'held' ? THREE.MathUtils.smoothstep(carried.age, 0, 0.16) : 1;
    const carryHold = carried?.kind === 'gun' ? gunHold : carried ? carryRise : 0;
    // The jet's kick comes up over a couple of frames, then dies away with the recoil timer
    const recoil = p.bath?.recoil ?? 0;
    this.recoilSmooth =
      recoil > this.recoilSmooth ? this.recoilSmooth + (recoil - this.recoilSmooth) * (1 - Math.exp(-animSimDt * 45)) : recoil;
    // Aiming draws the item back part of the way; the wind-up carries on from there
    if (finishingToss) this.tossSmooth = 1;
    else if (carried?.state === 'windup') {
      const left = Math.max(1e-3, TOSS_WINDUP - carried.age + animSimDt);
      this.tossSmooth += (1 - this.tossSmooth) * clamp01(animSimDt / left);
    } else {
      const held = p.springHoldTime >= SPRING_AIM_DELAY ? 0.26 : 0;
      this.tossSmooth += (held - this.tossSmooth) * (1 - Math.exp(-animSimDt * 14));
    }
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
    const isMoving = coasting || speed > 14 || p.currentMoveFreq > 0.3 || climbingVine;
    const isJumping = p.jumpPhase !== 'grounded';
    if (p.isHealing && !healingAlly) {
      this.idleSettleTimer = 1;
    } else if (
      healingAlly || isMoving || loaf > 0.15 || eat > 0.08 || isJumping || (vomit > 0.05 && !vomitSeated) || pb.squat > 0.05 || startle > 0.05 || hissT >= 0 ||
      yowlT >= 0 || heaterPlaceT >= 0 || rampaging || carryActive || bunnyActive || bunnyGrabbed || ridingRoomba || huntAmt > 0.05 ||
      this.scratchActive || (this.throwActive && !pitching) || finishingToss
    ) {
      this.idleSettleTimer = 0;
    } else {
      this.idleSettleTimer = Math.min(1, this.idleSettleTimer + animSimDt);
    }
    const wantsToSit =
      alive &&
      (inKayak ||
        (p.isHealing && !healingAlly) ||
        vomitSeated ||
        (lasering && lb.sit > 0.05) ||
        (!isMoving &&
          !healingAlly &&
          !isJumping &&
          loaf <= 0.15 &&
          eat <= 0.08 &&
          vomit <= 0.05 &&
          pb.squat <= 0.05 &&
          startle <= 0.05 &&
          hissT < 0 &&
          yowlT < 0 &&
          heaterPlaceT < 0 &&
          !rampaging && !carryActive &&
          !lasering &&
          huntAmt <= 0.05 &&
          !bunnyActive &&
          !bunnyGrabbed &&
          this.idleSettleTimer >= SIT_SETTLE_DELAY) ||
        (aiming && !isJumping) ||
        (pitching && !isMoving && !isJumping)) &&
      !this.scratchActive &&
      (!this.throwActive || pitching) &&
      !finishingToss;

    // Critically damped, so the haunches ease onto the floor and off it instead of stopping dead:
    // a quick push-off when starting to move, an unhurried settle when sitting down
    if (wantsToSit) {
      this.sitSpring.step(1, animSimDt, aiming || pitching ? 15 : 10, 1);
    } else {
      this.sitSpring.step(0, animSimDt, 18, 1);
    }
    const rawSit = alive ? clamp01(this.sitSpring.pos) : 0;

    const isScratching = clawScratchU !== null;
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
    const hitSquashY = squashY;
    const hitSquashXZ = squashXZ;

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
      this.koProgress = Math.min(1, this.koProgress + simDt * 1.9);
      const k = this.koProgress;
      const ease = k * k * (3 - 2 * k);
      const wakeStir = p.reviveProgress > 0.55 ? (p.reviveProgress - 0.55) / 0.45 : 0;
      const sleepBreath = Math.sin(time * (2.0 + wakeStir * 3.4) + p.id * 1.9);
      const breathAmt = (sleepBreath * 0.5 + 0.5) * ease * (1 + wakeStir * 0.45);

      const koLunge = this.lungeSmooth * baseS;
      this.poseRoot.position.set(
        jitterX + Math.cos(this.heading) * koLunge,
        catWorldY,
        jitterZ + Math.sin(this.heading) * koLunge
      );
      const koWaterRoll =
        wp?.fellInWater && !wp.fallSplashed ? Math.min(Math.PI * 0.85, wp.fallTimer * 4.5) : 0;
      // Turn the whole curled circle so the sleeping face looks out toward the camera (+Z),
      // easing over from wherever the cat was facing as it curls up.
      let koYaw = -p.facingAngle;
      if (!wp?.fellInWater) {
        const faceYaw = activeGlbRig ? activeGlbRig.getKoFaceYaw() : PLUSH_KO_FACE_YAW;
        if (faceYaw !== null) {
          const toCamYaw = -Math.PI / 2 - faceYaw;
          // The face direction keeps changing while the body curls up: follow it the same way round
          // instead of flipping to the other side when the shorter way changes
          const raw = wrapAngle(toCamYaw - koYaw);
          this.koTurn = this.koTurn === null ? raw : this.koTurn + wrapAngle(raw - this.koTurn);
          koYaw += this.koTurn * ease;
        }
      }
      this.poseRoot.rotation.set(koWaterRoll, this.actionTwistSmooth - this.turnTo(-koYaw, animSimDt, 26), koWaterRoll * 0.4);
      this.poseRoot.scale.set(
        baseS * squashXZ,
        baseS * squashY,
        baseS * squashXZ
      );

      const koDecay = 1 - Math.exp(-animSimDt * 14);
      this.actionTwistSmooth *= 1 - koDecay;
      this.actionRollSmooth *= 1 - koDecay;
      this.actionPitchSmooth *= 1 - koDecay;
      this.lungeSmooth *= 1 - koDecay;
      this.strikeSmooth *= 1 - koDecay;
      this.throwBlendSmooth *= 1 - koDecay;
      this.rigGroupPos.multiplyScalar(1 - koDecay);
      this.rigGroupRot.multiplyScalar(1 - koDecay);

      if (activeGlbRig) {
        this.roombaProp.root.visible = false;
        activeGlbRig.group.position.copy(this.rigGroupPos);
        activeGlbRig.group.rotation.set(this.rigGroupRot.x, this.rigGroupRot.y, this.rigGroupRot.z);
        // Each lick rocks the sleeper a touch
        const lickerPhase =
          p.revivedById !== null
            ? engine.players[p.revivedById]?.revivePhase
            : engine.dramaticFinish?.victimId === p.id && engine.dramaticFinish.activelyGroomingIds.length > 0
              ? engine.players[engine.dramaticFinish.activelyGroomingIds[0]]?.healPhase
              : undefined;
        activeGlbRig.update({
          alive: false,
          koProgress: k,
          lickedNudge:
            lickerPhase === undefined ? 0 : Math.max(0, Math.sin(((lickerPhase % 1) * Math.PI) / 0.58)),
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
          healAlly: false,
          hurt,
          wind: drying,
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

      // Procedural plush cat: curled donut sleeping circle with chin resting on tucked front paws
      this.bodyGroup.position.set(-1.6 * ease, 8.0 + 0.35 * breathAmt, 1.8 * ease);
      this.bodyGroup.rotation.set(-0.12 * ease, 0.56 * ease, -0.02 * ease);
      this.bodyGroup.scale.set(
        0.94,
        0.84 + 0.045 * breathAmt,
        1.15 + 0.03 * breathAmt
      );

      this.headPivot.position.set(
        THREE.MathUtils.lerp(12.2, 7.6, ease),
        THREE.MathUtils.lerp(18.5, 7.6 + 0.22 * breathAmt, ease),
        -7.8 * ease
      );
      this.headPivot.rotation.set(-0.14 * ease, 1.48 * ease, -0.18 * ease);
      this.collarGroup.position.set(
        THREE.MathUtils.lerp(8.8, 5.8, ease),
        THREE.MathUtils.lerp(16.0, 7.5, ease),
        -4.8 * ease
      );
      this.collarGroup.rotation.set(-0.1 * ease, 1.08 * ease, 0);

      // Front paws tucked under the curled chin; hind paws tucked snugly into the haunches
      this.legs.forEach((leg) => {
        leg.pivot.visible = true;
        const side = leg.baseZ < 0 ? -1 : 1;
        if (leg.front) {
          leg.pivot.position.set(
            THREE.MathUtils.lerp(leg.baseX, 8.2 - side * 2.2, ease),
            THREE.MathUtils.lerp(4.2, 2.5, ease),
            THREE.MathUtils.lerp(leg.baseZ, -8.8 + side * 1.4, ease)
          );
          leg.pivot.rotation.set(0, 1.35 * ease, 1.28 * ease);
          leg.pivot.scale.setScalar(1 - 0.1 * ease);
        } else {
          leg.pivot.position.set(
            leg.baseX * (1 - 0.34 * ease),
            THREE.MathUtils.lerp(4.2, 2.8, ease),
            leg.baseZ * (1 - 0.35 * ease)
          );
          leg.pivot.rotation.set(-side * 0.45 * ease, 0, 1.2 * ease);
          leg.pivot.scale.setScalar(1 - 0.16 * ease);
        }
      });

      // Wrap fluffy tail all the way around the curled donut (-Z) to meet the front paws & chin
      const tu = this.tailFur.handle.uniforms;
      tu.uTailP0.value.set(-11, 5.2, -0.8);
      tu.uTailP1.value.set(-12.5, 3.2, -13.5 * ease);
      tu.uTailP2.value.set(-1.0 * ease, 2.8, -16.5 * ease);
      tu.uTailP3.value.set(
        7.8 * ease,
        3.2 + 0.2 * breathAmt,
        (-13.2 + 0.4 * sleepBreath) * ease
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

      // Gently drifting pastel "Z z z" bubbles rising above the sleeping cat (hidden once splashed underwater)
      this.koHaloGroup.visible = ease > 0.25 && !wp?.fellInWater;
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

      // Cozy round contact shadow beneath the curled sleeping circle (hidden over water)
      this.contactShadow.scale.set(1.12 * look.scale, 1.12 * look.scale, 1);
      (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = wp?.fellInWater ? 0 : 0.9;
    } else {
      this.koProgress = 0;
      this.koTurn = null;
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
      let targetActionTwistY = 0;
      let targetActionRollX = 0;
      let targetActionPitchZ = 0;
      let targetLungeForward = 0;
      let targetStrikeIntensity = 0;
      let targetThrowBlend = 0;

      const sSide = this.scratchSide; // +1 = Right paw (+Z), -1 = Left paw (-Z)
      const tSide = this.throwSide;

      if (clawScratchU !== null) {
        if (clawScratchU < 0.14) {
          // Phase 1: Snappy wind-up / Coil back & rear up on hind paws
          const w = clawScratchU / 0.14;
          const easeW = 1 - (1 - w) * (1 - w);
          targetActionTwistY = -sSide * 0.44 * easeW;
          targetActionRollX = -sSide * 0.18 * easeW;
          targetActionPitchZ = 0.25 * easeW;
          targetLungeForward = -2.4 * easeW;
          targetStrikeIntensity = easeW * 0.55;
        } else if (clawScratchU < 0.62) {
          // Phase 2: Explosive forward lunge + violent shoulder whip & claw rake!
          const r = (clawScratchU - 0.14) / 0.48;
          const whip = 1 - Math.pow(1 - r, 2.6);
          targetActionTwistY = THREE.MathUtils.lerp(-sSide * 0.44, sSide * 0.56, whip);
          targetActionRollX = THREE.MathUtils.lerp(-sSide * 0.18, sSide * 0.22, whip);
          targetActionPitchZ = THREE.MathUtils.lerp(0.25, -0.18, whip);
          targetLungeForward = THREE.MathUtils.lerp(-2.4, 7.4, Math.sin(r * Math.PI * 0.82));
          targetStrikeIntensity = 1.0;
        } else {
          // Phase 3: Follow-through & smooth recovery
          const rec = (clawScratchU - 0.62) / 0.38;
          const easeOut = 1 - rec * rec;
          const phase2EndLunge = THREE.MathUtils.lerp(-2.4, 7.4, Math.sin(Math.PI * 0.82));
          targetActionTwistY = sSide * 0.56 * easeOut;
          targetActionRollX = sSide * 0.22 * easeOut;
          targetActionPitchZ = -0.18 * easeOut;
          targetLungeForward = phase2EndLunge * easeOut;
          targetStrikeIntensity = easeOut;
        }
      } else if (throwU !== null && !pitch) {
        // Athletic 3-phase pitcher throw for the coiled Toy Spring!
        if (throwU < 0.15) {
          // Phase 1: Quick pitcher wind-up coil
          const w = throwU / 0.15;
          const easeW = Math.sin(w * Math.PI * 0.5);
          targetActionTwistY = -tSide * 0.42 * easeW;
          targetActionRollX = -tSide * 0.14 * easeW;
          targetActionPitchZ = 0.22 * easeW;
          targetLungeForward = -2.0 * easeW;
          targetThrowBlend = easeW;
        } else if (throwU < 0.56) {
          // Phase 2: Forward chest drive & overhand/three-quarter spring fling!
          const r = (throwU - 0.15) / 0.41;
          const whip = 1 - Math.pow(1 - r, 2.8);
          targetActionTwistY = THREE.MathUtils.lerp(-tSide * 0.42, tSide * 0.48, whip);
          targetActionRollX = THREE.MathUtils.lerp(-tSide * 0.14, tSide * 0.18, whip);
          targetActionPitchZ = THREE.MathUtils.lerp(0.22, -0.17, whip);
          targetLungeForward = THREE.MathUtils.lerp(-2.0, 6.2, Math.sin(r * Math.PI * 0.84));
          targetThrowBlend = 1.0;
        } else {
          // Phase 3: Pitcher follow-through & smooth settle back to walk or sit
          const rec = (throwU - 0.56) / 0.44;
          const easeOut = Math.cos(rec * Math.PI * 0.5);
          const phase2EndLunge = THREE.MathUtils.lerp(-2.0, 6.2, Math.sin(Math.PI * 0.84));
          targetActionTwistY = tSide * 0.48 * easeOut;
          targetActionRollX = tSide * 0.18 * easeOut;
          targetActionPitchZ = -0.17 * easeOut;
          targetLungeForward = phase2EndLunge * easeOut;
          targetThrowBlend = easeOut;
        }
      }

      // Smooth torso dynamics so entering, cancelling, or interrupting any action never snaps poseRoot
      const actActive = clawScratchU !== null || throwU !== null;
      const actAlpha = isDramaticStrikeHitstop
        ? 1
        : 1 - Math.exp(-animSimDt * (actActive ? 26 : 16));
      this.actionTwistSmooth += (targetActionTwistY - this.actionTwistSmooth) * actAlpha;
      this.actionRollSmooth += (targetActionRollX - this.actionRollSmooth) * actAlpha;
      this.actionPitchSmooth += (targetActionPitchZ - this.actionPitchSmooth) * actAlpha;
      this.lungeSmooth += (targetLungeForward - this.lungeSmooth) * actAlpha;
      this.strikeSmooth += (targetStrikeIntensity - this.strikeSmooth) * actAlpha;
      this.throwBlendSmooth += (targetThrowBlend - this.throwBlendSmooth) * actAlpha;

      const actionTwistY = this.actionTwistSmooth;
      const actionRollX = this.actionRollSmooth;
      const actionPitchZ = this.actionPitchSmooth;
      const lungeForward = this.lungeSmooth;
      const strikeIntensity = this.strikeSmooth;
      const throwBlend = this.throwBlendSmooth;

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
        if (healAlly) {
          // Affectionate teammate-licking laps: leans forward on all four paws and strokes upward
          const u = ((activeHealPhase % 1) + 1) % 1;
          healLickActive = true;
          healHeadYawOff = 0;
          healHeadRollOff = Math.sin(activeHealPhase * Math.PI * 0.5) * 0.13;
          if (u < 0.46) {
            const e = Math.sin((u / 0.46) * Math.PI * 0.5);
            tongueExt = e;
            tongueTipCurl = -0.22 * e;
            healHeadPitchOff = 0.14 + 0.18 * e;
            healHeadDropY = -1.6 - 1.1 * e;
            healHeadFwdX = 1.6 + 1.4 * e;
          } else if (u < 0.84) {
            const r = (u - 0.46) / 0.38;
            const scoop = Math.sin(r * Math.PI);
            tongueExt = Math.max(0, 1 - r * 1.15);
            tongueTipCurl =
              THREE.MathUtils.lerp(-0.22, 0.85, Math.min(1, r * 1.3)) + 0.2 * scoop;
            healHeadPitchOff = THREE.MathUtils.lerp(0.32, -0.06, r);
            healHeadDropY = THREE.MathUtils.lerp(-2.7, 0.35, r);
            healHeadFwdX = THREE.MathUtils.lerp(3.0, 0.9, r);
          } else {
            const s = (u - 0.84) / 0.16;
            tongueTipCurl = 0.12 * (1 - s);
            healHeadPitchOff = THREE.MathUtils.lerp(-0.06, 0.14, s);
            healHeadDropY = THREE.MathUtils.lerp(0.35, -1.6, s);
            healHeadFwdX = THREE.MathUtils.lerp(0.9, 1.6, s);
          }
        } else {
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
      }
      const eatHeadSway = Math.sin(p.eatPhase * Math.PI) * 0.08 * eat;

      // Swing the body round to the new heading (quicker into an attack), leaning into the turn
      const heading = this.turnTo(p.facingAngle, animSimDt, inKayak ? 60 : isScratching || isThrowing ? 34 : 24);
      const leanTarget = inKayak
        ? 0
        : THREE.MathUtils.clamp(p.currentTurnRate * 0.048 + this.headingVel * 0.05, -0.8, 0.8);
      this.turnLeanSmooth += (leanTarget - this.turnLeanSmooth) * (1 - Math.exp(-animSimDt * 20));
      const fx = Math.cos(heading);
      const fy = Math.sin(heading);
      // Scaredy Pee: jump out of his fur (hop + puff), and a nervous shiver for the whole aura
      // Zoomies Yowl: puffs up like a furious furry bowling ball and pops on the rally climax
      // Match Victory Spotlight: nearby winning cats lie down & lick the sleeping defeated cat;
      // distant winning cats do a joyful celebratory hop & sway!
      const isGroomingPartner = Boolean(
        engine.dramaticFinish?.isMatchWin &&
          engine.dramaticFinish.phase === 'celebrate' &&
          engine.dramaticFinish.groomingWinnerIds.includes(p.id)
      );
      const isMatchChampionHop = Boolean(
        !isGroomingPartner &&
          engine.dramaticFinish?.isMatchWin &&
          engine.dramaticFinish.phase === 'celebrate' &&
          (engine.isTeamMode() ? p.team === engine.dramaticFinish.winnerTeam : p.id === engine.dramaticFinish.winnerId)
      );
      const champTime = isMatchChampionHop ? Math.max(0, engine.dramaticFinish!.elapsed - 1.25) : 0;
      const champSin = isMatchChampionHop ? Math.sin(champTime * Math.PI * 2.85 + p.id * 0.65) : 0;
      const champHop = isMatchChampionHop ? Math.abs(champSin) * 20 * baseS : 0;
      const champStretch = isMatchChampionHop ? Math.abs(champSin) * 0.12 - 0.04 : 0;
      const champRoll = isMatchChampionHop ? Math.sin(champTime * Math.PI * 2.85 + p.id * 0.65) * 0.14 : 0;

      const scareHop =
        startle * startle * 9 * baseS + hb.puff * 2.5 * baseS + yb.rallyBurst * 5.5 * baseS + champHop;
      const puff =
        1 + 0.12 * startle + 0.03 * scared + 0.14 * hb.puff + 0.14 * yb.puff + 0.09 * yb.rallyBurst;
      const shiver =
        Math.sin(time * 43 + p.id * 1.7) * (0.45 * scared + 0.7 * pb.squat) +
        yb.warble * 0.55;
      // Edge a little closer or back off when leaning alone can't put the muzzle on the licked fur
      if (lickTarget && activeGlbRig) {
        this.lickShift = THREE.MathUtils.clamp(
          this.lickShift + activeGlbRig.getLickMiss() * (1 - Math.exp(-animSimDt * 7)),
          -20,
          14
        );
      } else {
        this.lickShift *= Math.exp(-animSimDt * 9);
      }
      const forward = lungeForward * baseS + this.lickShift;
      this.poseRoot.position.set(
        jitterX + fx * forward - fy * shiver,
        catWorldY + scareHop,
        jitterZ + fy * forward + fx * shiver
      );
      this.poseRoot.rotation.set(champRoll * 0.45, -heading + actionTwistY, champRoll);
      this.poseRoot.scale.set(
        baseS * squashXZ * puff * (1 - champStretch * 0.45),
        baseS * squashY * (puff + 0.05 * startle) * (1 + champStretch),
        baseS * squashXZ * puff * (1 - champStretch * 0.45)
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
        THREE.MathUtils.lerp(-1.0 + 1.4 * eat + 1.5 * allyHeal, -2.2, sit) - 2.6 * jumpCrouchAmt;
      const sitSpinePitch = 0.8 * sit - 0.11 * midSitTrans;
      const eatSpinePitch = -0.26 * eat + lickHeadDip * 0.025 * eat - 0.11 * allyHeal;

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
      const turnLean = this.turnLeanSmooth;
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
        11.4 + 2.6 * strikeIntensity + 2.1 * throwBlend - 2.2 * loaf + eat * (3.4 + lickHeadFwd) + allyHeal * (2.6 + healHeadFwdX);
      const headX =
        THREE.MathUtils.lerp(standHeadX, 5.8 + selfHeal * healHeadFwdX, sit) + 0.8 * midSitTrans;
      const standHeadY = 23.8 + headBob - eat * (10.4 - lickHeadDip) + allyHeal * healHeadDropY;
      const sitHeadY = 28.8 + sitBreath * 0.45 + hurt * 1.5 + selfHeal * healHeadDropY;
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
      const flatAmt = angry || drying ? 1.0 : tired * (1 - eat) * (1 - heal) * 0.35;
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

      if (clawScratchU !== null) {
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

        if (clawScratchU < 0.14) {
          const w = clawScratchU / 0.14;
          const e = 1 - (1 - w) * (1 - w);
          shYaw = -sSide * (0.38 + 0.72 * e);
          shPitch = 0.64 * e;
          shRoll = -sSide * 0.52 * e;
          elbowYaw = sSide * 0.78 * e;
          wristYaw = sSide * 0.25 * e;
          wristRoll = sSide * 0.64 * e;
          pawEmphasis = 1.0 + 0.26 * e;
          clawScale = 0.55 + 0.7 * e;
        } else if (clawScratchU < 0.68) {
          const r = (clawScratchU - 0.14) / 0.54;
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
          const rec = (clawScratchU - 0.68) / 0.32;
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
          clawScratchU < 0.14 ? 0 : clawScratchU > 0.68 ? 1 : (clawScratchU - 0.14) / 0.54;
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
      } else if (selfHeal > 0.08) {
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
          if (isKayakDriver && kayak) {
            // Procedural plush fallback: raise both front paws forward gripping the double-bladed paddle!
            const pph = kayak.paddlePhase;
            let pTilt = Math.sin(time * 2.0 + p.id) * 0.05;
            let pSweep = 0;
            if (kayak.paddleMode === 'forward' || kayak.paddleMode === 'reverse') {
              pTilt = -Math.sin(pph) * 0.65;
              pSweep = Math.cos(pph) * 0.55;
            } else if (kayak.paddleMode === 'turn-left') {
              pTilt = -(0.48 + 0.24 * Math.sin(pph));
              pSweep = Math.cos(pph) * 0.55;
            } else if (kayak.paddleMode === 'turn-right') {
              pTilt = 0.48 + 0.24 * Math.sin(pph);
              pSweep = -Math.cos(pph) * 0.55;
            }
            const halfSpan = 8.4;
            const pawX = 13.5 + side * halfSpan * Math.cos(pTilt) * Math.sin(pSweep);
            const pawY = 17.5 + side * halfSpan * Math.sin(pTilt);
            const pawZ = side * halfSpan * Math.cos(pTilt) * Math.cos(pSweep);
            leg.pivot.position.set(pawX - 5.5, pawY + 6.5, pawZ * 0.85);
            leg.pivot.rotation.set(0, 0, -1.05 + side * pTilt * 0.45);
            leg.pivot.scale.set(1, 1.15, 1);
            continue;
          }
          if (isKayakGunner && kayak) {
            // Procedural plush fallback: hold bow water gun with both front paws (rear trigger + front pump)!
            const rec = clamp01(kayak.gunRecoil / 0.24);
            const kick = rec * rec;
            const isFront = side < 0;
            leg.pivot.position.set(
              (isFront ? 13.5 : 9.5) - kick * 4.2,
              (isFront ? 22.0 : 20.5) + kick * 1.4,
              side * 3.5
            );
            leg.pivot.rotation.set(0, 0, -1.18 + kick * 0.24);
            leg.pivot.scale.set(1, 1.18, 1);
            continue;
          }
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
      const happyClosedEyes = drying || (eat > 0.35 || heal > 0.22) && hurt <= 0.06 && !angry;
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
      const showHiss = isScratching && clawScratchU !== null && clawScratchU < 0.72 && hurt <= 0.06;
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
        if (showHealLick && !healAlly) {
          this.lickTongueBase.position.set(10.0 + ext * 2.5, -3.35 - ext * 0.25, gSide * (0.4 + ext * 0.7));
          this.lickTongueBase.rotation.set(0, -gSide * 0.22, -0.14 - ext * 0.24);
          const tongueScaleX = 0.34 + ext * 0.84;
          this.lickTongueBase.scale.set(tongueScaleX, 0.9, 0.88 + ext * 0.14);
        } else if (showHealLick) {
          this.lickTongueBase.position.set(10.2 + ext * 3.0, -3.15 - ext * 0.2, 0);
          this.lickTongueBase.rotation.set(0, 0, -0.08 - ext * 0.22);
          const tongueScaleX = 0.35 + ext * 0.95;
          this.lickTongueBase.scale.set(tongueScaleX, 0.92, 0.9 + ext * 0.16);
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
      (this.contactShadow.material as THREE.MeshBasicMaterial).opacity = inKayak
        ? 0
        : airShadowOpacity;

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
        let rigTx = 0;
        let rigTy = 0;
        let rigTz = 0;
        let rigRx = 0;
        let rigRy = 0;
        let rigRz = 0;
        if (ridingRoomba) {
          const deckLift = rmb.mounted * ROOMBA_RIDE.deckHeightLocal + rmb.hopArc * 13.5;
          // Center the seated Momo rig (haunches behind the root, paws just ahead) on the deck.
          const deckShiftX = rmb.mounted * 7.4;
          const bumpJolt =
            p.roombaBumpAge >= 0 && p.roombaBumpAge < 0.25
              ? Math.sin((p.roombaBumpAge / 0.25) * Math.PI) * 0.09
              : 0;
          rigTx = deckShiftX;
          rigTy = deckLift;
          rigRx = THREE.MathUtils.clamp(turnLean, -1, 1) * 0.065 * rmb.mounted;
          rigRz = bumpJolt;
        } else if (packingSnow && p.snowBackyard) {
          const ph = p.snowBackyard.packPhase;
          rigTy = -1.4 + Math.abs(Math.sin(ph)) * 1.2;
          rigRx = Math.sin(ph * 0.5) * 0.07;
          rigRz = -0.12 + Math.sin(ph) * 0.075;
        } else if (p.snowBackyard?.chilled) {
          // Subtle chilly shiver when taking snow cold damage
          rigTz = Math.sin(time * 48 + p.id * 2.1) * 0.65;
          rigRz = Math.sin(time * 38 + p.id) * 0.025;
        } else if (inKayak && kayak) {
          // Sit upright cleanly inside the kayak cockpit so shoulders, arms & paws gripping the paddle
          // rise clearly above the cockpit coaming rim; driver sits snugly back for wide arm room,
          // gunner leans forward right behind the bow water gun!
          rigTx = wp!.seat === 'driver' ? 1.4 : 5.2;
          rigTy = 1.0;
          rigRx = kayak.roll * 0.72;
          rigRz = kayak.pitch * 0.72;
        }
        if (!this.rigGroupInited) {
          this.rigGroupPos.set(rigTx, rigTy, rigTz);
          this.rigGroupRot.set(rigRx, rigRy, rigRz);
          this.rigGroupInited = true;
        } else {
          const rigAlpha = 1 - Math.exp(-animSimDt * 18);
          this.rigGroupPos.x += (rigTx - this.rigGroupPos.x) * rigAlpha;
          this.rigGroupPos.y += (rigTy - this.rigGroupPos.y) * rigAlpha;
          this.rigGroupPos.z += (rigTz - this.rigGroupPos.z) * rigAlpha;
          this.rigGroupRot.x += (rigRx - this.rigGroupRot.x) * rigAlpha;
          this.rigGroupRot.y += (rigRy - this.rigGroupRot.y) * rigAlpha;
          this.rigGroupRot.z += (rigRz - this.rigGroupRot.z) * rigAlpha;
        }
        activeGlbRig.group.position.copy(this.rigGroupPos);
        activeGlbRig.group.rotation.set(this.rigGroupRot.x, this.rigGroupRot.y, this.rigGroupRot.z);
        const rigSit = ridingRoomba
          ? Math.max(rmb.mounted, sit)
          : inKayak
            ? 1
            : carried || finishingToss
              ? sit * (1 - carryRise)
              : sit;
        const boatEating = inKayak ? eat * 0.65 : eat;
        // A hit squashes the finished pose. Solving the legs inside the squash would fold them up.
        const hitSquashed = (inHitStop || this.hitWobbleTimer > 0) && !climbingVine;
        const squashedScale = this.vGlide.copy(this.poseRoot.scale);
        if (hitSquashed) {
          this.poseRoot.scale.set(
            squashedScale.x / hitSquashXZ,
            squashedScale.y / hitSquashY,
            squashedScale.z / hitSquashXZ
          );
        }
        activeGlbRig.update({
          alive: true,
          koProgress: 0,
          coasting,
          speed: ridingRoomba || inKayak ? 0 : climbingVine ? climbTravelSpeed : speed,
          worldScale: look.scale * CAT_SCALE * giant,
          speedRatio: ridingRoomba || inKayak ? 0 : climbingVine ? 0.3 : speedRatio,
          climb: climbPose,
          sit: rigSit,
          midSitTrans: ridingRoomba ? rmb.hopArc : midSitTrans,
          sitBreath,
          loaf: ridingRoomba || inKayak ? 0 : loaf,
          eat: boatEating,
          eatPhase: p.eatPhase,
          heal,
          healPhase: activeHealPhase,
          healSide: p.healGroomSide,
          healAlly,
          healAllyLow: victoryGrooming || revivingAlly ? 1 : 0,
          lickTarget,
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
            : carried || finishingToss ? {
                kitchen: carried?.kind,
                kitchenVariant: carried?.variant ?? 0,
                recoil: this.recoilSmooth,
                waterCharge: waterCharge(p),
                waterHold: p.springHoldTime,
                readyShake: Math.sin(readyAge * 95) * Math.exp(-16 * readyAge),
                stand: carryRise, hold: carryHold,
                draw: 0, raise: 0, slam: 0, sinceSlam: 0, broken: false, roar: 0,
                swingU: carried && carried.kind !== 'gun' && canMeleeItem(carried.kind) ? scratchU : null,
                swingSide: this.scratchSide,
                toss: this.tossSmooth,
              } : null,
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
          kayakPaddle:
            isKayakDriver && kayak
              ? { active: 1, mode: kayak.paddleMode, phase: kayak.paddlePhase }
              : null,
          kayakGunner:
            isKayakGunner && kayak
              ? {
                  active: 1,
                  recoil: Math.pow(clamp01(kayak.gunRecoil / 0.24), 1.5),
                  charge: kayak.gunCharge,
                }
              : null,
          hurt,
          wind: drying,
          wet,
          turnLean,
          actionTwistY,
          scratchU: clawScratchU,
          scratchSide: this.scratchSide,
          snapCrossfade: isDramaticStrikeHitstop,
          // Finishing an item toss is posed by `rampage.toss`
          throwU: finishingToss ? null : throwU,
          throwSide: this.throwSide,
          pitch,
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
        if (hitSquashed) this.poseRoot.scale.copy(squashedScale);
      }
    }

    // A single spine anchor carries the fitted vest and the backpack on top of it.
    const mount = this.backMount;
    let torsoHalfWidth = 10.6;
    let strapPath: Float32Array | null = null;
    if (activeGlbRig?.populateBackAnchorLocal(mount.position, mount.quaternion)) {
      if (alive && p.healPackRemaining > 0) {
        strapPath = activeGlbRig.getStrapPath(mount.position, mount.quaternion, dt);
      } else {
        activeGlbRig.getBackFit()?.resetStraps();
      }
      if (ridingRoomba || inKayak) {
        mount.position.applyQuaternion(activeGlbRig.group.quaternion).add(activeGlbRig.group.position);
        mount.quaternion.premultiply(activeGlbRig.group.quaternion);
      }
      torsoHalfWidth = activeGlbRig.getTorsoHalfWidthLocal();
    } else {
      this.poseRoot.updateMatrixWorld(true);
      this.plushBackAnchor.getWorldPosition(mount.position);
      this.poseRoot.worldToLocal(mount.position);
      this.plushBackAnchor.getWorldQuaternion(mount.quaternion);
      this.poseRoot.getWorldQuaternion(this.worldQuatScratch).invert();
      mount.quaternion.premultiply(this.worldQuatScratch);
    }
    this.shieldVest.update(
      alive && p.shieldTimer > 0, torsoHalfWidth, clamp01(p.shieldBlockTimer / 0.28)
    );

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
      expiringSoon: hasHealPack && p.healPackTimer > 0 && p.healPackTimer <= 5,
      isHealing: alive && p.isHealing,
      alive,
      speedRatio,
      vz: p.vz,
      hurt,
      supineBlend,
      backFit: activeGlbRig?.getBackFit() ?? null,
      strapPath,
      vestWidth: this.shieldVest.widthScale,
      dt: animSimDt > 0 ? animSimDt : dt,
      time,
    });

    const boosted = alive && p.zoomiesTimer > 0;
    if (!alive) this.raisedFur.reset(0);
    const bristling = boosted || p.bath?.fluff || p.backyard?.fluff;
    // Snap past full extension on activation, then settle. Keep the regular
    // damping when drying or releasing so the silhouette doesn't flash back.
    const fluff = Math.max(0, this.raisedFur.step(
      bristling ? 1 : drying ? .45 + .24 * Math.sin(time * 37) : 0,
      dt, bristling ? 31 : 28, bristling ? .38 : .65
    ));
    activeGlbRig?.setRaisedFur(fluff, p.shieldTimer > 0 || hasHealPack, this.currentShells, wet);
    this.tailFur.handle.uniforms.uTailRadius.value = look.tailRadius * (1 + fluff);
    this.updateBuffAuras(p, alive, time);

    // Refresh claw, paw and backpack anchors before reading world positions.
    this.root.updateMatrixWorld(true);
    // Only show medical green cross aura for actual Healing Pack grooming (not affectionate victory licking)
    this.updateHealAura(p.isHealing ? heal : 0, catWorldY, alive, time);

    // Populate live 3D world-space claw-tip positions for 4-claw scratch trail emitters!
    // Pillow swings suppress claw ribbons so only the swung pillow & soft feathers appear.
    if (clawScratchU !== null && alive && carried?.kind !== 'pillow') {
      this.scratchInfo.active = true;
      this.scratchInfo.side = this.scratchSide;
      this.scratchInfo.progress = clawScratchU;
      this.scratchInfo.emittingClaws = clawScratchU >= 0.14 && clawScratchU <= 0.6;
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
      this.throwInfo.pitched = pitch !== null;
      this.throwInfo.holding = pitch && pitch.t === null ? THREE.MathUtils.smoothstep(pitch.cock, 0.12, 0.5) : 0;
      this.throwInfo.charge = aimCharge;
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
      this.throwInfo.holding = 0;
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

  private updateBuffAuras(p: PlayerState, alive: boolean, time: number): void {
    this.zoomiesArc.visible = alive && p.zoomiesTimer > 0;
    this.shieldArc.visible = alive && p.shieldTimer > 0;
    this.buffAuraGroup.visible = this.zoomiesArc.visible || this.shieldArc.visible;
    if (!this.buffAuraGroup.visible) return;
    const expiryPulse = 0.42 + 0.58 * Math.abs(Math.sin(time * 12));
    if (this.zoomiesArc.visible) {
      const buffFrac = clamp01(p.zoomiesTimer / p.zoomiesDuration);
      this.zoomiesArc.geometry.setDrawRange(0, Math.ceil(buffFrac * 96) * 6);
      this.zoomiesArc.material.opacity = p.zoomiesTimer <= 3.5 ? expiryPulse : 1;
    }
    if (this.shieldArc.visible) {
      const buffFrac = clamp01(p.shieldTimer / p.shieldDuration);
      const blink = p.shieldTimer <= 3.5 ? expiryPulse : 1;
      this.shieldArc.geometry.setDrawRange(0, Math.ceil(buffFrac * 96) * 6);
      this.shieldArc.material.opacity = 0.9 * blink;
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
    this.shieldVest.dispose();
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
