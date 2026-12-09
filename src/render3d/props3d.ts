import * as THREE from 'three';
import { getJumpableSurfaceAt } from '../arena';
import { GameEngine } from '../engine';
import { BREEDS } from '../render/cat';
import {
  BombEntity,
  DartProjectile,
  ExplosionEffect,
  PlayerId,
  SlashEffect,
  TreatFlavor,
  TreatStickEntity,
} from '../types';
import { ActiveCatScratchInfo, ActiveCatThrowInfo } from './cat3d';
import { getArenaSurfaceY } from './sceneBase3d';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

class ToyHelixCurve extends THREE.Curve<THREE.Vector3> {
  private readonly length: number;
  private readonly radius: number;
  private readonly coils: number;

  constructor(length = 22, radius = 6.2, coils = 6) {
    super();
    this.length = length;
    this.radius = radius;
    this.coils = coils;
  }

  public override getPoint(
    t: number,
    optionalTarget = new THREE.Vector3()
  ): THREE.Vector3 {
    const x = (t - 0.5) * this.length;
    const ang = t * Math.PI * 2 * this.coils;
    return optionalTarget.set(
      x,
      Math.sin(ang) * this.radius,
      Math.cos(ang) * this.radius
    );
  }
}

function buildHelixGeometry(colorA: string, colorB: string): THREE.BufferGeometry {
  const curve = new ToyHelixCurve(22, 6.1, 6);
  const geo = new THREE.TubeGeometry(curve, 84, 1.65, 8, false);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cA = new THREE.Color(colorA);
  const cB = new THREE.Color(colorB);
  const cTmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const t = clamp01((x + 11) / 22);
    cTmp.copy(cA).lerp(cB, t);
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makeSwooshTrailTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 32;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const img = g.createImageData(128, 32);
  for (let y = 0; y < 32; y++) {
    const v = (y / 31) * 2 - 1;
    const band =
      Math.exp(-Math.pow((v + 0.6) * 4.5, 2)) +
      Math.exp(-Math.pow(v * 4.0, 2)) +
      Math.exp(-Math.pow((v - 0.6) * 4.5, 2));
    for (let x = 0; x < 128; x++) {
      const u = x / 127;
      const taper = Math.pow(u, 2.2) * (1 - Math.pow(u, 10) * 0.4);
      const a = Math.min(255, Math.round(255 * Math.min(1, band) * taper));
      const idx = (y * 128 + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 255;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildBalloonTeardropGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 28, 22);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const pinch = y > 0 ? 1.0 - 0.16 * y * y : 1.0 + 0.06 * -y;
    const stretchY = y > 0 ? y * 1.1 : y * 0.96;
    pos.setXYZ(i, x * pinch, stretchY, z * pinch);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Pillowy foil squeeze-tube pouch geometry (x: -1..+1, z: -1..+1, y: -1..+1) */
function buildTreatTubeGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 24, 16);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);
    // Elongated pillow tube: fuller near front (+X), tapered & flattened toward crimped tail (-X)
    const u = (nx + 1) * 0.5; // 0 at tail, 1 at open end
    const env = Math.sin(Math.pow(u, 0.72) * Math.PI * 0.94 + 0.08);
    const x = nx * 13.5;
    const z = nz * (4.2 + 2.4 * env);
    const y = ny * (0.9 + 2.6 * env * (0.55 + 0.45 * u));
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

const TREAT_FLAVOR_COLORS: Record<
  TreatFlavor,
  { foil: string; foilEmissive: string; accent: string; puree: string }
> = {
  salmon: {
    foil: '#ff6f7d',
    foilEmissive: '#5c1420',
    accent: '#ffd166',
    puree: '#ff9e80',
  },
  tuna: {
    foil: '#2ec4d6',
    foilEmissive: '#0c3f4d',
    accent: '#ff8fab',
    puree: '#f7a19a',
  },
  chicken: {
    foil: '#f5b700',
    foilEmissive: '#593c00',
    accent: '#ff6b6b',
    puree: '#fae0a8',
  },
};

/** Fluffy pinched fur-tuft geometry for melee scratch hit bursts. */
function buildFurTuftGeometry(): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(1.1, 3.6, 6);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // Curve slightly like a plucked lock of plush fur
    const bend = (y + 1.8) * (y + 1.8) * 0.12;
    pos.setXYZ(i, x + bend, y, z * 0.6);
  }
  geo.computeVertexNormals();
  return geo;
}

const CLAW_COUNT = 4;
const CLAW_SEGS = 20; // 21 vertices * 2 sides = 42 vertices per claw

/**
 * Pre-allocated dynamic BufferGeometry holding 4 razor-tapered 3D claw ribbons
 * in a single mesh (zero per-frame allocations).
 */
function createMultiClawRibbonGeometry(): {
  geo: THREE.BufferGeometry;
  positions: Float32Array;
  posAttr: THREE.BufferAttribute;
} {
  const vertsPerClaw = (CLAW_SEGS + 1) * 2;
  const totalVerts = CLAW_COUNT * vertsPerClaw;
  const positions = new Float32Array(totalVerts * 3);
  const indices: number[] = [];

  for (let c = 0; c < CLAW_COUNT; c++) {
    const base = c * vertsPerClaw;
    for (let s = 0; s < CLAW_SEGS; s++) {
      const i0 = base + s * 2;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const i3 = i0 + 3;
      indices.push(i0, i2, i1, i1, i2, i3);
    }
  }

  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(positions, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setIndex(indices);
  return { geo, positions, posAttr };
}

interface ClawScratchRig {
  active: boolean;
  ownerId: PlayerId;
  x: number;
  y: number;
  surfaceY: number;
  facingAngle: number;
  arcRad: number;
  range: number;
  side: -1 | 1;
  color: string;
  timer: number;
  duration: number;

  group: THREE.Group;
  outerMesh: THREE.Mesh;
  outerMat: THREE.MeshBasicMaterial;
  outerBuf: {
    geo: THREE.BufferGeometry;
    positions: Float32Array;
    posAttr: THREE.BufferAttribute;
  };
  coreMesh: THREE.Mesh;
  coreMat: THREE.MeshBasicMaterial;
  coreBuf: {
    geo: THREE.BufferGeometry;
    positions: Float32Array;
    posAttr: THREE.BufferAttribute;
  };
}

interface FurTuftParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  scale: number;
  color: THREE.Color;
  life: number;
  max: number;
}

interface ScratchImpactGash {
  group: THREE.Group;
  mat: THREE.MeshBasicMaterial;
  life: number;
  max: number;
}

interface SpringSlot {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  coilP1: THREE.Mesh;
  coilP2: THREE.Mesh;
  trail: THREE.Mesh;
  shadow: THREE.Mesh;
  shadowMat: THREE.MeshBasicMaterial;
  mat: THREE.MeshPhysicalMaterial;
  trailMat: THREE.MeshBasicMaterial;
}

interface BalloonSlot {
  group: THREE.Group;
  blobGroup: THREE.Group;
  innerWater: THREE.Mesh;
  shadow: THREE.Mesh;
  glow: THREE.Mesh;
  warnRing: THREE.Mesh;
  lastBlastRadius: number;
}

interface TreatSlot {
  group: THREE.Group;
  stickGroup: THREE.Group;
  plumpGroup: THREE.Group;
  squeezedTail: THREE.Mesh;
  foilMat: THREE.MeshPhysicalMaterial;
  accentMat: THREE.MeshStandardMaterial;
  pureeMat: THREE.MeshPhysicalMaterial;
  sealedCap: THREE.Group;
  openedGroup: THREE.Group;
  pureeBlob: THREE.Mesh;
  shadow: THREE.Mesh;
  glowRing: THREE.Mesh;
  glowRingMat: THREE.MeshBasicMaterial;
  flavor: TreatFlavor;
}

