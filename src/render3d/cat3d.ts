import * as THREE from 'three';
import { GameEngine } from '../engine';
import { BREEDS, BreedLook } from '../render/cat';
import { CatBreed, PlayerState } from '../types';
import {
  applyBreedToFurUniforms,
  createPlushFurMaterial,
  FurPartKind,
  PlushFurMaterialHandle,
} from './furMaterial';

const MAX_SHELLS = 24;
const CAT_SCALE = 1.31;
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/** Smoothly elevates ground surface height when stepping onto the raised center oval rug. */
function livingRoomSurfaceY(x: number, y: number): number {
  const dx = (x - 600) / 362;
  const dy = (y - 450) / 263;
  const d = Math.sqrt(dx * dx + dy * dy);
  return 1.48 * clamp01((1.015 - d) / 0.035);
}

class Spring1D {
  public pos = 0;
  public vel = 0;

  public step(target: number, dt: number, omega: number, zeta: number): number {
    const clampedDt = Math.min(dt, 0.033);
    const force = -omega * omega * (this.pos - target) - 2 * zeta * omega * this.vel;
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

  public step(tx: number, ty: number, dt: number, omega: number, zeta: number): void {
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
      // Slight rump fullness (nx < 0) and gentle chest taper (nx > 0)
      const girth = 1.0 - 0.07 * nx + 0.04 * (1 - nx * nx);
      const x = nx * 14.6;
      const arch = -0.9 * nx * nx + (ny < 0 ? -0.6 * (1 - nx * nx) : 0.4 * (1 - nx * nx));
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
      // Extra squishy chubby lower cheeks
      const cheek = 1.0 + 0.15 * Math.max(0, -ny + 0.15) * (1.0 - ny * ny * 0.35);
      const frontFlat = nx > 0 ? 0.93 : 1.0;
      pos.setXYZ(
        i,
        nx * 10.6 * frontFlat,
        ny * 9.9,
        nz * 11.7 * cheek
      );
    }
    head.computeVertexNormals();
  }