interface SplashDroplet {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  r: number;
  life: number;
  max: number;
}

interface Puddle3D {
  mesh: THREE.Mesh;
  mat: THREE.MeshPhysicalMaterial;
  life: number;
  max: number;
}

/**
 * Pooled 3D renderer for toy springs, glossy water balloons, splash domes &
 * droplets, wet puddles, realistic 4-claw 3D scratch slashes, flying breed-colored
 * fur-tuft hit bursts, and engine particles.
 */
export class PropsAndVfx3D {
  public readonly root = new THREE.Group();

  private readonly p1HelixGeo: THREE.BufferGeometry;
  private readonly p2HelixGeo: THREE.BufferGeometry;
  private readonly balloonGeo: THREE.BufferGeometry;
  private readonly treatTubeGeo: THREE.BufferGeometry;
  private readonly puddleGeo: THREE.BufferGeometry;
  private readonly gashBladeGeo: THREE.BufferGeometry;
  private readonly throwRingGeo: THREE.BufferGeometry;
  private readonly trailTex: THREE.CanvasTexture;
  private readonly shadowTex: THREE.Texture;

  private readonly springSlots: SpringSlot[] = [];
  private readonly balloonSlots: BalloonSlot[] = [];
  private readonly treatSlots: TreatSlot[] = [];
  private readonly scratchRigs: [ClawScratchRig, ClawScratchRig];
  private readonly impactGashes: ScratchImpactGash[] = [];
  private readonly throwRings: {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    life: number;
    max: number;
  }[] = [];
  private readonly furTufts: FurTuftParticle[] = [];
  private readonly puddles: Puddle3D[] = [];
  private readonly droplets: SplashDroplet[] = [];

  private readonly seenExplosions = new WeakSet<ExplosionEffect>();
  private readonly seenSlashes = new WeakSet<SlashEffect>();
  private readonly seenThrownDarts = new WeakSet<DartProjectile>();
  private prevPlayerHp: [number, number] = [100, 100];
  private currentArenaId = 'courtyard';

  private surfaceY(x: number, y: number): number {
    return getArenaSurfaceY(this.currentArenaId, x, y);
  }

  private readonly splashDomes: {
    group: THREE.Group;
    dome: THREE.Mesh;
    domeMat: THREE.MeshPhysicalMaterial;
    ripple: THREE.Mesh;
    rippleMat: THREE.MeshBasicMaterial;
  }[] = [];

  private readonly dropletMesh: THREE.InstancedMesh;
  private readonly furTuftMesh: THREE.InstancedMesh;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly maxDroplets = 128;
  private readonly maxFurTufts = 96;
  private readonly maxParticles = 180;

  private readonly dummy = new THREE.Object3D();
  private readonly colorScratch = new THREE.Color();
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(shadowTexture: THREE.Texture) {
    this.shadowTex = shadowTexture;
    this.p1HelixGeo = this.track(buildHelixGeometry('#ff5964', '#ffe066'));
    this.p2HelixGeo = this.track(buildHelixGeometry('#35a7ff', '#80ffdb'));
    this.balloonGeo = this.track(buildBalloonTeardropGeometry());
    this.treatTubeGeo = this.track(buildTreatTubeGeometry());
    this.puddleGeo = this.track(new THREE.CircleGeometry(1, 24));
    this.trailTex = this.track(makeSwooshTrailTexture());

    // Razor diamond blade for on-hit 4-claw cross-gash impact flash
    const gashShape = new THREE.Shape();
    gashShape.moveTo(-16, 0);
    gashShape.quadraticCurveTo(0, 2.2, 16, 0);
    gashShape.quadraticCurveTo(0, -2.2, -16, 0);
    this.gashBladeGeo = this.track(new THREE.ShapeGeometry(gashShape));
    this.throwRingGeo = this.track(new THREE.RingGeometry(0.68, 1.0, 28));

    this.scratchRigs = [this.createScratchRig(0), this.createScratchRig(1)];

    // Pooled water splash droplets (1 draw call)
    const dropGeo = this.track(new THREE.SphereGeometry(1, 10, 8));
    const dropMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#9ee0ff',
        emissive: '#1a6bb8',
        emissiveIntensity: 0.25,
        roughness: 0.08,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.86,
      })
    );
    this.dropletMesh = new THREE.InstancedMesh(
      dropGeo,
      dropMat,
      this.maxDroplets
    );
    this.dropletMesh.count = 0;
    this.dropletMesh.frustumCulled = false;
    this.root.add(this.dropletMesh);

    // Pooled flying plush fur tufts knocked loose by melee scratches (1 draw call)
    const tuftGeo = this.track(buildFurTuftGeometry());
    const tuftMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xffffff,
        roughness: 0.88,
        sheen: 0.95,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color('#fff5e6'),
      })
    );
    this.furTuftMesh = new THREE.InstancedMesh(
      tuftGeo,
      tuftMat,
      this.maxFurTufts
    );
    this.furTuftMesh.count = 0;
    this.furTuftMesh.frustumCulled = false;
    for (let i = 0; i < this.maxFurTufts; i++) {
      this.furTuftMesh.setColorAt(i, this.colorScratch.setHex(0xffffff));
    }
    this.root.add(this.furTuftMesh);

    // Pooled engine particles (sparks, drift dust, hit bursts - 1 draw call)
    const partGeo = this.track(new THREE.SphereGeometry(1, 8, 6));
    const partMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.particleMesh = new THREE.InstancedMesh(
      partGeo,
      partMat,
      this.maxParticles
    );
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;
    for (let i = 0; i < this.maxParticles; i++) {
      this.particleMesh.setColorAt(i, this.colorScratch.setHex(0xffffff));
    }
    this.root.add(this.particleMesh);
  }

  private createScratchRig(ownerId: PlayerId): ClawScratchRig {
    const group = new THREE.Group();
    group.visible = false;

    const outerBuf = createMultiClawRibbonGeometry();
    this.track(outerBuf.geo);
    const outerMat = this.track(
      new THREE.MeshBasicMaterial({
        color: ownerId === 0 ? '#e62e4d' : '#168fe8',
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const outerMesh = new THREE.Mesh(outerBuf.geo, outerMat);
    outerMesh.frustumCulled = false;
    outerMesh.renderOrder = 4;

    const coreBuf = createMultiClawRibbonGeometry();
    this.track(coreBuf.geo);
    const coreMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#fffdf2',
        transparent: true,
        opacity: 0.98,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    const coreMesh = new THREE.Mesh(coreBuf.geo, coreMat);
    coreMesh.frustumCulled = false;
    coreMesh.renderOrder = 5;

    group.add(outerMesh, coreMesh);
    this.root.add(group);

    return {
      active: false,
      ownerId,
      x: 0,
      y: 0,
      surfaceY: 0,
      facingAngle: 0,
      arcRad: 1.8,
      range: 80,
      side: 1,
      color: '#ffe066',
      timer: 0,
      duration: 0.3,
      group,
      outerMesh,
      outerMat,
      outerBuf,
      coreMesh,
      coreMat,
      coreBuf,
    };
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  public syncFromEngine(engine: GameEngine): void {
    this.prevPlayerHp = [engine.players[0].hp, engine.players[1].hp];
  }

  public clearTransient(): void {
    this.droplets.length = 0;
    this.dropletMesh.count = 0;
    this.furTufts.length = 0;
    this.furTuftMesh.count = 0;
    for (const r of this.scratchRigs) {
      r.active = false;
      r.group.visible = false;
    }
    for (const g of this.impactGashes) {
      this.root.remove(g.group);
      g.mat.dispose();
    }
    this.impactGashes.length = 0;
    for (const r of this.throwRings) {
      this.root.remove(r.mesh);
      r.mat.dispose();
    }
    this.throwRings.length = 0;
    for (const p of this.puddles) {
      this.root.remove(p.mesh);
      p.mat.dispose();
    }
    this.puddles.length = 0;
  }

  public update(
    engine: GameEngine,
    simDt: number,
    time: number,
    scratchInfos: [ActiveCatScratchInfo, ActiveCatScratchInfo],
    throwInfos: [ActiveCatThrowInfo, ActiveCatThrowInfo],
    onBalloonSplashCat?: (playerId: PlayerId) => void
  ): void {
    this.currentArenaId = engine.arena.id;
    this.updateSprings(engine, simDt, time, throwInfos);
    this.updateBalloons(engine.bombs, engine.config.bombBlastRadius, time);
    this.updateTreatSticks(engine.treats, time);
    this.detectAndSpawnSplashes(engine, onBalloonSplashCat);
    this.updateSplashesAndPuddles(engine, simDt);
    this.updateClawScratchesAndFurHits(engine, simDt, scratchInfos);
    this.updateParticles(engine);
  }

  // ---------------------------------------------------------------------------
  // 1. Coiled 3D Toy Springs
  // ---------------------------------------------------------------------------

  private ensureSpringSlot(index: number): SpringSlot {
    while (this.springSlots.length <= index) {
      const group = new THREE.Group();
      const bodyGroup = new THREE.Group();
      group.add(bodyGroup);
      const mat = this.track(
        new THREE.MeshPhysicalMaterial({
          vertexColors: true,
          roughness: 0.14,
          metalness: 0.1,
          clearcoat: 0.92,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.35,
          transparent: true,
          opacity: 1,
        })
      );
      const coilP1 = new THREE.Mesh(this.p1HelixGeo, mat);
      coilP1.castShadow = true;
      const coilP2 = new THREE.Mesh(this.p2HelixGeo, mat);
      coilP2.castShadow = true;
      bodyGroup.add(coilP1, coilP2);

      const trailGeo = this.track(new THREE.PlaneGeometry(44, 13));
      trailGeo.rotateX(-Math.PI / 2);
      trailGeo.translate(-27, 0, 0);
      const trailMat = this.track(
        new THREE.MeshBasicMaterial({
          map: this.trailTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const trail = new THREE.Mesh(trailGeo, trailMat);
      bodyGroup.add(trail);

      const shadowMat = this.track(
        new THREE.MeshBasicMaterial({
          map: this.shadowTex,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        })
      );
      const shadow = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(26, 13)),
        shadowMat
      );
      shadow.rotation.x = -Math.PI / 2;
      group.add(shadow);

      this.root.add(group);
      this.springSlots.push({
        group,
        bodyGroup,
        coilP1,
        coilP2,
        trail,
        shadow,
        shadowMat,
        mat,
        trailMat,
      });
    }
    return this.springSlots[index];
  }

  private updateSprings(
    engine: GameEngine,
    simDt: number,
    time: number,
    throwInfos: [ActiveCatThrowInfo, ActiveCatThrowInfo]
  ): void {
    const darts = engine.darts;
    for (let i = 0; i < darts.length; i++) {
      const d = darts[i];
      const slot = this.ensureSpringSlot(i);
      slot.group.visible = true;

      const spent = d.stuckTimer > 0;
      const floorSurfY = this.surfaceY(d.pos.x, d.pos.y);
      const furnSurfY = getJumpableSurfaceAt(engine.arena, d.pos, 0);
      const surfY = Math.max(floorSurfY, furnSurfY);
      const baseHeight = spent ? Math.max(floorSurfY, d.z) + 3.4 : Math.max(surfY + 12, d.z);

      // Spawn a crisp 3D wrist-flick release ring when a fresh toy spring is pitched!
      const tInfo = throwInfos[d.ownerId];
      if (!this.seenThrownDarts.has(d)) {
        this.seenThrownDarts.add(d);
        if (!spent && !d.hasBounced && d.distanceTraveled < 64) {
          const ringMat = new THREE.MeshBasicMaterial({
            color: d.ownerId === 0 ? '#ffe066' : '#80ffdb',
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          const ringMesh = new THREE.Mesh(this.throwRingGeo, ringMat);
          const rx = d.pos.x + Math.cos(d.angle) * 6;
          const rz = d.pos.y + Math.sin(d.angle) * 6;
          const ry = tInfo.active ? Math.max(17, tInfo.pawWorld.y) : 20.5;
          ringMesh.position.set(rx, ry, rz);
          ringMesh.rotation.y = -d.angle + Math.PI / 2;
          ringMesh.scale.setScalar(5.5);
          this.root.add(ringMesh);
          this.throwRings.push({ mesh: ringMesh, mat: ringMat, life: 0, max: 0.2 });
        }
      }

      // Seamlessly transition newborn spring from the cat's throwing paw onto the flight line!
      let renderX = d.pos.x;
      let renderY = baseHeight;
      let renderZ = d.pos.y;
      let launchStretch = 0;
      let trailScale = 1;

      if (!spent && !d.hasBounced && d.distanceTraveled < 54 && tInfo.active) {
        const u = clamp01(d.distanceTraveled / 54);
        const smooth = u * u * (3 - 2 * u);
        renderX = THREE.MathUtils.lerp(tInfo.pawWorld.x, d.pos.x, smooth);
        renderY = THREE.MathUtils.lerp(
          Math.max(surfY + 12, tInfo.pawWorld.y),
          baseHeight,
          smooth
        );
        renderZ = THREE.MathUtils.lerp(tInfo.pawWorld.z, d.pos.y, smooth);
        launchStretch = Math.sin(u * Math.PI) * 0.42;
        trailScale = smooth;
      }

      slot.group.position.set(renderX, renderY, renderZ);
      slot.group.rotation.set(0, -d.angle, 0);
      const horizSpeed = Math.hypot(d.vel.x, d.vel.y);
      const pitch =
        spent || horizSpeed < 1
          ? 0
          : Math.max(-0.55, Math.min(0.55, Math.atan2(d.vz, horizSpeed)));
      slot.bodyGroup.rotation.z = pitch;

      slot.coilP1.visible = d.ownerId === 0;
      slot.coilP2.visible = d.ownerId === 1;
      const activeCoil = d.ownerId === 0 ? slot.coilP1 : slot.coilP2;

      const boing =
        Math.sin(d.sinceBounce * 40) * Math.exp(-d.sinceBounce * 7) * 0.54;
      const flight = spent
        ? Math.sin(time * 30) * 0.2 * clamp01(d.stuckTimer / 0.55)
        : Math.sin(time * 22 + d.id) * 0.1;
      const axial = Math.max(0.42, 1 + boing + flight + launchStretch);
      const radial = 1 / Math.sqrt(axial);

      activeCoil.scale.set(axial, radial, radial);
      activeCoil.rotation.x = spent ? d.id * 1.3 : time * 15 + d.id;

      const alpha = spent ? clamp01(d.stuckTimer / 0.3) : 1;
      slot.mat.opacity = alpha;
      slot.trail.visible = !spent && trailScale > 0.12;
      if (!spent) {
        slot.trail.scale.set(trailScale, 1, 1);
        slot.trailMat.color.set(d.color);
      }

      const renderFloorY = this.surfaceY(renderX, renderZ);
      const renderFurnY = getJumpableSurfaceAt(
        engine.arena,
        { x: renderX, y: renderZ },
        0
      );
      const renderSurfY = Math.max(
        renderFloorY,
        renderY >= renderFurnY - 4 ? renderFurnY : 0
      );
      const heightAboveSurf = Math.max(0, renderY - renderSurfY);
      slot.shadow.visible = !spent;
      slot.shadow.position.set(2.5, -renderY + renderSurfY + 0.14, 3.0);
      slot.shadow.scale.setScalar(Math.max(0.55, 1.0 - heightAboveSurf * 0.0045));
      slot.shadowMat.opacity = Math.max(0.2, 0.58 - heightAboveSurf * 0.0045);
    }

    for (let i = darts.length; i < this.springSlots.length; i++) {
      this.springSlots[i].group.visible = false;
    }

    // Advance & fade 3D throw-release pop rings
    for (let i = this.throwRings.length - 1; i >= 0; i--) {
      const r = this.throwRings[i];
      r.life += simDt;
      if (r.life >= r.max) {
        this.root.remove(r.mesh);
        r.mat.dispose();
        this.throwRings.splice(i, 1);
        continue;
      }
      const k = r.life / r.max;
      const expand = 5.5 + 14.5 * (1 - Math.pow(1 - k, 3));
      r.mesh.scale.setScalar(expand);
      r.mat.opacity = 0.88 * (1 - k);
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Glossy Translucent Water Balloons
  // ---------------------------------------------------------------------------

  private ensureBalloonSlot(index: number): BalloonSlot {
    while (this.balloonSlots.length <= index) {
      const group = new THREE.Group();
      const blobGroup = new THREE.Group();

      const innerMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#0e70e0',
          emissive: '#073575',
          emissiveIntensity: 0.35,
          roughness: 0.12,
          transparent: true,
          opacity: 0.68,
        })
      );
      const innerWater = new THREE.Mesh(this.balloonGeo, innerMat);
      innerWater.scale.set(0.82, 0.76, 0.82);
      innerWater.position.y = -0.08;
      blobGroup.add(innerWater);

      const outerMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#52ccff',
          emissive: '#1054a3',
          emissiveIntensity: 0.26,
          roughness: 0.03,
          metalness: 0.0,
          ior: 1.38,
          reflectivity: 1.0,
          envMapIntensity: 1.75,
          clearcoat: 1.0,
          clearcoatRoughness: 0.02,
          sheen: 0.4,
          sheenColor: new THREE.Color('#ffffff'),
          transparent: true,
          opacity: 0.78,
          depthWrite: false,
        })
      );
      const outerShell = new THREE.Mesh(this.balloonGeo, outerMat);
      outerShell.castShadow = true;
      blobGroup.add(outerShell);

      const knotMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#257fd9',
          roughness: 0.28,
        })
      );
      const knot = new THREE.Mesh(
        this.track(new THREE.ConeGeometry(0.22, 0.26, 10)),
        knotMat
      );
      knot.rotation.x = Math.PI;
      knot.position.y = 1.14;
      const knotLip = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(0.14, 0.06, 8, 12)),
        knotMat
      );
      knotLip.rotation.x = Math.PI / 2;
      knotLip.position.y = 1.24;
      blobGroup.add(knot, knotLip);

      group.add(blobGroup);

      const shadow = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(42, 42)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: this.shadowTex,
            transparent: true,
            opacity: 0.65,
            depthWrite: false,
          })
        )
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(2.5, 0.1, 3.5);
      group.add(shadow);

      const glow = new THREE.Mesh(
        this.track(new THREE.CircleGeometry(46, 28)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: '#47c4ff',
            transparent: true,
            opacity: 0.18,
            depthWrite: false,
          })
        )
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = 0.08;
      group.add(glow);

      const warnRing = new THREE.Mesh(
        new THREE.RingGeometry(88, 90.5, 48),
        this.track(
          new THREE.MeshBasicMaterial({
            color: '#34a0f7',
            transparent: true,
            opacity: 0.38,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        )
      );
      warnRing.rotation.x = -Math.PI / 2;
      warnRing.position.y = 0.14;
      group.add(warnRing);

      this.root.add(group);
      this.balloonSlots.push({
        group,
        blobGroup,
        innerWater,
        shadow,
        glow,
        warnRing,
        lastBlastRadius: 90,
      });
    }
    return this.balloonSlots[index];
  }

  private updateBalloons(
    bombs: BombEntity[],
    blastRadius: number,
    time: number
  ): void {
    for (let i = 0; i < bombs.length; i++) {
      const b = bombs[i];
      const slot = this.ensureBalloonSlot(i);
      slot.group.visible = true;
      const surfY = this.surfaceY(b.pos.x, b.pos.y);
      slot.group.position.set(b.pos.x, surfY, b.pos.y);

      const drop =
        b.spawnAnimTimer > 0 ? Math.pow(b.spawnAnimTimer / 0.25, 2) * 140 : 0;
      const landed = 1 - clamp01(drop / 140);
      const r = b.radius * 0.92;

      const wobA = Math.sin(b.pulsePhase * 1.42);
      const wobB = Math.cos(b.pulsePhase * 1.13 + 0.7);
      const landSquash =
        b.spawnAnimTimer > 0 && b.spawnAnimTimer < 0.08 ? 0.8 : 1.0;

      const sx = ((1 + wobA * 0.075) / Math.sqrt(landSquash)) * r;
      const sy = (1 - wobA * 0.085) * landSquash * r;
      const sz = ((1 + wobB * 0.07) / Math.sqrt(landSquash)) * r;

      slot.blobGroup.position.set(0, r * 0.95 + drop, 0);
      slot.blobGroup.scale.set(sx, sy, sz);
      slot.innerWater.rotation.z = wobA * 0.24;
      slot.innerWater.rotation.x = wobB * 0.18;

      const shScale = 0.55 + 0.45 * landed;
      slot.shadow.scale.setScalar(shScale);
      (slot.glow.material as THREE.MeshBasicMaterial).opacity =
        (0.15 + Math.sin(b.pulsePhase) * 0.05) * landed;

      if (Math.abs(slot.lastBlastRadius - blastRadius) > 0.5) {
        slot.lastBlastRadius = blastRadius;
        slot.warnRing.geometry.dispose();
        slot.warnRing.geometry = new THREE.RingGeometry(
          Math.max(4, blastRadius - 2.2),
          blastRadius,
          48
        );
      }
      (slot.warnRing.material as THREE.MeshBasicMaterial).opacity =
        (0.28 + Math.sin(time * 4 + b.id) * 0.08) * landed;
    }

    for (let i = bombs.length; i < this.balloonSlots.length; i++) {
      this.balloonSlots[i].group.visible = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 2b. Churu-Style 3D Cat Treat Sticks (Sealed -> Claw-Opened -> Squeezed Puree)
  // ---------------------------------------------------------------------------

  private ensureTreatSlot(index: number): TreatSlot {
    while (this.treatSlots.length <= index) {
      const group = new THREE.Group();
      const stickGroup = new THREE.Group();
      const plumpGroup = new THREE.Group();

      const initPalette = TREAT_FLAVOR_COLORS.salmon;
      const foilMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: initPalette.foil,
          emissive: initPalette.foilEmissive,
          emissiveIntensity: 0.22,
          roughness: 0.22,
          metalness: 0.28,
          clearcoat: 0.72,
          clearcoatRoughness: 0.14,
        })
      );
      const creamLabelMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#fff8ec',
          roughness: 0.35,
          metalness: 0.05,
        })
      );
      const accentMat = this.track(
        new THREE.MeshStandardMaterial({
          color: initPalette.accent,
          roughness: 0.3,
          metalness: 0.12,
        })
      );
      const crimpMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#e5e9f0',
          roughness: 0.25,
          metalness: 0.65,
        })
      );
      const pureeMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: initPalette.puree,
          emissive: initPalette.puree,
          emissiveIntensity: 0.14,
          roughness: 0.18,
          metalness: 0.0,
          clearcoat: 0.9,
          clearcoatRoughness: 0.1,
        })
      );

      // Main plump pillow-pouch tube
      const tubeMesh = new THREE.Mesh(this.treatTubeGeo, foilMat);
      tubeMesh.castShadow = true;
      tubeMesh.receiveShadow = true;
      plumpGroup.add(tubeMesh);

      // Cute glossy cream center packaging label wrap + flavor stripe
      const labelGeo = this.track(new THREE.CylinderGeometry(5.3, 5.1, 10.5, 18, 1, true));
      labelGeo.rotateZ(Math.PI / 2);
      const labelMesh = new THREE.Mesh(labelGeo, creamLabelMat);
      labelMesh.scale.set(1, 0.62, 1.15);
      labelMesh.position.set(0.5, 0.25, 0);
      plumpGroup.add(labelMesh);

      const stripeGeo = this.track(new THREE.BoxGeometry(3.4, 1.2, 8.2));
      const stripeMesh = new THREE.Mesh(stripeGeo, accentMat);
      stripeMesh.position.set(0.5, 3.0, 0);
      plumpGroup.add(stripeMesh);

      stickGroup.add(plumpGroup);

      // Flattened empty-foil section that stays behind as the cat squeezes/licks the treat
      const squeezedTail = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(1, 0.75, 10.6)),
        foilMat
      );
      squeezedTail.position.set(-13.5, -1.6, 0);
      squeezedTail.visible = false;
      stickGroup.add(squeezedTail);

      // Crimped silver tail seal at the back (-X)
      const tailCrimp = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(3.2, 0.9, 11.4)),
        crimpMat
      );
      tailCrimp.position.set(-14.6, -1.4, 0);
      stickGroup.add(tailCrimp);

      // SEALED state: intact metallic tear-off top cap with golden tear notch line at +X
      const sealedCap = new THREE.Group();
      const capTab = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(4.4, 1.15, 10.4)),
        crimpMat
      );
      capTab.position.set(15.2, -0.3, 0);
      const tearLine = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(0.95, 1.65, 10.8)),
        accentMat
      );
      tearLine.position.set(13.1, -0.25, 0);
      sealedCap.add(capTab, tearLine);
      stickGroup.add(sealedCap);

      // OPENED state: torn open dark foil lip + glossy creamy puree dollop oozing out at +X!
      const openedGroup = new THREE.Group();
      const openRim = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(3.5, 4.1, 1.8, 14)),
        this.track(new THREE.MeshStandardMaterial({ color: '#3b242c', roughness: 0.6 }))
      );
      openRim.rotation.z = Math.PI / 2;
      openRim.scale.set(1, 0.62, 1.15);
      openRim.position.set(13.2, 0.1, 0);
      openedGroup.add(openRim);

      const pureeBlob = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(1, 16, 12)),
        pureeMat
      );
      pureeBlob.position.set(15.6, 0.35, 0);
      pureeBlob.scale.set(4.8, 2.75, 4.0);
      pureeBlob.castShadow = true;
      openedGroup.add(pureeBlob);

      openedGroup.visible = false;
      stickGroup.add(openedGroup);

      stickGroup.position.y = 3.6;
      group.add(stickGroup);

      const shadow = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(42, 22)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: this.shadowTex,
            transparent: true,
            opacity: 0.62,
            depthWrite: false,
          })
        )
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(1.5, 0.1, 2.2);
      group.add(shadow);

      const glowRingMat = this.track(
        new THREE.MeshBasicMaterial({
          color: '#ffd166',
          transparent: true,
          opacity: 0.42,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const glowRing = new THREE.Mesh(
        this.track(new THREE.RingGeometry(19.5, 22.0, 36)),
        glowRingMat
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.14;
      group.add(glowRing);

      this.root.add(group);
      this.treatSlots.push({
        group,
        stickGroup,
        plumpGroup,
        squeezedTail,
        foilMat,
        accentMat,
        pureeMat,
        sealedCap,
        openedGroup,
        pureeBlob,
        shadow,
        glowRing,
        glowRingMat,
        flavor: 'salmon',
      });
    }
    return this.treatSlots[index];
  }

  private updateTreatSticks(treats: TreatStickEntity[], time: number): void {
    for (let i = 0; i < treats.length; i++) {
      const t = treats[i];
      const slot = this.ensureTreatSlot(i);
      slot.group.visible = true;

      if (slot.flavor !== t.flavor) {
        slot.flavor = t.flavor;
        const pal = TREAT_FLAVOR_COLORS[t.flavor];
        slot.foilMat.color.set(pal.foil);
        slot.foilMat.emissive.set(pal.foilEmissive);
        slot.accentMat.color.set(pal.accent);
        slot.pureeMat.color.set(pal.puree);
        slot.pureeMat.emissive.set(pal.puree);
      }

      const surfY = this.surfaceY(t.pos.x, t.pos.y);
      slot.group.position.set(t.pos.x, surfY, t.pos.y);
      slot.group.rotation.set(0, -t.angle, 0);

      // Pop-in drop on spawn & celebratory wiggle on rip-open
      const drop =
        t.spawnAnimTimer > 0 ? Math.pow(t.spawnAnimTimer / 0.28, 2) * 110 : 0;
      const landed = 1 - clamp01(drop / 110);
      const ripShake =
        t.openAnimTimer > 0
          ? Math.sin(t.openAnimTimer * 52) * (t.openAnimTimer / 0.28) * 0.24
          : 0;
      const lickWiggle =
        t.activeEaters > 0 ? Math.sin(time * 24 + t.id) * 0.08 : 0;

      // Subtle inviting float-wiggle when sealed, steady on floor when opened
      const idleRock = !t.opened ? Math.sin(t.pulsePhase) * 0.06 : 0;
      slot.stickGroup.position.set(0, 3.6 + drop, 0);
      slot.stickGroup.rotation.set(idleRock + lickWiggle, ripShake, ripShake * 0.5);
      slot.stickGroup.scale.setScalar(0.85 + 0.15 * landed);

      // Progressive squeeze-out visual as food `amount` goes maxAmount -> 0
      const amt = clamp01(t.amount / Math.max(1, t.maxAmount));
      const plumpLen = 0.22 + 0.78 * amt;
      const plumpHeight = 0.38 + 0.62 * Math.sqrt(amt);
      slot.plumpGroup.scale.set(plumpLen, plumpHeight, 0.88 + 0.12 * amt);
      // Pin the front (+13.5) edge of the plump pouch at the open tip while squeezing from behind!
      slot.plumpGroup.position.set(13.5 * (1 - plumpLen), -(1 - plumpHeight) * 1.4, 0);

      const emptyLen = 27 * (1 - plumpLen);
      if (emptyLen > 0.6) {
        slot.squeezedTail.visible = true;
        slot.squeezedTail.scale.set(emptyLen, 1, 1);
        slot.squeezedTail.position.set(-13.5 + emptyLen * 0.5, -1.65, 0);
      } else {
        slot.squeezedTail.visible = false;
      }

      slot.sealedCap.visible = !t.opened;
      slot.openedGroup.visible = t.opened;

      if (t.opened) {
        const pureePulse =
          t.activeEaters > 0
            ? 1 + Math.sin(time * 25 + t.id) * 0.16
            : 1 + Math.sin(t.pulsePhase * 1.4) * 0.05;
        const pureeAmtScale = 0.45 + 0.55 * Math.sqrt(amt);
        slot.pureeBlob.scale.set(
          4.8 * pureeAmtScale * pureePulse,
          2.75 * pureeAmtScale / Math.sqrt(pureePulse),
          4.0 * pureeAmtScale * pureePulse
        );
      }

      slot.shadow.scale.setScalar(0.55 + 0.45 * landed);
      if (t.opened) {
        slot.glowRingMat.color.set(t.activeEaters > 0 ? '#ffe66d' : '#80ed99');
        slot.glowRingMat.opacity =
          (t.activeEaters > 0
            ? 0.52 + Math.sin(time * 12) * 0.15
            : 0.34 + Math.sin(t.pulsePhase) * 0.1) * landed;
      } else {
        slot.glowRingMat.color.set('#ffd166');
        slot.glowRingMat.opacity = (0.24 + Math.sin(t.pulsePhase) * 0.09) * landed;
      }
    }

    for (let i = treats.length; i < this.treatSlots.length; i++) {
      this.treatSlots[i].group.visible = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Water Balloon Splashes & Drying Wet Puddles
  // ---------------------------------------------------------------------------

  private detectAndSpawnSplashes(
    engine: GameEngine,
    onBalloonSplashCat?: (playerId: PlayerId) => void
  ): void {
    for (const ex of engine.explosions) {
      if (this.seenExplosions.has(ex)) continue;
      this.seenExplosions.add(ex);

      for (const p of engine.players) {
        if (
          p.z <= 76 &&
          Math.hypot(p.pos.x - ex.pos.x, p.pos.y - ex.pos.y) <=
            ex.radius + p.radius
        ) {
          onBalloonSplashCat?.(p.id);
        }
      }

      const pMat = new THREE.MeshPhysicalMaterial({
        color: '#6ecaff',
        roughness: 0.02,
        metalness: 0.04,
        ior: 1.33,
        envMapIntensity: 1.85,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      });
      const puddleMesh = new THREE.Mesh(this.puddleGeo, pMat);
      puddleMesh.rotation.x = -Math.PI / 2;
      puddleMesh.rotation.z = Math.random() * Math.PI;
      const pr = ex.radius * 0.68;
      puddleMesh.scale.set(pr, pr * 0.84, 1);
      const pSurfY = this.surfaceY(ex.pos.x, ex.pos.y);
      puddleMesh.position.set(ex.pos.x, pSurfY + 0.09, ex.pos.y);
      this.root.add(puddleMesh);
      this.puddles.push({ mesh: puddleMesh, mat: pMat, life: 0, max: 10 });
      if (this.puddles.length > 20) {
        const old = this.puddles.shift();
        if (old) {
          this.root.remove(old.mesh);
          old.mat.dispose();
        }
      }

      for (let i = 0; i < 22; i++) {
        if (this.droplets.length >= this.maxDroplets) this.droplets.shift();
        const ang = (i / 22) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
        const spd = 75 + Math.random() * 190;
        this.droplets.push({
          x: ex.pos.x + Math.cos(ang) * 8,
          y: 8 + Math.random() * 10,
          z: ex.pos.y + Math.sin(ang) * 8,
          vx: Math.cos(ang) * spd,
          vy: 145 + Math.random() * 175,
          vz: Math.sin(ang) * spd,
          r: 2.6 + Math.random() * 3.0,
          life: 0,
          max: 0.45 + Math.random() * 0.28,
        });
      }
    }
  }

  private ensureSplashDome(index: number) {
    while (this.splashDomes.length <= index) {
      const group = new THREE.Group();
      const domeMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#9ee0ff',
          emissive: '#3898e8',
          emissiveIntensity: 0.35,
          roughness: 0.08,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const dome = new THREE.Mesh(
        this.track(
          new THREE.SphereGeometry(
            1,
            22,
            14,
            0,
            Math.PI * 2,
            0,
            Math.PI * 0.52
          )
        ),
        domeMat
      );
      group.add(dome);

      const rippleMat = this.track(
        new THREE.MeshBasicMaterial({
          color: '#e6f8ff',
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const ripple = new THREE.Mesh(
        this.track(new THREE.RingGeometry(0.88, 1.0, 36)),
        rippleMat
      );
      ripple.rotation.x = -Math.PI / 2;
      ripple.position.y = 0.2;
      group.add(ripple);

      this.root.add(group);
      this.splashDomes.push({ group, dome, domeMat, ripple, rippleMat });
    }
    return this.splashDomes[index];
  }

  private updateSplashesAndPuddles(engine: GameEngine, simDt: number): void {
    for (let i = 0; i < engine.explosions.length; i++) {
      const ex = engine.explosions[i];
      const slot = this.ensureSplashDome(i);
      slot.group.visible = true;
      slot.group.position.set(
        ex.pos.x,
        this.surfaceY(ex.pos.x, ex.pos.y),
        ex.pos.y
      );

      const t = clamp01(ex.timer / Math.max(0.01, ex.duration));
      const fade = 1 - t;
      const rad = ex.radius * (0.28 + 0.65 * Math.sqrt(t));
      const domeH = ex.radius * (0.35 + 0.35 * Math.sin(t * Math.PI));

      slot.dome.scale.set(rad, domeH, rad);
      slot.domeMat.opacity = 0.62 * fade;

      const ripR = ex.radius * (0.25 + 0.95 * (1 - Math.pow(1 - t, 3)));
      slot.ripple.scale.setScalar(ripR);
      slot.rippleMat.opacity = 0.85 * fade;
    }
    for (let i = engine.explosions.length; i < this.splashDomes.length; i++) {
      this.splashDomes[i].group.visible = false;
    }

    let activeDrops = 0;
    for (let i = this.droplets.length - 1; i >= 0; i--) {
      const d = this.droplets[i];
      d.life += simDt;
      if (d.life >= d.max || d.y < 0.5) {
        this.droplets.splice(i, 1);
        continue;
      }
      d.x += d.vx * simDt;
      d.y += d.vy * simDt;
      d.z += d.vz * simDt;
      d.vy -= 560 * simDt;

      const scale = d.r * (1 - 0.45 * (d.life / d.max));
      this.dummy.position.set(d.x, d.y, d.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(scale, scale * 1.22, scale);
      this.dummy.updateMatrix();
      this.dropletMesh.setMatrixAt(activeDrops++, this.dummy.matrix);
    }
    this.dropletMesh.count = activeDrops;
    if (activeDrops > 0) this.dropletMesh.instanceMatrix.needsUpdate = true;

    for (let i = this.puddles.length - 1; i >= 0; i--) {
      const p = this.puddles[i];
      p.life += simDt;
      if (p.life >= p.max) {
        this.root.remove(p.mesh);
        p.mat.dispose();
        this.puddles.splice(i, 1);
        continue;
      }
      const fade = clamp01(Math.min(p.life / 0.14, (p.max - p.life) / 3.0));
      p.mat.opacity = 0.48 * fade;
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Realistic 3D 4-Claw Diagonal Scratch Blades + Flying Fur-Tuft Hit Bursts
  // ---------------------------------------------------------------------------

  private readonly ribbonPtsX = new Float32Array(CLAW_SEGS + 1);
  private readonly ribbonPtsY = new Float32Array(CLAW_SEGS + 1);
  private readonly ribbonPtsZ = new Float32Array(CLAW_SEGS + 1);

  private write4ClawRibbonGeometry(
    buf: ClawScratchRig['outerBuf'],
    facingAngle: number,
    arcRad: number,
    range: number,
    side: -1 | 1,
    rakeProgress: number,
    sweepHead: number,
    maxHalfWidth: number
  ): void {
    const arr = buf.positions;
    const vertsPerClaw = (CLAW_SEGS + 1) * 2;

    const headFrac = clamp01(sweepHead);
    const tailFrac = Math.pow(clamp01((rakeProgress - 0.22) / 0.78), 1.4);
    const spanFrac = Math.max(0.05, headFrac - tailFrac);

    const halfArc = arcRad * 0.52;

    // Transform world camera direction (0, 0.725, 0.688) into rig local space (rotated by +facingAngle)
    // so the 4 claw-gouge blades always face broadside toward the camera from ANY facing angle!
    const cosF = Math.cos(facingAngle);
    const sinF = Math.sin(facingAngle);
    const camLocalX = 0.688 * sinF;
    const camLocalY = 0.725;
    const camLocalZ = 0.688 * cosF;
    const startAng = side * halfArc;
    const endAng = -side * halfArc;

    // 4 spread feline claws: middle two claws reach slightly further, staggered in 3D height & radius
    const clawDr = [-9.0, -3.0, 3.0, 9.0];
    const clawDh = [6.6, 2.2, -2.2, -6.6];
    const clawLag = [0.035, 0.0, 0.012, 0.048];

    const ptsX = this.ribbonPtsX;
    const ptsY = this.ribbonPtsY;
    const ptsZ = this.ribbonPtsZ;

    for (let c = 0; c < CLAW_COUNT; c++) {
      const base = c * vertsPerClaw;
      const lag = clawLag[c];
      const f0 = clamp01(tailFrac + lag * 0.45);
      const f1 = Math.max(f0 + 0.035, clamp01(headFrac - lag));

      const rBase = Math.max(24, range - 11 + clawDr[c] * 0.88);
      const dh = clawDh[c];

      for (let s = 0; s <= CLAW_SEGS; s++) {
        const u = s / CLAW_SEGS;
        const f = f0 + (f1 - f0) * u;
        const ang = startAng + (endAng - startAng) * f;
        const r = rBase * (0.86 + 0.17 * Math.sin(f * Math.PI));
        const centerY =
          THREE.MathUtils.lerp(30, 11, f) + dh + Math.sin(f * Math.PI) * 4.5;
        ptsX[s] = Math.cos(ang) * r;
        ptsY[s] = centerY;
        ptsZ[s] = Math.sin(ang) * r;
      }

      for (let s = 0; s <= CLAW_SEGS; s++) {
        const u = s / CLAW_SEGS;
        const cx = ptsX[s];
        const centerY = ptsY[s];
        const cz = ptsZ[s];

        const sPrev = Math.max(0, s - 1);
        const sNext = Math.min(CLAW_SEGS, s + 1);
        const tx = ptsX[sNext] - ptsX[sPrev];
        const ty = ptsY[sNext] - ptsY[sPrev];
        const tz = ptsZ[sNext] - ptsZ[sPrev];

        // Cross(tangent, camLocal) -> view-aligned razor ribbon normal!
        let nx = ty * camLocalZ - tz * camLocalY;
        let ny = tz * camLocalX - tx * camLocalZ;
        let nz = tx * camLocalY - ty * camLocalX;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        const taper =
          Math.sin(Math.pow(u, 0.62) * Math.PI) *
          (0.35 + 0.65 * Math.min(1, spanFrac * 2.2));
        const hw = maxHalfWidth * taper;

        const vIdx = (base + s * 2) * 3;
        arr[vIdx] = cx + nx * hw;
        arr[vIdx + 1] = centerY + ny * hw;
        arr[vIdx + 2] = cz + nz * hw;

        arr[vIdx + 3] = cx - nx * hw;
        arr[vIdx + 4] = centerY - ny * hw;
        arr[vIdx + 5] = cz - nz * hw;
      }
    }

    buf.posAttr.needsUpdate = true;
  }

  private spawnMeleeFurHitBurst(
    engine: GameEngine,
    attackerId: PlayerId,
    victimId: PlayerId,
    scratchSide: -1 | 1
  ): void {
    const attacker = engine.players[attackerId];
    const victim = engine.players[victimId];
    const victimLook = BREEDS[victim.breed];

    const dx = victim.pos.x - attacker.pos.x;
    const dy = victim.pos.y - attacker.pos.y;
    const dist = Math.hypot(dx, dy) || 1;
    const nx = dx / dist;
    const ny = dy / dist;
    // Lateral rake vector matching the direction the paw scratched across the victim!
    const rakeDirX = -ny * -scratchSide;
    const rakeDirZ = nx * -scratchSide;

    const hitX = victim.pos.x - nx * victim.radius * 0.35;
    const hitZ = victim.pos.y - ny * victim.radius * 0.35;
    const hitY = Math.max(this.surfaceY(hitX, hitZ), victim.z) + 22;

    // 1. Crisp 3D 4-claw impact gash flash across the victim cat!
    const gashGroup = new THREE.Group();
    gashGroup.position.set(hitX, hitY, hitZ);
    // Face upward/camera and tilt diagonally along the paw scratch
    gashGroup.rotation.y = -attacker.facingAngle + Math.PI / 2;
    gashGroup.rotation.x = -0.65;
    gashGroup.rotation.z = scratchSide * 0.48;

    const gashMat = new THREE.MeshBasicMaterial({
      color: '#fffef5',
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let k = 0; k < 4; k++) {
      const blade = new THREE.Mesh(this.gashBladeGeo, gashMat);
      blade.position.y = (k - 1.5) * 4.2;
      blade.scale.set(k === 1 || k === 2 ? 1.18 : 0.92, 1.0, 1.0);
      gashGroup.add(blade);
    }
    this.root.add(gashGroup);
    this.impactGashes.push({ group: gashGroup, mat: gashMat, life: 0, max: 0.2 });

    // 2. Puff of 22 fluffy 3D plush fur tufts in the victim cat's actual coat colors!
    const palette = [
      victimLook.furLight,
      victimLook.furMid,
      victimLook.belly,
      victimLook.point ?? victimLook.stripe ?? victimLook.furDark,
    ];
    for (let i = 0; i < 22; i++) {
      if (this.furTufts.length >= this.maxFurTufts) this.furTufts.shift();
      const spreadA = (Math.random() - 0.5) * 160;
      const outSpd = 85 + Math.random() * 165;
      const rakeSpd = 105 + Math.random() * 175;
      this.furTufts.push({
        x: hitX + (Math.random() - 0.5) * 16,
        y: hitY + (Math.random() - 0.5) * 14,
        z: hitZ + (Math.random() - 0.5) * 16,
        vx: nx * outSpd + rakeDirX * rakeSpd + spreadA,
        vy: 110 + Math.random() * 185,
        vz: ny * outSpd + rakeDirZ * rakeSpd + (Math.random() - 0.5) * 160,
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
        vrx: (Math.random() - 0.5) * 18,
        vry: (Math.random() - 0.5) * 18,
        scale: 1.55 + Math.random() * 1.25,
        color: new THREE.Color(palette[i % palette.length]),
        life: 0,
        max: 0.62 + Math.random() * 0.36,
      });
    }
  }

  private updateClawScratchesAndFurHits(
    engine: GameEngine,
    simDt: number,
    scratchInfos: [ActiveCatScratchInfo, ActiveCatScratchInfo]
  ): void {
    // 1. Trigger a fresh 4-claw 3D scratch rig whenever a player performs a melee slash
    for (const sl of engine.slashes) {
      if (!this.seenSlashes.has(sl)) {
        this.seenSlashes.add(sl);
        const rig = this.scratchRigs[sl.ownerId];
        const info = scratchInfos[sl.ownerId];
        rig.active = true;
        rig.x = sl.pos.x;
        rig.y = sl.pos.y;
        rig.surfaceY = Math.max(this.surfaceY(sl.pos.x, sl.pos.y), sl.z);
        rig.facingAngle = sl.angle;
        rig.arcRad = sl.arcRad;
        rig.range = sl.range;
        rig.side = info.active ? info.side : 1;
        rig.color = sl.ownerId === 0 ? '#e62e4d' : '#168fe8';
        rig.duration = 0.36;
        // Sync initial progress if slash was already partially elapsed (e.g. frozen snapshot)
        rig.timer =
          clamp01(sl.timer / Math.max(0.01, sl.duration)) * (rig.duration * 0.54);
      }
    }

    // 2. Detect melee hit on opponent -> burst of breed-colored flying fur tufts + 4-claw gash!
    for (const p of engine.players) {
      const lost = this.prevPlayerHp[p.id] - p.hp;
      if (lost > 0.5) {
        const otherId: PlayerId = p.id === 0 ? 1 : 0;
        const otherScratching =
          scratchInfos[otherId].active ||
          this.scratchRigs[otherId].active ||
          engine.slashes.some((s) => s.ownerId === otherId);
        // Only spawn fur-scratch burst if a cat actually scratched them (not just a distant water balloon)
        const dist = Math.hypot(
          p.pos.x - engine.players[otherId].pos.x,
          p.pos.y - engine.players[otherId].pos.y
        );
        if (otherScratching && dist <= engine.config.meleeRange + p.radius + 36) {
          this.spawnMeleeFurHitBurst(
            engine,
            otherId,
            p.id,
            scratchInfos[otherId].side
          );
        }
      }
      this.prevPlayerHp[p.id] = p.hp;
    }

    // 3. Advance & deform both players' 3D 4-claw scratch blades
    for (const rig of this.scratchRigs) {
      if (!rig.active) {
        rig.group.visible = false;
        continue;
      }

      rig.timer += simDt;
      if (rig.timer >= rig.duration) {
        rig.active = false;
        rig.group.visible = false;
        continue;
      }

      // Follow attacker slightly during lunge & vertical jumps so the 4 claw trails stay locked to the paw!
      const owner = engine.players[rig.ownerId];
      const opp = engine.players[rig.ownerId === 0 ? 1 : 0];
      rig.x = THREE.MathUtils.lerp(rig.x, owner.pos.x, Math.min(1, simDt * 18));
      rig.y = THREE.MathUtils.lerp(rig.y, owner.pos.y, Math.min(1, simDt * 18));
      rig.surfaceY = Math.max(this.surfaceY(rig.x, rig.y), owner.z);

      // Subtle vertical slash tilt toward opponent when fighting across different heights (table <-> floor)
      const oppDist = Math.hypot(opp.pos.x - owner.pos.x, opp.pos.y - owner.pos.y);
      const heightDiff = opp.z - owner.z;
      const crossHeightTilt =
        oppDist <= rig.range + opp.radius + 40 && Math.abs(heightDiff) > 8
          ? THREE.MathUtils.clamp(Math.atan2(heightDiff, Math.max(36, oppDist)) * 0.65, -0.45, 0.45)
          : 0;

      const progress = clamp01(rig.timer / rig.duration);
      // Wait for the cat's ~13% wind-up coil before emitting the 4 claw-slash ribbons,
      // then lock the leading tip directly to the cat's physical paw sweep curve!
      if (progress < 0.13) {
        rig.group.visible = false;
        continue;
      }
      const rakeProgress = clamp01((progress - 0.13) / 0.87);
      const rSweep = clamp01((progress - 0.13) / 0.55);
      const sweepHead =
        rSweep < 0.5
          ? 2 * rSweep * rSweep
          : 1 - Math.pow(-2 * rSweep + 2, 2) / 2;
      const fade = Math.pow(1 - rakeProgress, 0.72);

      rig.group.visible = true;
      rig.group.position.set(rig.x, rig.surfaceY, rig.y);
      rig.group.rotation.set(0, -rig.facingAngle, crossHeightTilt);

      this.write4ClawRibbonGeometry(
        rig.outerBuf,
        rig.facingAngle,
        rig.arcRad,
        rig.range,
        rig.side,
        rakeProgress,
        sweepHead,
        2.65 * fade + 0.35
      );
      this.write4ClawRibbonGeometry(
        rig.coreBuf,
        rig.facingAngle,
        rig.arcRad,
        rig.range,
        rig.side,
        rakeProgress,
        sweepHead,
        1.08 * fade + 0.16
      );

      rig.outerMat.color.set(rig.color);
      rig.outerMat.opacity = 0.88 * fade;
      rig.coreMat.opacity = 0.98 * fade;
    }

    // 4. Update on-hit 4-claw gash flashes
    for (let i = this.impactGashes.length - 1; i >= 0; i--) {
      const g = this.impactGashes[i];
      g.life += simDt;
      if (g.life >= g.max) {
        this.root.remove(g.group);
        g.mat.dispose();
        this.impactGashes.splice(i, 1);
        continue;
      }
      const k = g.life / g.max;
      g.group.scale.setScalar(0.8 + 0.55 * (1 - Math.pow(1 - k, 3)));
      g.mat.opacity = 0.95 * (1 - k);
    }

    // 5. Update flying plush fur tufts (air drag + gentle gravity float!)
    let activeTufts = 0;
    for (let i = this.furTufts.length - 1; i >= 0; i--) {
      const f = this.furTufts[i];
      f.life += simDt;
      const floorY = this.surfaceY(f.x, f.z) + 1.0;
      if (f.life >= f.max) {
        this.furTufts.splice(i, 1);
        continue;
      }

      // Lightweight plush fluff has high air resistance and floats softly!
      const drag = Math.exp(-simDt * 5.2);
      f.vx *= drag;
      f.vz *= drag;
      f.vy = f.vy * drag - 150 * simDt;

      f.x += f.vx * simDt;
      f.y = Math.max(floorY, f.y + f.vy * simDt);
      f.z += f.vz * simDt;
      if (f.y > floorY + 0.2) {
        f.rx += f.vrx * simDt;
        f.ry += f.vry * simDt;
      }

      const fadeScale = f.scale * (1 - 0.65 * Math.pow(f.life / f.max, 2));
      this.dummy.position.set(f.x, f.y, f.z);
      this.dummy.rotation.set(f.rx, f.ry, f.rz);
      this.dummy.scale.setScalar(Math.max(0.1, fadeScale));
      this.dummy.updateMatrix();
      this.furTuftMesh.setMatrixAt(activeTufts, this.dummy.matrix);
      this.furTuftMesh.setColorAt(activeTufts, f.color);
      activeTufts++;
    }
    this.furTuftMesh.count = activeTufts;
    if (activeTufts > 0) {
      this.furTuftMesh.instanceMatrix.needsUpdate = true;
      if (this.furTuftMesh.instanceColor) {
        this.furTuftMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Pooled Engine Particles
  // ---------------------------------------------------------------------------

  private updateParticles(engine: GameEngine): void {
    const count = Math.min(this.maxParticles, engine.particles.length);
    this.particleMesh.count = count;
    for (let i = 0; i < count; i++) {
      const pt = engine.particles[i];
      const progress = clamp01(pt.timer / Math.max(0.01, pt.duration));
      const life = 1 - progress;
      const burst = pt.alpha >= 0.85;
      const surfY = Math.max(this.surfaceY(pt.pos.x, pt.pos.y), pt.z ?? 0);
      const yHeight = surfY + (burst ? 4 + 20 * life * life : 3 + progress * 6);
      const rad = pt.radius * (0.45 + 0.65 * life);

      this.dummy.position.set(pt.pos.x, yHeight, pt.pos.y);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(Math.max(0.2, rad));
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);

      this.colorScratch.set(pt.color).multiplyScalar(0.55 + 0.45 * life);
      this.particleMesh.setColorAt(i, this.colorScratch);
    }
    if (count > 0) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public dispose(): void {
    this.clearTransient();
    for (const b of this.balloonSlots) {
      b.warnRing.geometry.dispose();
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