  // 3. Soft rounded triangular cat ear (base at y=0, tip at y=9.2)
  const ear = new THREE.CylinderGeometry(0.24, 1.0, 1.0, 18, 8, false);
  {
    const pos = ear.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y01 = pos.getY(i) + 0.5; // 0..1
      const z = pos.getZ(i);
      const dome = Math.sin(Math.min(1, y01) * Math.PI * 0.5);
      const taper = 1.0 - 0.12 * dome;
      // Slightly cupped forward (+x)
      const cup = (1.0 - z * z) * 0.5 * (1.0 - y01);
      pos.setXYZ(
        i,
        (x * 3.1 * taper) + cup,
        y01 * 9.2,
        z * 4.7 * taper
      );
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
      // Cute wider paw pad near bottom
      const pawFlare = y < -1.2 ? 1.0 + 0.16 * clamp01((-1.2 - y) / 3.0) : 1.0;
      const forwardToe = y < -1.8 && x > 0 ? 0.9 * clamp01((-1.8 - y) / 2.6) : 0;
      pos.setXYZ(i, x * pawFlare + forwardToe, y, z * pawFlare);
    }
    leg.computeVertexNormals();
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
      // Fuller in front under the chin
      const chest = nx > 0 ? 1.15 : 0.88;
      pos.setXYZ(i, nx * 7.6 * puff * chest, ny * 5.6 * puff, nz * 9.4 * puff);
    }
    ruff.computeVertexNormals();
  }

  // 6. Unit tube [y: 0..1] for GPU cubic-Bezier tail deformation
  const radialSegs = 16;
  const heightSegs = 24;
  const tail = new THREE.CylinderGeometry(1, 1, 1, radialSegs, heightSegs, true);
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
    ruff,
    tail,
    star,
    dispose: () => {
      body.dispose();
      head.dispose();
      ear.dispose();
      innerEar.dispose();
      leg.dispose();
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
  clawsGroup: THREE.Group;
  baseX: number;
  baseZ: number;
  phase: number;
  front: boolean;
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

/**
 * Complete procedural 3D plush cat fighter with shell fur, breed features,
 * team collar & bell, soft contact shadow, gameplay ground ring, and
 * spring-damper procedural animation.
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
  private readonly bodyGroup = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly collarGroup = new THREE.Group();
  private readonly bellPivot = new THREE.Group();
  private readonly koHaloGroup = new THREE.Group();

  private readonly furParts: FurMeshPart[] = [];
  private readonly bodyFur: FurMeshPart;
  private readonly headFur: FurMeshPart;
  private readonly ruffFur: FurMeshPart;
  private readonly tailFur: FurMeshPart;
  private readonly ears: [EarRig, EarRig];
  private readonly legs: LegRig[] = [];
  private readonly eyes: [EyeRig, EyeRig];

  private readonly noseMat: THREE.MeshStandardMaterial;
  private readonly muzzleMat: THREE.MeshStandardMaterial;
  private readonly tuftMat: THREE.MeshStandardMaterial;
  private readonly collarMat: THREE.MeshStandardMaterial;
  private readonly calmMouthGroup = new THREE.Group();
  private readonly hissMouthGroup = new THREE.Group();
  private readonly blepMesh: THREE.Mesh;

  private currentBreed: CatBreed;
  private currentShells = 16;
  private currentAlphaToCov = true;

  // Procedural animation & spring state
  private walkPhase = 0;
  private blinkTimer = 1.8 + Math.random() * 2.5;
  private wetTimer = 0;
  private loafSmooth = 0;
  private koProgress = 0;
  private prevHurtTimer = 0;
  private hitStopFrames = 0;
  private hitWobbleTimer = 0;
  private lastMeleeRange = -1;
  private lastMeleeAngle = -1;
  private lastSpeedArcRatio = -1;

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

    // Dynamic momentum speed arc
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

    // Facing chevron on the floor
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

    // Faint melee reach preview arc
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
    // 2. Furry Plush Body Parts (InstancedMesh Shell Rendering)
    // -------------------------------------------------------------------------
    this.root.add(this.poseRoot);
    this.poseRoot.add(this.bodyGroup);

    this.bodyFur = this.makeFurPart(sharedGeo.body, furTexture, 'body', look, 1.0);
    this.bodyGroup.add(this.bodyFur.mesh);

    this.ruffFur = this.makeFurPart(sharedGeo.ruff, furTexture, 'ruff', look, 1.0);
    this.ruffFur.mesh.position.set(7.8, 4.4, 0);
    this.ruffFur.mesh.scale.set(1.16, 1.14, 1.18);
    this.ruffFur.mesh.visible = look.ruff;
    this.bodyGroup.add(this.ruffFur.mesh);

    // Tail lives in poseRoot space so its Bezier control points address cat-local coords directly
    this.tailFur = this.makeFurPart(sharedGeo.tail, furTexture, 'tail', look, 1.0);
    this.tailFur.mesh.frustumCulled = false;
    this.poseRoot.add(this.tailFur.mesh);

    // 4 stubby legs with pink toe beans & retractable swipe claws
    const beanMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ff9fb4', roughness: 0.55 })
    );
    const clawMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25 })
    );
    const padMainGeo = this.track(new THREE.SphereGeometry(1.3, 10, 8));
    const padToeGeo = this.track(new THREE.SphereGeometry(0.68, 8, 6));
    const clawGeo = this.track(new THREE.ConeGeometry(0.45, 2.2, 6));
    clawGeo.rotateZ(-Math.PI * 0.42);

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

      const clawsGroup = new THREE.Group();
      clawsGroup.position.set(2.5, -7.4, 0);
      for (const cz of [-1.1, 0, 1.1]) {
        const cl = new THREE.Mesh(clawGeo, clawMat);
        cl.position.set(0, 0, cz);
        clawsGroup.add(cl);
      }
      clawsGroup.visible = false;
      pivot.add(clawsGroup);

      this.poseRoot.add(pivot);
      this.legs.push({
        pivot,
        furPart,
        beansGroup,
        clawsGroup,
        baseX: sp.x,
        baseZ: sp.z,
        phase: sp.phase,
        front: sp.front,
      });
    }

    // -------------------------------------------------------------------------
    // 3. Head, Floppy Ears, Breed Ear Tufts, Expressive Face, Collar & Bell
    // -------------------------------------------------------------------------
    this.headPivot.position.set(11.4, 24.2, 0);
    this.poseRoot.add(this.headPivot);

    this.headFur = this.makeFurPart(sharedGeo.head, furTexture, 'head', look, 1.0);
    this.headPivot.add(this.headFur.mesh);

    // Ears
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

      // Maine Coon lynx ear tufts + fluffy inner ear furnishings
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

    // Muzzle whisker pads, rosy blush, small nose & mouth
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

    // Rosy plush cheek blushes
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

    // Small cute button nose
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

    // Mouth states: calm stitched 'w', fierce hiss with fangs, KO pink blep
    const darkYarnMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#2b1c24', roughness: 0.7 })
    );
    const wArcGeo = this.track(new THREE.TorusGeometry(1.3, 0.36, 8, 14, Math.PI * 0.95));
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
    hissCav.scale.set(0.9, 1.7, 2.25);
    hissCav.position.set(10.65, -3.3, 0);
    this.hissMouthGroup.add(hissCav);
    const fangGeo = this.track(new THREE.ConeGeometry(0.46, 1.45, 7));
    fangGeo.rotateX(Math.PI);
    for (const side of [-1, 1]) {
      const fang = new THREE.Mesh(fangGeo, clawMat);
      fang.position.set(11.0, -2.35, side * 1.15);
      this.hissMouthGroup.add(fang);
    }
    this.hissMouthGroup.visible = false;
    this.headPivot.add(this.hissMouthGroup);

    this.blepMesh = new THREE.Mesh(
      padSphere,
      this.track(new THREE.MeshStandardMaterial({ color: '#ff789a', roughness: 0.45 }))
    );
    this.blepMesh.scale.set(0.85, 2.1, 1.55);
    this.blepMesh.position.set(10.85, -3.9, 0.3);
    this.blepMesh.rotation.z = 0.2;
    this.blepMesh.visible = false;
    this.headPivot.add(this.blepMesh);

    // 6 curved white 3D whiskers
    const whiskerMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.4,
      })
    );
    const whiskerGeo = this.track(new THREE.CylinderGeometry(0.14, 0.26, 7.6, 6));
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

    // Big glossy expressive 3D eyes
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

      // Dual bright catchlight sparkles + glossy glass plush-toy cornea lens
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

      // Furrowed angry brow bar
      const browGeo = this.track(new THREE.CapsuleGeometry(0.52, 4.4, 4, 8));
      browGeo.rotateX(Math.PI / 2);
      const angryBrow = new THREE.Mesh(browGeo, darkYarnMat);
      angryBrow.position.set(1.15, 3.4, 0);
      angryBrow.rotation.x = side * 0.36;
      angryBrow.visible = false;
      openGroup.add(angryBrow);
      root.add(openGroup);

      // Content "^" closed blink arc
      const blinkArcGeo = this.track(new THREE.TorusGeometry(2.1, 0.48, 8, 16, Math.PI * 0.85));
      const blinkMesh = new THREE.Mesh(blinkArcGeo, darkYarnMat);
      blinkMesh.rotation.y = Math.PI / 2;
      blinkMesh.rotation.z = 0.2;
      blinkMesh.position.x = 0.9;
      blinkMesh.visible = false;
      root.add(blinkMesh);

      // Squeezed "> <" hurt chevron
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

      // Dizzy "X" KO eyes (contrasting white on dark Ragdoll mask, dark otherwise)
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

    // Dangling golden bell in front of collar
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
    this.poseRoot.add(this.collarGroup);

    // -------------------------------------------------------------------------
    // 4. KO Orbiting Dizzy Stars & Fishbone Halo
    // -------------------------------------------------------------------------
    const starMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffe066',
        emissive: '#6b4e00',
        roughness: 0.35,
        metalness: 0.2,
      })
    );
    for (let i = 0; i < 3; i++) {
      const sMesh = new THREE.Mesh(sharedGeo.star, starMat);
      sMesh.rotation.x = Math.PI / 2;
      this.koHaloGroup.add(sMesh);
    }
    // Cute 3D white fishbone as the 4th orbiting KO icon
    const fishBone = new THREE.Group();
    const boneSpine = new THREE.Mesh(
      this.track(new THREE.CapsuleGeometry(0.45, 7.5, 4, 8)),
      whiskerMat
    );
    boneSpine.rotation.z = Math.PI / 2;
    fishBone.add(boneSpine);
    const ribGeo = this.track(new THREE.CapsuleGeometry(0.35, 3.6, 4, 6));
    for (const rx of [-1.8, 0, 1.8]) {
      const rib = new THREE.Mesh(ribGeo, whiskerMat);
      rib.position.x = rx;
      fishBone.add(rib);
    }
    const fishSkull = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(1.7, 10, 8)),
      whiskerMat
    );
    fishSkull.position.x = 4.4;
    fishBone.add(fishSkull);
    fishBone.rotation.x = Math.PI / 2;
    this.koHaloGroup.add(fishBone);

    this.koHaloGroup.visible = false;
    this.root.add(this.koHaloGroup);

    this.setShellCount(this.currentShells, this.currentAlphaToCov);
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

  public resetTransient(): void {
    this.wetTimer = 0;
    this.loafSmooth = 0;
    this.koProgress = 0;
    this.hitStopFrames = 0;
    this.hitWobbleTimer = 0;
    this.prevHurtTimer = 0;
    this.headBobSpring.reset();
    this.headRollSpring.reset();
    this.headPitchSpring.reset();
    this.bellSpring.reset();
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
    time: number
  ): void {
    const look = this.syncBreedIfChanged(p.breed);
    const cfg = engine.config;

    // Position root flush on floor or raised plush oval rug
    const surfaceY = livingRoomSurfaceY(p.pos.x, p.pos.y);
    this.root.position.set(p.pos.x, surfaceY, p.pos.y);

    // Sync team collar & ground indicators
    this.collarMat.color.set(p.color);
    this.collarMat.emissive.set(p.color);
    const alive = p.hp > 0;
    this.teamRingFill.visible = alive;
    this.teamRingStroke.visible = alive;
    this.facingChevron.visible = alive;
    this.meleeArcLine.visible = alive;

    const speed = Math.hypot(p.vel.x, p.vel.y);
    const speedRatio = clamp01(speed / Math.max(1, cfg.maxSpeed));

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

    // Braking "loaf" pose target (engages smoothly while braking / squatting)
    const rawLoaf =
      alive && p.currentBrakeFreq > 0.45
        ? clamp01((p.currentBrakeFreq - 0.35) / 3.2) *
          (speed < cfg.maxSpeed * 0.55 ? 1.0 : 0.65)
        : 0;
    const loafRate = rawLoaf > this.loafSmooth ? 14 : 8;
    this.loafSmooth += (rawLoaf - this.loafSmooth) * (1 - Math.exp(-animSimDt * loafRate));
    const loaf = alive ? this.loafSmooth : 0;

    // Active melee swipe or spring toss
    const slash = alive ? engine.slashes.find((s) => s.ownerId === p.id) : undefined;
    const swipe = slash ? clamp01(slash.timer / Math.max(0.01, slash.duration)) : null;
    const sinceThrow = cfg.dartCooldown - p.dartCooldownTimer;
    const toss =
      alive && p.dartCooldownTimer > 0 && sinceThrow < 0.23
        ? clamp01(sinceThrow / 0.23)
        : null;
    const action = swipe !== null ? swipe : toss;
    const isSwipe = swipe !== null;
    const actionArc =
      action !== null ? Math.sin(Math.min(1, action * 1.25) * Math.PI) : 0;
    const angry = alive && (isSwipe || hurt > 0.05);

    // Overall breed scale + startled poof + hit-stop squash-and-stretch wobble
    const baseS = look.scale * CAT_SCALE * (1 + hurt * 0.06);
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
    if (!alive) {
      this.koProgress = Math.min(1, this.koProgress + dt * 2.5);
      const k = this.koProgress;
      const ease = 1 - Math.pow(1 - k, 3);
      // Pop up briefly then bounce softly onto back
      const hop = Math.sin(k * Math.PI) * 11 * (1 - k * 0.35);

      this.poseRoot.position.set(jitterX, (8.2 * ease + hop) * baseS, jitterZ);
      this.poseRoot.rotation.set(Math.PI * 0.96 * ease, -p.facingAngle, 0.08 * ease);
      this.poseRoot.scale.set(baseS * squashXZ, baseS * squashY, baseS * squashXZ);

      this.bodyGroup.position.set(-1, 0, 0);
      this.bodyGroup.rotation.set(0, 0, 0);
      this.bodyGroup.scale.set(1.06, 0.88, 1.08);

      // Head lolls sideways on the floor
      const wiggle = Math.sin(time * 7.5 + p.id) * 0.05;
      this.headPivot.position.set(13.5, 1.5, 0);
      this.headPivot.rotation.set(0.52, 0.12, -0.18 + wiggle);

      this.collarGroup.position.set(8.5, 1.2, 0);

      // All 4 stubby legs splay upward with gentle floppy bounce
      this.legs.forEach((leg, idx) => {
        leg.clawsGroup.visible = false;
        const side = leg.baseZ < 0 ? -1 : 1;
        const flopWig = Math.sin(time * 6.5 + idx * 1.4) * 0.09;
        leg.pivot.position.set(leg.baseX, -1.5, leg.baseZ * 0.92);
        leg.pivot.rotation.set(
          side * 0.32 * ease,
          0,
          (leg.front ? 0.25 : -0.22) + flopWig
        );
        leg.pivot.scale.setScalar(1);
      });

      // Limp tail lying behind on the floor (remember poseRoot is rolled ~180 deg around X)
      const tu = this.tailFur.handle.uniforms;
      tu.uTailP0.value.set(-13, 0, 0);
      tu.uTailP1.value.set(-20, 1.5, 3.5);
      tu.uTailP2.value.set(-26, 2.2, 5.5);
      tu.uTailP3.value.set(-30, 2.5, 2.5);

      // Squeezed/dizzy X_X eyes + pink blep tongue
      for (const eye of this.eyes) {
        eye.openGroup.visible = false;
        eye.blinkMesh.visible = false;
        eye.hurtGroup.visible = false;
        eye.koGroup.visible = true;
      }
      this.calmMouthGroup.visible = false;
      this.hissMouthGroup.visible = false;
      this.blepMesh.visible = true;

      // Orbiting dizzy stars & fishbone
      this.koHaloGroup.visible = true;
      this.koHaloGroup.position.set(
        Math.cos(p.facingAngle) * 10 * baseS,
        29 * baseS,
        Math.sin(p.facingAngle) * 10 * baseS
      );
      this.koHaloGroup.children.forEach((child, i) => {
        const ang = time * 3.1 + (i * Math.PI * 2) / 4;
        child.position.set(Math.cos(ang) * 18 * baseS, Math.sin(ang * 2) * 1.8, Math.sin(ang) * 14 * baseS);
        child.rotation.z = ang + time * 1.5;
        child.scale.setScalar(look.scale);
      });

      this.contactShadow.scale.set(1.22 * look.scale, 0.95 * look.scale, 1);
    } else {
      this.koProgress = 0;
      this.koHaloGroup.visible = false;

      const bob = Math.abs(Math.sin(this.walkPhase)) * 2.1 * speedRatio * (1 - loaf * 0.8);
      const waddleRoll = Math.sin(this.walkPhase) * 0.105 * speedRatio * (1 - loaf);
      const sprintPitch = -0.11 * speedRatio * (1 - loaf);

      // Upper-body twist into a melee paw swipe
      let swipeTwistY = 0;
      if (isSwipe && swipe !== null) {
        const wind = swipe < 0.16 ? -(swipe / 0.16) * 0.25 : Math.sin(((swipe - 0.16) / 0.84) * Math.PI) * 0.42;
        swipeTwistY = wind;
      }

      this.poseRoot.position.set(jitterX, 0, jitterZ);
      this.poseRoot.rotation.set(0, -p.facingAngle + swipeTwistY, 0);
      this.poseRoot.scale.set(baseS * squashXZ, baseS * squashY, baseS * squashXZ);

      const bodyY = 13.0 - 4.8 * loaf + bob;
      this.bodyGroup.position.set(-1.0, bodyY, 0);
      this.bodyGroup.rotation.set(waddleRoll, 0, sprintPitch);
      // Loaf flattens & widens the bean body adorably
      this.bodyGroup.scale.set(
        1 + 0.05 * loaf,
        1 - 0.21 * loaf,
        1 + 0.14 * loaf
      );

      // Springy secondary motion on head, ears, bell, and tail
      const headBob = this.headBobSpring.step(
        bob * 0.85 + hurt * 1.8 - loaf * 5.2,
        animSimDt,
        21,
        0.38
      );
      const turnLean = Math.max(-0.35, Math.min(0.35, p.currentTurnRate * 0.048));
      const headRoll = this.headRollSpring.step(
        turnLean - waddleRoll * 0.6,
        animSimDt,
        18,
        0.42
      );
      const headPitch = this.headPitchSpring.step(
        actionArc * (isSwipe ? 0.18 : 0.24) - loaf * 0.1,
        animSimDt,
        22,
        0.4
      );

      const headX = 11.4 + 2.4 * actionArc - 2.2 * loaf;
      const headY = 23.8 + headBob;
      this.headPivot.position.set(headX, headY, 0);
      this.headPivot.rotation.set(headRoll, -swipeTwistY * 0.45, -headPitch);

      this.collarGroup.position.set(headX - 2.7, headY - 7.4, 0);
      this.collarGroup.rotation.z = -headPitch * 0.5;
      const bellSwing = this.bellSpring.step(
        Math.sin(this.walkPhase * 2) * 0.28 * speedRatio + turnLean * 1.1 + actionArc * 0.45,
        animSimDt,
        27,
        0.24
      );
      this.bellPivot.rotation.x = bellSwing;
      this.bellPivot.rotation.z = -Math.abs(bellSwing) * 0.35 - 0.12 * speedRatio;

      // Floppy independent ear springs + airplane-ears flatten when angry
      const flatAmt = angry ? 1.0 : 0.0;
      this.ears[0].spring.step(
        -bob * 0.06 + turnLean * 0.55 - flatAmt * 0.65,
        animSimDt,
        23,
        0.3
      );
      this.ears[1].spring.step(
        -bob * 0.06 - turnLean * 0.55 - flatAmt * 0.65,
        animSimDt,
        26,
        0.32
      );
      for (const ear of this.ears) {
        ear.pivot.rotation.x = ear.side * (0.28 + flatAmt * 0.52) + ear.side * ear.spring.pos * 0.35;
        ear.pivot.rotation.z = -0.08 - flatAmt * 0.25 + ear.spring.pos * 0.25;
      }

      // Pick camera-nearer front leg for paw swipe / spring bat
      const fy = Math.sin(p.facingAngle);
      const fx = Math.cos(p.facingAngle);
      let activeLeg: LegRig | null = null;
      if (action !== null) {
        const frontL = this.legs[0];
        const frontR = this.legs[1];
        const depthL = fy * frontL.baseX + fx * frontL.baseZ;
        const depthR = fy * frontR.baseX + fx * frontR.baseZ;
        activeLeg = depthR >= depthL ? frontR : frontL;
      }

      const legScaleLen = Math.max(0.22, 1.0 - 0.72 * loaf);
      for (const leg of this.legs) {
        if (leg === activeLeg && action !== null) {
          const reach = isSwipe ? 1.0 : 0.65;
          const sweep = (action - 0.45) * (isSwipe ? 1.65 : 0.7) * (leg.baseZ > 0 ? -1 : 1);
          leg.pivot.visible = true;
          leg.pivot.position.set(
            6.8 + 8.5 * actionArc * reach,
            bodyY + 1.2 + 5.5 * actionArc,
            leg.baseZ * (1 - 0.35 * actionArc)
          );
          // Swing arm forward & up so toe beans and claws face outward/camera!
          leg.pivot.rotation.set(
            (leg.baseZ > 0 ? -0.35 : 0.35) * actionArc,
            sweep,
            1.28 * actionArc
          );
          const punchScale = 1.0 + (isSwipe ? 0.32 : 0.16) * actionArc;
          leg.pivot.scale.set(punchScale, 1.05, punchScale);
          leg.clawsGroup.visible = isSwipe && actionArc > 0.2;
          continue;
        }

        leg.clawsGroup.visible = false;
        if (loaf > 0.88) {
          leg.pivot.visible = false;
          continue;
        }
        leg.pivot.visible = true;
        const ph = this.walkPhase + leg.phase;
        const stride = Math.sin(ph) * 0.62 * speedRatio * (1 - loaf);
        const lift = Math.max(0, Math.cos(ph)) * 2.4 * speedRatio * (1 - loaf);
        leg.pivot.position.set(leg.baseX, bodyY - 2.6 + lift * 0.4, leg.baseZ * (1 - 0.15 * loaf));
        leg.pivot.rotation.set(0, 0, stride);
        leg.pivot.scale.set(1, legScaleLen, 1);
      }

      // Expressive springy Bezier tail
      const wagFreq = 2.3 + speedRatio * 4.2;
      const targetSwayZ =
        Math.sin(time * wagFreq + p.id * 1.7) * (5.5 + speedRatio * 3.0) * (1 - hurt) -
        turnLean * 18;
      const targetTailH =
        bodyY + 13.5 - speedRatio * 5.5 - loaf * 8.5 + hurt * 10.5;
      this.tailSwaySpring.step(targetSwayZ, targetTailH, animSimDt, 14.5, 0.34);

      const swayZ = this.tailSwaySpring.x.pos;
      const tipY = Math.max(4.5, this.tailSwaySpring.y.pos);
      const bristle = hurt;

      const tu = this.tailFur.handle.uniforms;
      tu.uTailP0.value.set(-13.2, bodyY - 0.5, 0);
      tu.uTailP1.value.set(-22.0, bodyY - 1.8, 1.8 + swayZ * 0.32);
      tu.uTailP2.value.set(
        -27.5 + bristle * 3.0,
        (bodyY + tipY) * 0.5 + 3.0 + bristle * 4.0,
        6.5 + swayZ * 0.72
      );
      tu.uTailP3.value.set(
        -22.5 + bristle * 4.5 + loaf * 3.0,
        tipY,
        10.2 + swayZ
      );

      // Face expressions (eyes & mouth)
      const blinking = this.blinkTimer < 0 && !angry;
      const pupilNarrow = angry ? 0.52 : 1.78;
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
        } else {
          eye.openGroup.visible = true;
          eye.blinkMesh.visible = false;
          eye.hurtGroup.visible = false;
          eye.pupilMesh.scale.z = pupilNarrow;
          eye.angryBrow.visible = angry;
        }
      }

      this.blepMesh.visible = false;
      const showHiss = isSwipe && hurt <= 0.06;
      this.hissMouthGroup.visible = showHiss;
      this.calmMouthGroup.visible = !showHiss;

      this.contactShadow.scale.set(
        (1.0 + 0.14 * loaf) * look.scale,
        (1.0 + 0.1 * loaf) * look.scale,
        1
      );
    }

    // Update matrices and compute world-consistent gravity + velocity-drag fur droop
    this.root.updateMatrixWorld(true);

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

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
    this.meleeArcLine.geometry.dispose();
    this.speedArcMesh.geometry.dispose();
  }
}
