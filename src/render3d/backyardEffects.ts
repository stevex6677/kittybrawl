import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { BACKYARD, type SprinklerEntity } from '../backyard';
import { circleIntersectsRect } from '../arena';
import type { GameEngine } from '../engine';
import type { ArenaMap, AutomaticFeederEntity, TreatStickEntity } from '../types';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

const MAX_DROPS = 900;
const MAX_MIST = 240;
const MAX_SPLASH_RINGS = 64;
const STREAM_SEGS = 20;

interface BallisticDrop {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  size: number;
  glint: boolean;
  splashOnly: boolean;
}

interface MistPuff {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  maxAge: number;
  startSize: number;
  endSize: number;
}

interface GroundRipple {
  active: boolean;
  x: number;
  z: number;
  age: number;
  maxAge: number;
  maxRadius: number;
}

interface StreamRibbon {
  coreMesh: THREE.Mesh;
  coreGeo: THREE.BufferGeometry;
  sheathMesh: THREE.Mesh;
  sheathGeo: THREE.BufferGeometry;
}

interface SprinklerRig {
  root: THREE.Group;
  hoseMesh: THREE.Mesh;
  turretPivot: THREE.Group;
  turretSpin: THREE.Group;
  hammerPivot: THREE.Group;
  rangeRing: THREE.Mesh;
  rangeRingMat: THREE.MeshBasicMaterial;
  warnPulseRing: THREE.Mesh;
  warnPulseMat: THREE.MeshBasicMaterial;
  hitRing: THREE.Mesh;
  hitRingMat: THREE.MeshBasicMaterial;
  streams: [StreamRibbon, StreamRibbon];
  wetTrailGroup: THREE.Group;
  wetSectors: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; age: number; maxAge: number; active: boolean }>;
  nextSectorIdx: number;
  lastTrailAngle: number;
  emitAccum: number;
  hammerKick: number;
  hammerTimer: number;
}

interface CatGrassRig {
  root: THREE.Group;
  clump: THREE.Group;
  blades: Array<{ mesh: THREE.Mesh; baseTilt: number; yaw: number; phase: number; heightScale: number }>;
  glowRingMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
}

interface GrilledItemSpec {
  mesh: THREE.Group;
  threshold: number;
  restPos: THREE.Vector3;
  restRotY: number;
}

function makeCuttingBoardTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const staves = ['#d89f63', '#cf9356', '#dfa96d', '#c98c4f', '#d59a5d', '#cc9053'];
  const w = S / staves.length;
  for (let i = 0; i < staves.length; i++) {
    g.fillStyle = staves[i];
    g.fillRect(i * w, 0, w, S);
    g.fillStyle = 'rgba(92, 52, 22, 0.25)';
    g.fillRect(i * w, 0, 1.5, S);
    for (let j = 0; j < 10; j++) {
      g.fillStyle = j % 2 === 0 ? 'rgba(255,238,205,0.12)' : 'rgba(98,56,24,0.1)';
      g.fillRect(i * w + 4 + ((j * 3.7) % (w - 8)), 0, 1.5, S);
    }
  }
  g.strokeStyle = 'rgba(104, 58, 24, 0.42)';
  g.lineWidth = 5;
  g.beginPath();
  g.roundRect(16, 16, S - 32, S - 32, 24);
  g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft-edged gossamer water-mist / foam sprite texture for realistic airy lawn spray. */
function makeWaterMistTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  grad.addColorStop(0.32, 'rgba(220, 248, 255, 0.58)');
  grad.addColorStop(0.68, 'rgba(165, 232, 255, 0.22)');
  grad.addColorStop(1, 'rgba(150, 225, 255, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Translucent streaming water-jet texture with foamy streaks & sunlit glints along U. */
function makeWaterJetTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 64;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, W, H);

  // Soft transverse water-ribbon profile (bright translucent aqua core, misty edges)
  const vGrad = g.createLinearGradient(0, 0, 0, H);
  vGrad.addColorStop(0, 'rgba(190, 242, 255, 0)');
  vGrad.addColorStop(0.22, 'rgba(195, 244, 255, 0.45)');
  vGrad.addColorStop(0.5, 'rgba(248, 254, 255, 0.94)');
  vGrad.addColorStop(0.78, 'rgba(185, 240, 255, 0.45)');
  vGrad.addColorStop(1, 'rgba(190, 242, 255, 0)');
  g.fillStyle = vGrad;
  g.fillRect(0, 0, W, H);

  // Flowing sunlit filament highlights & aerated foam streaks along the stream
  for (let i = 0; i < 36; i++) {
    const x = (i * 47) % W;
    const y = 14 + ((i * 23) % (H - 28));
    const len = 24 + (i % 5) * 14;
    const rad = 1.6 + (i % 3) * 1.1;
    g.fillStyle = i % 2 === 0 ? 'rgba(255, 255, 255, 0.82)' : 'rgba(148, 232, 255, 0.52)';
    g.beginPath();
    g.ellipse(x, y, len * 0.5, rad, 0, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Builds a dynamic ribbon strip geometry with `STREAM_SEGS` segments along the parabolic water jet. */
function createRibbonGeometry(): THREE.BufferGeometry {
  const vertCount = (STREAM_SEGS + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];
  for (let i = 0; i <= STREAM_SEGS; i++) {
    const u = i / STREAM_SEGS;
    uvs[i * 4] = u * 3.5;
    uvs[i * 4 + 1] = 0;
    uvs[i * 4 + 2] = u * 3.5;
    uvs[i * 4 + 3] = 1;
    if (i < STREAM_SEGS) {
      const b = i * 2;
      indices.push(b, b + 1, b + 2);
      indices.push(b + 1, b + 3, b + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * Renders all animated Backyard 3D gameplay elements:
 *  - High-craft Brass Impact Lawn Sprinklers (detailed sled, coiled spring, snapping bronze rocker arm,
 *    snaking garden hose) + Realistic Ballistic 3D Water Physics (Coriolis-curved shimmering streams,
 *    velocity-aligned sparkling droplets, airy sunlit spray mist, wall splatter & lawn landing ripples!)
 *  - Weber-style Cherry-Red Kettle BBQ Grill + Butcher-Block Serving Platter
 *  - 20-blade V-folded swaying 3D Cat Grass tufts
 *  - Subtle warm drying steam near the BBQ grill
 */
export class BackyardEffects3D {
  public readonly root = new THREE.Group();

  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly sprinklerRigs: SprinklerRig[] = [];
  private readonly grassRigs: CatGrassRig[] = [];

  // Realistic water VFX pools (zero per-frame GC!)
  private readonly drops: BallisticDrop[] = [];
  private nextDropIdx = 0;
  private readonly dropMesh: THREE.InstancedMesh;

  private readonly mists: MistPuff[] = [];
  private nextMistIdx = 0;
  private readonly mistMesh: THREE.InstancedMesh;

  private readonly ripples: GroundRipple[] = [];
  private nextRippleIdx = 0;
  private readonly rippleMesh: THREE.InstancedMesh;

  // Shared flowing jet textures & materials for curved Coriolis water streams
  private readonly jetTexCore: THREE.CanvasTexture;
  private readonly jetTexSheath: THREE.CanvasTexture;
  private readonly jetCoreMat: THREE.MeshBasicMaterial;
  private readonly jetSheathMat: THREE.MeshBasicMaterial;

  // Soft BBQ smoke / drying steam batch
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly partObj = new THREE.Object3D();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly upAxis = new THREE.Vector3(0, 1, 0);

  // BBQ Grill (replaces Auto Feeder)
  private readonly grillRoot = new THREE.Group();
  private readonly grillLidPivot = new THREE.Group();
  private readonly emberMat: THREE.MeshStandardMaterial;
  private readonly grillAuraRing: THREE.Mesh;
  private readonly grillAuraMat: THREE.MeshBasicMaterial;
  private readonly grillWarmDisc: THREE.Mesh;
  private readonly grillWarmDiscMat: THREE.MeshBasicMaterial;
  private readonly grillProgressMat: THREE.MeshBasicMaterial;
  private readonly grillProgressRing: THREE.Mesh;
  private readonly grillFoodItems: GrilledItemSpec[] = [];
  private readonly platterGroup = new THREE.Group();
  private readonly shadowTex: THREE.Texture;

  // Cat Grass shared assets
  private readonly bladeGeo: THREE.BufferGeometry;
  private readonly bladeMats: THREE.MeshStandardMaterial[];
  private readonly soilGeo: THREE.SphereGeometry;
  private readonly soilMat: THREE.MeshStandardMaterial;
  private readonly cloverGeo: THREE.CircleGeometry;
  private readonly cloverMat: THREE.MeshStandardMaterial;
  private readonly grassRingGeo: THREE.RingGeometry;
  private readonly shadowGeo: THREE.PlaneGeometry;

  private lastSimTime = 0;
  private lastRenderTime = 0;

  constructor(shadowTex: THREE.Texture) {
    this.shadowTex = shadowTex;

    // 1. Pre-allocate realistic ballistic water droplet pool (velocity-aligned glistening teardrops!)
    for (let i = 0; i < MAX_DROPS; i++) {
      this.drops.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.4,
        size: 1.5,
        glint: false,
        splashOnly: false,
      });
    }
    const dropGeo = this.track(new THREE.SphereGeometry(1, 8, 6));
    const dropMat = this.track(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.dropMesh = new THREE.InstancedMesh(dropGeo, dropMat, MAX_DROPS);
    this.dropMesh.frustumCulled = false;
    this.dropMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.dropMesh);

    // 2. Pre-allocate soft airy water-mist billboard pool
    for (let i = 0; i < MAX_MIST; i++) {
      this.mists.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        maxAge: 0.45,
        startSize: 6,
        endSize: 22,
      });
    }
    const mistTex = this.track(makeWaterMistTexture());
    const mistGeo = this.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 3.4));
    const mistMat = this.track(
      new THREE.MeshBasicMaterial({
        map: mistTex,
        color: 0xe6faff,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    this.mistMesh = new THREE.InstancedMesh(mistGeo, mistMat, MAX_MIST);
    this.mistMesh.frustumCulled = false;
    this.mistMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.mistMesh);

    // 3. Pre-allocate expanding ground landing splash-ripple pool
    for (let i = 0; i < MAX_SPLASH_RINGS; i++) {
      this.ripples.push({ active: false, x: 0, z: 0, age: 0, maxAge: 0.32, maxRadius: 16 });
    }
    const rippleGeo = this.track(new THREE.RingGeometry(0.76, 1.0, 20).rotateX(-Math.PI / 2));
    const rippleMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xe6fcff,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.rippleMesh = new THREE.InstancedMesh(rippleGeo, rippleMat, MAX_SPLASH_RINGS);
    this.rippleMesh.frustumCulled = false;
    this.rippleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.rippleMesh);

    // 4. Shared scrolling translucent Coriolis stream textures & materials
    this.jetTexCore = this.track(makeWaterJetTexture());
    this.jetTexSheath = this.track(makeWaterJetTexture());
    this.jetCoreMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.jetTexCore,
        color: 0xffffff,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );
    this.jetSheathMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.jetTexSheath,
        color: 0x9ceeff,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      })
    );

    // 5. Soft BBQ smoke / warm drying steam batch
    const smokeGeo = this.track(new THREE.SphereGeometry(1, 10, 8));
    const smokeMat = this.track(
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, 220);
    this.smokeMesh.frustumCulled = false;
    this.smokeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.root.add(this.smokeMesh);

    // 6. Shared V-folded realistic Cat Grass assets
    this.bladeGeo = this.track(this.makeFoldedGrassBladeGeometry());
    this.bladeMats = [
      this.track(new THREE.MeshStandardMaterial({ color: 0x4dbf40, roughness: 0.48, side: THREE.DoubleSide })),
      this.track(new THREE.MeshStandardMaterial({ color: 0x72db4f, roughness: 0.44, side: THREE.DoubleSide })),
      this.track(new THREE.MeshStandardMaterial({ color: 0x3b9e34, roughness: 0.52, side: THREE.DoubleSide })),
      this.track(new THREE.MeshStandardMaterial({ color: 0x8be85f, roughness: 0.42, side: THREE.DoubleSide })),
    ];
    this.soilGeo = this.track(new THREE.SphereGeometry(14.5, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5));
    this.soilMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4f3622, roughness: 0.94 }));
    this.cloverGeo = this.track(new THREE.CircleGeometry(2.6, 8).rotateX(-Math.PI / 2));
    this.cloverMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5bb848, roughness: 0.72 }));
    this.grassRingGeo = this.track(new THREE.RingGeometry(16, 20.5, 32).rotateX(-Math.PI / 2));
    this.shadowGeo = this.track(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2));

    // 7. BBQ Grill + Butcher-Block Platter
    this.emberMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xff4d14,
        emissive: 0xff6210,
        emissiveIntensity: 1.5,
        roughness: 0.55,
      })
    );
    this.grillAuraMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffbb55,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.grillAuraRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(BACKYARD.dryRadius - 4.5, BACKYARD.dryRadius, 64).rotateX(-Math.PI / 2)),
      this.grillAuraMat
    );
    this.grillAuraRing.position.y = 1.6;
    this.root.add(this.grillAuraRing);

    this.grillWarmDiscMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xff9f38,
        transparent: true,
        opacity: 0.09,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.grillWarmDisc = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(BACKYARD.dryRadius - 4, 48).rotateX(-Math.PI / 2)),
      this.grillWarmDiscMat
    );
    this.grillWarmDisc.position.y = 1.2;
    this.root.add(this.grillWarmDisc);

    this.grillProgressMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffd166,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.grillProgressRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(24.5, 28.8, 44).rotateX(-Math.PI / 2)),
      this.grillProgressMat
    );
    this.grillProgressRing.position.y = 2.0;

    this.buildBbqGrill();
    this.root.add(this.grillRoot);
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private spawnDrop(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    size: number,
    glint = false,
    splashOnly = false
  ): void {
    const d = this.drops[this.nextDropIdx % MAX_DROPS];
    this.nextDropIdx++;
    d.active = true;
    d.x = x;
    d.y = y;
    d.z = z;
    d.vx = vx;
    d.vy = vy;
    d.vz = vz;
    d.age = 0;
    d.maxAge = maxAge;
    d.size = size;
    d.glint = glint;
    d.splashOnly = splashOnly;
  }

  private spawnMist(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxAge: number,
    startSize: number,
    endSize: number
  ): void {
    const m = this.mists[this.nextMistIdx % MAX_MIST];
    this.nextMistIdx++;
    m.active = true;
    m.x = x;
    m.y = y;
    m.z = z;
    m.vx = vx;
    m.vy = vy;
    m.vz = vz;
    m.age = 0;
    m.maxAge = maxAge;
    m.startSize = startSize;
    m.endSize = endSize;
  }

  private spawnRipple(x: number, z: number, maxRadius = 15): void {
    const r = this.ripples[this.nextRippleIdx % MAX_SPLASH_RINGS];
    this.nextRippleIdx++;
    r.active = true;
    r.x = x;
    r.z = z;
    r.age = 0;
    r.maxAge = 0.28 + Math.random() * 0.14;
    r.maxRadius = maxRadius;
  }

  private makeFoldedGrassBladeGeometry(): THREE.BufferGeometry {
    const segs = 5;
    const h = 27;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const y = t * h;
      const curveZ = t * t * 9.5;
      const halfW = (1 - Math.pow(t, 1.15) * 0.94) * 2.8;
      const foldDepth = (1 - t) * 0.95;
      positions.push(-halfW, y, curveZ);
      positions.push(0, y, curveZ - foldDepth);
      positions.push(halfW, y, curveZ);
      if (i < segs) {
        const b = i * 3;
        indices.push(b, b + 1, b + 3);
        indices.push(b + 1, b + 4, b + 3);
        indices.push(b + 1, b + 2, b + 4);
        indices.push(b + 2, b + 5, b + 4);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  private buildBbqGrill(): void {
    const enamelRed = this.track(
      new THREE.MeshStandardMaterial({ color: 0xcc2c26, roughness: 0.16, metalness: 0.34 })
    );
    const darkMetal = this.track(
      new THREE.MeshStandardMaterial({ color: 0x262a31, roughness: 0.42, metalness: 0.62 })
    );
    const chromeMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xe6ecf2, roughness: 0.18, metalness: 0.88 })
    );
    const rubberMat = this.track(new THREE.MeshStandardMaterial({ color: 0x202226, roughness: 0.88 }));
    const hubMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.4 }));
    const woodMat = this.track(new THREE.MeshStandardMaterial({ color: 0xc48244, roughness: 0.66 }));

    const shadow = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(82, 82).rotateX(-Math.PI / 2)),
      this.track(
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.36, depthWrite: false })
      )
    );
    shadow.position.y = 0.8;
    this.grillRoot.add(shadow);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
      const leg = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.8, 2.0, 38, 10)), chromeMat);
      leg.position.set(Math.cos(a) * 15.5, 18, Math.sin(a) * 15.5);
      leg.rotation.z = Math.cos(a) * 0.15;
      leg.rotation.x = -Math.sin(a) * 0.15;
      leg.castShadow = true;
      this.grillRoot.add(leg);

      if (i < 2) {
        const wx = Math.cos(a) * 20;
        const wz = Math.sin(a) * 20;
        const tire = new THREE.Mesh(this.track(new THREE.CylinderGeometry(6.8, 6.8, 3.2, 18)), rubberMat);
        tire.rotation.z = Math.PI / 2;
        tire.position.set(wx, 6.8, wz);
        tire.castShadow = true;
        this.grillRoot.add(tire);
        const hub = new THREE.Mesh(this.track(new THREE.CylinderGeometry(4.0, 4.0, 3.6, 14)), hubMat);
        hub.rotation.z = Math.PI / 2;
        hub.position.set(wx, 6.8, wz);
        this.grillRoot.add(hub);
      } else {
        const cap = new THREE.Mesh(this.track(new THREE.CylinderGeometry(2.5, 2.8, 3.5, 10)), rubberMat);
        cap.position.set(Math.cos(a) * 18.5, 1.8, Math.sin(a) * 18.5);
        this.grillRoot.add(cap);
      }
    }

    const ashTray = new THREE.Mesh(this.track(new THREE.CylinderGeometry(17.5, 14.5, 2.5, 22)), chromeMat);
    ashTray.position.y = 14;
    this.grillRoot.add(ashTray);

    const bowlPts = [
      new THREE.Vector2(0, 24),
      new THREE.Vector2(11, 25),
      new THREE.Vector2(21, 30.5),
      new THREE.Vector2(26.5, 38),
      new THREE.Vector2(28, 44.5),
      new THREE.Vector2(29.2, 45.5),
      new THREE.Vector2(27.4, 46.2),
      new THREE.Vector2(26.2, 44),
    ];
    const bowl = new THREE.Mesh(this.track(new THREE.LatheGeometry(bowlPts, 32)), enamelRed);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    this.grillRoot.add(bowl);

    const sideHandle = new THREE.Mesh(this.track(new THREE.TorusGeometry(6, 1.2, 8, 16, Math.PI)), chromeMat);
    sideHandle.rotation.z = -Math.PI / 2;
    sideHandle.position.set(27, 42, 0);
    this.grillRoot.add(sideHandle);
    for (const tz of [-1.8, 1.8]) {
      const tongArm = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.2, 16, 1.6)), chromeMat);
      tongArm.position.set(32, 34, tz);
      tongArm.rotation.x = tz * 0.04;
      this.grillRoot.add(tongArm);
    }

    const coalBase = new THREE.Mesh(this.track(new THREE.CylinderGeometry(22, 16, 3.5, 20)), darkMetal);
    coalBase.position.y = 35.5;
    this.grillRoot.add(coalBase);
    const briqGeo = this.track(new THREE.DodecahedronGeometry(3.4, 0));
    const darkCoalMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x2b2422, emissive: 0x8f2400, emissiveIntensity: 0.45, roughness: 0.9 })
    );
    for (let i = 0; i < 16; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt(i / 16) * 18.5;
      const coal = new THREE.Mesh(briqGeo, i % 3 === 0 ? darkCoalMat : this.emberMat);
      coal.position.set(Math.cos(a) * r, 38.2 + (i % 2) * 1.4, Math.sin(a) * r);
      coal.rotation.set(i * 0.7, i * 1.1, i * 0.4);
      coal.scale.set(1.15, 0.72, 0.95);
      this.grillRoot.add(coal);
    }

    const grateRim = new THREE.Mesh(this.track(new THREE.TorusGeometry(25.2, 1.35, 8, 32).rotateX(Math.PI / 2)), chromeMat);
    grateRim.position.y = 44.5;
    this.grillRoot.add(grateRim);
    for (let x = -20; x <= 20; x += 5) {
      const len = Math.sqrt(Math.max(1, 24.5 * 24.5 - x * x)) * 2;
      const bar = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.75, 0.75, len, 6)), chromeMat);
      bar.rotation.x = Math.PI / 2;
      bar.position.set(x, 44.5, 0);
      this.grillRoot.add(bar);
    }

    const grateSausageMat = this.track(new THREE.MeshStandardMaterial({ color: 0xb64522, roughness: 0.34 }));
    for (const [sx, sz, rot] of [[-10, -4, 0.28], [1, 4, -0.2], [11, -3, 0.42]] as const) {
      const s = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(2.7, 8.5, 6, 12)), grateSausageMat);
      s.rotation.z = Math.PI / 2;
      s.rotation.y = rot;
      s.position.set(sx, 47.2, sz);
      this.grillRoot.add(s);
    }

    this.grillLidPivot.position.set(0, 45.5, -26);
    const lidPts = [
      new THREE.Vector2(28.5, 0),
      new THREE.Vector2(27.5, 6),
      new THREE.Vector2(23.5, 14.5),
      new THREE.Vector2(15, 21.5),
      new THREE.Vector2(6, 24.5),
      new THREE.Vector2(0, 25),
    ];
    const lid = new THREE.Mesh(this.track(new THREE.LatheGeometry(lidPts, 32)), enamelRed);
    lid.position.set(0, 0, 26);
    lid.castShadow = true;
    this.grillLidPivot.add(lid);

    const lidLip = new THREE.Mesh(this.track(new THREE.TorusGeometry(28.2, 1.1, 8, 32).rotateX(Math.PI / 2)), chromeMat);
    lidLip.position.set(0, 0.4, 26);
    this.grillLidPivot.add(lidLip);

    const vent = new THREE.Mesh(this.track(new THREE.CylinderGeometry(5.6, 5.6, 1.8, 16)), chromeMat);
    vent.position.set(-7, 24.6, 23);
    this.grillLidPivot.add(vent);
    const thermoRing = new THREE.Mesh(this.track(new THREE.CylinderGeometry(3.8, 3.8, 2.2, 14)), chromeMat);
    thermoRing.rotation.x = 0.55;
    thermoRing.position.set(7, 20.5, 38);
    this.grillLidPivot.add(thermoRing);
    const thermoFace = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(3.1, 14)),
      this.track(new THREE.MeshBasicMaterial({ color: 0xfff8e6 }))
    );
    thermoFace.rotation.x = -Math.PI / 2 + 0.55;
    thermoFace.position.set(7, 21.6, 38.7);
    this.grillLidPivot.add(thermoFace);

    const handleBar = new THREE.Mesh(this.track(new RoundedBoxGeometry(16, 3.6, 4.2, 2, 1.2)), woodMat);
    handleBar.position.set(0, 27.6, 26);
    this.grillLidPivot.add(handleBar);
    for (const hx of [-6, 6]) {
      const post = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.0, 1.0, 4.5, 8)), chromeMat);
      post.position.set(hx, 25.2, 26);
      this.grillLidPivot.add(post);
    }

    this.grillLidPivot.rotation.x = -0.92;
    this.grillRoot.add(this.grillLidPivot);

    const boardTex = this.track(makeCuttingBoardTexture());
    const boardMat = this.track(new THREE.MeshStandardMaterial({ map: boardTex, roughness: 0.56 }));
    const board = new THREE.Mesh(this.track(new RoundedBoxGeometry(44, 4.4, 34, 2, 3.5)), boardMat);
    board.position.y = 2.2;
    board.castShadow = true;
    board.receiveShadow = true;
    this.platterGroup.add(board);
    const tab = new THREE.Mesh(this.track(new RoundedBoxGeometry(11, 3.8, 12, 2, 3)), boardMat);
    tab.position.set(24, 2.0, 0);
    this.platterGroup.add(tab);
    this.platterGroup.add(this.grillProgressRing);

    const fishMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe38f3d, roughness: 0.36 }));
    const fishCharMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5c2810, roughness: 0.72 }));
    const sausageMat = this.track(new THREE.MeshStandardMaterial({ color: 0xc24822, roughness: 0.32 }));
    const lemonMat = this.track(new THREE.MeshStandardMaterial({ color: 0xffe047, roughness: 0.45 }));

    const spots: Array<{ x: number; y: number; z: number; rot: number; fish: boolean; threshold: number }> = [
      { x: -7, y: 6.4, z: 3, rot: 0.32, fish: true, threshold: 0.04 },
      { x: 8, y: 6.2, z: 5, rot: -0.48, fish: false, threshold: 0.2 },
      { x: -1, y: 6.2, z: -7, rot: 0.85, fish: false, threshold: 0.38 },
      { x: 6, y: 9.0, z: -4, rot: -0.22, fish: true, threshold: 0.56 },
      { x: -8, y: 8.8, z: -3, rot: 1.2, fish: false, threshold: 0.74 },
      { x: 0, y: 11.4, z: 2, rot: 0.14, fish: true, threshold: 0.9 },
    ];

    for (const sp of spots) {
      const item = new THREE.Group();
      if (sp.fish) {
        const body = new THREE.Mesh(this.track(new THREE.SphereGeometry(5.6, 14, 10)), fishMat);
        body.scale.set(1.7, 0.54, 0.84);
        item.add(body);
        const tail = new THREE.Mesh(this.track(new THREE.ConeGeometry(4.4, 6.6, 4)), fishMat);
        tail.rotation.z = Math.PI / 2;
        tail.scale.set(1, 1, 0.38);
        tail.position.x = -9.6;
        item.add(tail);
        for (const gx of [-3.5, 0, 3.5]) {
          const stripe = new THREE.Mesh(this.track(new THREE.BoxGeometry(1.1, 3.6, 7.6)), fishCharMat);
          stripe.position.x = gx;
          stripe.rotation.y = 0.25;
          item.add(stripe);
        }
        const lemon = new THREE.Mesh(
          this.track(new THREE.CylinderGeometry(2.6, 2.6, 1.0, 12, 1, false, 0, Math.PI)),
          lemonMat
        );
        lemon.position.set(1.2, 3.1, 0);
        item.add(lemon);
      } else {
        const s = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(2.7, 8.8, 6, 12)), sausageMat);
        s.rotation.z = Math.PI / 2;
        item.add(s);
        for (const gx of [-2.4, 2.4]) {
          const mark = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.9, 5.6, 5.6)), fishCharMat);
          mark.position.x = gx;
          mark.rotation.y = 0.3;
          item.add(mark);
        }
      }
      item.position.set(sp.x, sp.y, sp.z);
      item.rotation.y = sp.rot;
      item.castShadow = true;
      this.platterGroup.add(item);
      this.grillFoodItems.push({
        mesh: item,
        threshold: sp.threshold,
        restPos: new THREE.Vector3(sp.x, sp.y, sp.z),
        restRotY: sp.rot,
      });
    }

    this.root.add(this.platterGroup);
  }

  private createStreamRibbon(): StreamRibbon {
    const coreGeo = this.track(createRibbonGeometry());
    const sheathGeo = this.track(createRibbonGeometry());
    const coreMesh = new THREE.Mesh(coreGeo, this.jetCoreMat);
    const sheathMesh = new THREE.Mesh(sheathGeo, this.jetSheathMat);
    coreMesh.frustumCulled = false;
    sheathMesh.frustumCulled = false;
    coreMesh.visible = false;
    sheathMesh.visible = false;
    return { coreMesh, coreGeo, sheathMesh, sheathGeo };
  }

  /**
   * Builds a hero-grade machined-brass Rain-Bird style impact lawn sprinkler:
   *  - Weighted cast-iron curved-ski sled base + bolted bridge + ribbed brass hose coupling + snaking green hose
   *  - Hex brass swivel nut, bronze vertical riser, visible steel coil spring, twin tapered precision brass nozzles,
   *    diffuser screw pin, and an articulated bronze impulse rocker spoon that physically snaps into the water jet!
   */
  private ensureSprinklerRig(idx: number, sp: SprinklerEntity, arena: ArenaMap): SprinklerRig {
    if (this.sprinklerRigs[idx]) return this.sprinklerRigs[idx];

    const root = new THREE.Group();
    root.position.set(sp.pos.x, 0, sp.pos.y);

    const sledMat = this.track(new THREE.MeshStandardMaterial({ color: 0x246b53, roughness: 0.32, metalness: 0.42 }));
    const castDarkMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1d362e, roughness: 0.5, metalness: 0.55 }));
    const brassMat = this.track(new THREE.MeshStandardMaterial({ color: 0xe9be4d, roughness: 0.22, metalness: 0.85 }));
    const bronzeMat = this.track(new THREE.MeshStandardMaterial({ color: 0xc97038, roughness: 0.28, metalness: 0.76 }));
    const steelMat = this.track(new THREE.MeshStandardMaterial({ color: 0xd9e2eb, roughness: 0.22, metalness: 0.86 }));
    const hoseMat = this.track(new THREE.MeshStandardMaterial({ color: 0x2b8f50, roughness: 0.42, metalness: 0.08 }));

    // 1. Snaking green garden hose routed cleanly around obstacles from the nearest picket fence spigot
    const deckY = arena.backyard?.deckDepth ?? 196;
    const goLeft = sp.pos.x <= arena.width * 0.5;
    const anchorX = goLeft ? 34 : arena.width - 34;
    const anchorY = Math.max(deckY + 34, sp.pos.y - 190);
    const localAx = anchorX - sp.pos.x;
    const localAz = anchorY - sp.pos.y;
    const isSmallCenter = Math.abs(sp.pos.x - arena.width * 0.5) < 20;
    const hosePts = isSmallCenter
      ? [
          new THREE.Vector3(localAx, 2.4, localAz),
          new THREE.Vector3(localAx * 0.72, 2.4, localAz * 0.92),
          new THREE.Vector3(localAx * 0.36, 2.4, -76),
          new THREE.Vector3(localAx * 0.14, 2.5, -24),
          new THREE.Vector3(0, 4.4, 0),
        ]
      : [
          new THREE.Vector3(localAx, 2.4, localAz),
          new THREE.Vector3(localAx * 0.72, 2.4, localAz * 0.78),
          new THREE.Vector3(localAx * 0.36, 2.4, -18),
          new THREE.Vector3(localAx * 0.14, 2.5, -6),
          new THREE.Vector3(0, 4.4, 0),
        ];
    const hoseMesh = new THREE.Mesh(
      this.track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hosePts), 36, 2.6, 8, false)),
      hoseMat
    );
    hoseMesh.castShadow = true;
    hoseMesh.receiveShadow = true;
    root.add(hoseMesh);

    // Brass ribbed hose inlet coupling where hose meets sled
    const inletAng = Math.atan2(hosePts[3].z, hosePts[3].x);
    const inlet = new THREE.Mesh(this.track(new THREE.CylinderGeometry(3.6, 3.8, 9, 10)), brassMat);
    inlet.rotation.z = Math.PI / 2;
    inlet.rotation.y = -inletAng;
    inlet.position.set(Math.cos(inletAng) * 10, 4.4, Math.sin(inletAng) * 10);
    root.add(inlet);

    // 2. Hero weighted cast-metal sled base (curved runners + bolted saddle + protective splash shield)
    for (const sz of [-14, 14]) {
      const skiCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-21, 5.4, sz),
        new THREE.Vector3(-13, 2.0, sz),
        new THREE.Vector3(0, 2.0, sz),
        new THREE.Vector3(13, 2.0, sz),
        new THREE.Vector3(21, 5.4, sz),
      ]);
      const ski = new THREE.Mesh(this.track(new THREE.TubeGeometry(skiCurve, 18, 2.2, 8, false)), sledMat);
      ski.castShadow = true;
      root.add(ski);
    }
    const bridge = new THREE.Mesh(this.track(new RoundedBoxGeometry(14, 4.8, 30, 2, 1.8)), sledMat);
    bridge.position.y = 3.6;
    bridge.castShadow = true;
    root.add(bridge);
    for (const bx of [-4.2, 4.2]) {
      for (const bz of [-13.5, 13.5]) {
        const bolt = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.4, 1.4, 1.6, 6)), steelMat);
        bolt.position.set(bx, 6.2, bz);
        root.add(bolt);
      }
    }

    // Cast riser boss + machined brass hex swivel nut + wire trip-collar
    const hub = new THREE.Mesh(this.track(new THREE.CylinderGeometry(7.2, 10.5, 9.5, 18)), castDarkMat);
    hub.position.y = 6.0;
    hub.castShadow = true;
    root.add(hub);
    const hexBase = new THREE.Mesh(this.track(new THREE.CylinderGeometry(6.6, 6.6, 4.6, 6)), brassMat);
    hexBase.position.y = 11.4;
    root.add(hexBase);
    const bearingCollar = new THREE.Mesh(this.track(new THREE.CylinderGeometry(4.8, 5.4, 3.6, 16)), bronzeMat);
    bearingCollar.position.y = 15.0;
    root.add(bearingCollar);

    // 3. Recoil pivot + Rotating Machined Brass Impact Turret!
    const turretPivot = new THREE.Group();
    turretPivot.position.y = 16.0;

    const turretSpin = new THREE.Group();
    // Main brass turret manifold body + vertical bearing pin
    const body = new THREE.Mesh(this.track(new THREE.CylinderGeometry(4.4, 5.0, 12, 16)), brassMat);
    body.position.y = 5.4;
    body.castShadow = true;
    turretSpin.add(body);

    // Visible gleaming coiled steel torsion spring wrapped around the top bearing post!
    for (let c = 0; c < 4; c++) {
      const springRing = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(5.2, 0.72, 6, 18).rotateX(Math.PI / 2)),
        steelMat
      );
      springRing.position.y = 7.4 + c * 1.75;
      turretSpin.add(springRing);
    }
    const topCap = new THREE.Mesh(this.track(new THREE.CylinderGeometry(4.6, 5.2, 3.0, 6)), bronzeMat);
    topCap.position.y = 14.8;
    turretSpin.add(topCap);

    // Dual opposite precision-tapered brass jet barrels + chamfered copper orifice nozzles + diffuser screws!
    for (const side of [-1, 1]) {
      const barrel = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.7, 2.9, 19, 12)), brassMat);
      barrel.rotation.z = side * (Math.PI / 2 - 0.26);
      barrel.position.set(side * 9.8, 7.6, 0);
      barrel.castShadow = true;
      turretSpin.add(barrel);

      // Machined hex nozzle tip
      const nozzleHex = new THREE.Mesh(this.track(new THREE.CylinderGeometry(2.6, 2.2, 5.2, 6)), bronzeMat);
      nozzleHex.rotation.z = side * (Math.PI / 2 - 0.26);
      nozzleHex.position.set(side * 19.2, 10.1, 0);
      turretSpin.add(nozzleHex);

      // Small gleaming brass diffuser thumb-screw on top of each barrel
      const screw = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.1, 1.1, 4.2, 8)), steelMat);
      screw.position.set(side * 14.5, 11.4, 0);
      turretSpin.add(screw);
    }

    // Articulated Bronze Impact Rocker Spoon / Hammer Arm (pivots around center pin and physically snaps into the jet!)
    const hammerPivot = new THREE.Group();
    hammerPivot.position.set(0, 12.6, 0);
    const armBar = new THREE.Mesh(this.track(new RoundedBoxGeometry(22, 2.4, 3.6, 2, 0.9)), bronzeMat);
    armBar.position.set(3.5, 0, 4.4);
    armBar.castShadow = true;
    hammerPivot.add(armBar);
    // Weighted brass counterweight tail on one end + angled deflector spoon vane on the nozzle end
    const counterWeight = new THREE.Mesh(this.track(new THREE.CylinderGeometry(3.4, 3.4, 4.2, 12)), brassMat);
    counterWeight.position.set(-7.5, 0, 4.6);
    hammerPivot.add(counterWeight);
    const spoonVane = new THREE.Mesh(this.track(new RoundedBoxGeometry(5.5, 3.8, 2.2, 2, 0.7)), bronzeMat);
    spoonVane.position.set(14.5, -1.2, 2.6);
    spoonVane.rotation.y = 0.45;
    hammerPivot.add(spoonVane);
    turretSpin.add(hammerPivot);

    turretPivot.add(turretSpin);
    root.add(turretPivot);

    // 4. Dual dynamic Coriolis-curved translucent water stream ribbons!
    const stream0 = this.createStreamRibbon();
    const stream1 = this.createStreamRibbon();
    this.root.add(stream0.sheathMesh, stream0.coreMesh, stream1.sheathMesh, stream1.coreMesh);

    // 5. Crisp Ground Telegraph & Hit Feedback Rings
    const rangeRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x5ceeff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const rangeRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(sp.range - 3.5, sp.range, 72).rotateX(-Math.PI / 2)),
      rangeRingMat
    );
    rangeRing.position.y = 1.4;
    root.add(rangeRing);

    const warnPulseMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xa6f9ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const warnPulseRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(0.9, 1.0, 48).rotateX(-Math.PI / 2)),
      warnPulseMat
    );
    warnPulseRing.position.y = 1.8;
    root.add(warnPulseRing);

    const hitRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe66d,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const hitRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(0.75, 1.0, 36).rotateX(-Math.PI / 2)),
      hitRingMat
    );
    hitRing.position.y = 16;
    root.add(hitRing);

    // Fading wet-grass darkening swath left softly behind the rain arc
    const wetTrailGroup = new THREE.Group();
    wetTrailGroup.position.y = 0.7;
    const wetSectors: SprinklerRig['wetSectors'] = [];
    const sectorGeo = this.track(new THREE.PlaneGeometry(1, 24).rotateX(-Math.PI / 2));
    for (let i = 0; i < 24; i++) {
      const mat = this.track(
        new THREE.MeshBasicMaterial({
          color: 0x1d4d24,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      const mesh = new THREE.Mesh(sectorGeo, mat);
      mesh.visible = false;
      wetTrailGroup.add(mesh);
      wetSectors.push({ mesh, mat, age: 0, maxAge: 2.8, active: false });
    }
    root.add(wetTrailGroup);

    this.root.add(root);
    const rig: SprinklerRig = {
      root,
      hoseMesh,
      turretPivot,
      turretSpin,
      hammerPivot,
      rangeRing,
      rangeRingMat,
      warnPulseRing,
      warnPulseMat,
      hitRing,
      hitRingMat,
      streams: [stream0, stream1],
      wetTrailGroup,
      wetSectors,
      nextSectorIdx: 0,
      lastTrailAngle: sp.angle,
      emitAccum: 0,
      hammerKick: 0,
      hammerTimer: 0,
    };
    this.sprinklerRigs[idx] = rig;
    return rig;
  }

  /**
   * Updates one continuous translucent Coriolis-curved parabolic water ribbon
   * from nozzle to raycasted impact point, widening naturally as the stream aerates into sunlit spray.
   */
  private updateStreamRibbon(
    ribbon: StreamRibbon,
    sp: SprinklerEntity,
    armIdx: 0 | 1,
    time: number
  ): void {
    const arm = sp.arms[armIdx];
    const startR = 20;
    const totalLen = Math.max(12, arm.length - startR);

    // Match the exact ballistic Coriolis curve (`flightTime * spinSpeed`) so ribbon & droplets fuse seamlessly!
    const coriolisLagMax = sp.dir * 0.36 * (arm.length / sp.range);
    const baseAngle = arm.angle + sp.dir * 0.08;

    const fillGeo = (geo: THREE.BufferGeometry, widthMul: number, yOffset: number) => {
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;

      for (let i = 0; i <= STREAM_SEGS; i++) {
        const u = i / STREAM_SEGS;
        const dist = startR + u * totalLen;
        const rangeFrac = dist / sp.range;
        // Graceful spiral bend + subtle hydro-flutter shimmer
        const flutter = Math.sin(u * 14 - time * 32 + armIdx * 3) * 0.012 * u;
        const ang = baseAngle - coriolisLagMax * u * u + flutter;
        const dx = Math.cos(ang);
        const dz = Math.sin(ang);
        // Perpendicular ribbon normal (tilted slightly upward toward camera for crisp 3D volume!)
        const px = -dz;
        const pz = dx;

        // Realistic high garden sprinkler water arc: climbs smoothly up to ~48u (raining over picnic tables & stumps!)
        const y =
          24.5 +
          Math.sin(rangeFrac * Math.PI) * 26.5 -
          rangeFrac * rangeFrac * 21.5 +
          yOffset;

        // Narrow glassy laminar jet at nozzle -> widens into airy aerated fan mid-air -> tapers at tip
        const halfW = (2.0 + Math.pow(rangeFrac, 0.85) * 9.5) * widthMul * (1 - 0.18 * Math.pow(u, 4));
        const cx = sp.pos.x + dx * dist;
        const cz = sp.pos.y + dz * dist;

        const vIdx = i * 6;
        arr[vIdx] = cx - px * halfW;
        arr[vIdx + 1] = Math.max(2, y + halfW * 0.28);
        arr[vIdx + 2] = cz - pz * halfW;

        arr[vIdx + 3] = cx + px * halfW;
        arr[vIdx + 4] = Math.max(2, y - halfW * 0.28);
        arr[vIdx + 5] = cz + pz * halfW;
      }
      posAttr.needsUpdate = true;
    };

    ribbon.coreMesh.visible = true;
    ribbon.sheathMesh.visible = true;
    fillGeo(ribbon.coreGeo, 0.62, 0.4);
    fillGeo(ribbon.sheathGeo, 1.35, -0.3);
  }

  private ensureCatGrassRig(idx: number): CatGrassRig {
    if (this.grassRigs[idx]) return this.grassRigs[idx];

    const root = new THREE.Group();
    const shadow = new THREE.Mesh(
      this.shadowGeo,
      this.track(
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.3, depthWrite: false })
      )
    );
    shadow.position.y = 0.5;
    root.add(shadow);

    const glowRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x8ef58a,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const glowRing = new THREE.Mesh(this.grassRingGeo, glowRingMat);
    glowRing.position.y = 1.0;
    root.add(glowRing);

    const soilMound = new THREE.Mesh(this.soilGeo, this.soilMat);
    soilMound.scale.set(1, 0.36, 1);
    soilMound.receiveShadow = true;
    root.add(soilMound);

    for (let c = 0; c < 4; c++) {
      const ca = (c / 4) * Math.PI * 2 + 0.5;
      const cx = Math.cos(ca) * 12.5;
      const cz = Math.sin(ca) * 12.5;
      for (let leaf = 0; leaf < 3; leaf++) {
        const la = ca + (leaf / 3) * Math.PI * 2;
        const cl = new THREE.Mesh(this.cloverGeo, this.cloverMat);
        cl.position.set(cx + Math.cos(la) * 2.1, 1.3, cz + Math.sin(la) * 2.1);
        root.add(cl);
      }
    }

    const clump = new THREE.Group();
    clump.position.y = 2.6;
    const blades: CatGrassRig['blades'] = [];

    const bladeCount = 20;
    for (let i = 0; i < bladeCount; i++) {
      const ring = i < 5 ? 0 : i < 12 ? 1 : 2;
      const yaw = i * 2.39996 + (i % 3) * 0.11;
      const radius = ring === 0 ? 1.8 : ring === 1 ? 5.2 : 8.8;
      const baseTilt = ring === 0 ? 0.12 : ring === 1 ? 0.3 : 0.48;
      const heightScale =
        ring === 0 ? 1.12 + (i % 2) * 0.12 : ring === 1 ? 0.96 + (i % 3) * 0.08 : 0.78 + (i % 2) * 0.1;
      const mesh = new THREE.Mesh(this.bladeGeo, this.bladeMats[i % this.bladeMats.length]);
      mesh.position.set(Math.cos(yaw) * radius, 0, Math.sin(yaw) * radius);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = -yaw + Math.PI / 2;
      mesh.rotation.x = baseTilt;
      mesh.castShadow = true;
      clump.add(mesh);
      blades.push({ mesh, baseTilt, yaw, phase: i * 0.73, heightScale });
    }
    root.add(clump);
    this.root.add(root);

    const rig: CatGrassRig = { root, clump, blades, glowRingMat, shadow };
    this.grassRigs[idx] = rig;
    return rig;
  }

  private addSmoke(x: number, y: number, z: number, radius: number, colorHex: number): void {
    const m = this.smokeMesh;
    if (m.count >= m.instanceMatrix.count) return;
    this.partObj.position.set(x, y, z);
    this.partObj.rotation.set(0, 0, 0);
    this.partObj.scale.set(radius, radius * 0.85, radius);
    this.partObj.updateMatrix();
    m.setMatrixAt(m.count, this.partObj.matrix);
    m.setColorAt(m.count++, this.tmpColor.setHex(colorHex));
  }

  public update(engine: GameEngine, time: number): void {
    const simTime = engine.simTime;
    const simDt = Math.max(0, Math.min(0.08, simTime - this.lastSimTime));
    this.lastSimTime = simTime;
    const visualDt = Math.max(0.008, Math.min(0.05, this.lastRenderTime > 0 ? time - this.lastRenderTime : 1 / 60));
    this.lastRenderTime = time;
    const vfxDt = engine.paused ? 0 : simDt > 0 ? simDt : visualDt;

    // Scroll water jet UV textures outward at realistic high pressure!
    this.jetTexCore.offset.x = -(time * 5.8) % 1;
    this.jetTexSheath.offset.x = -(time * 4.2 + 0.37) % 1;

    this.smokeMesh.count = 0;

    // 1. Update BBQ Grill
    if (engine.feeder) this.updateBbqGrill(engine.feeder, engine, time);

    // 2. Update Lawn Sprinklers + Coriolis Stream Ribbons + Ballistic Emission
    const sprinklers = engine.sprinklers;
    for (let i = 0; i < sprinklers.length; i++) {
      this.updateSprinkler(i, sprinklers[i], engine.arena, vfxDt, time);
    }
    for (let i = sprinklers.length; i < this.sprinklerRigs.length; i++) {
      const rig = this.sprinklerRigs[i];
      rig.root.visible = false;
      rig.streams[0].coreMesh.visible = false;
      rig.streams[0].sheathMesh.visible = false;
      rig.streams[1].coreMesh.visible = false;
      rig.streams[1].sheathMesh.visible = false;
    }

    // 3. Step & Render True 3D Ballistic Droplets, Gossamer Mist & Lawn Splash Ripples!
    this.stepAndRenderWaterParticles(engine.arena, vfxDt);

    // 4. Update Swaying Cat Grass Clumps
    this.updateCatGrass(engine.treats, time);

    // 5. Subtle warm drying steam wisps ONLY when actively drying near the BBQ grill
    for (const p of engine.players) {
      const bw = p.backyard;
      if (!bw || p.hp <= 0 || !bw.nearGrill || bw.wet <= 0) continue;
      const { x, y } = p.pos;
      for (let i = 0; i < 3; i++) {
        const u = (time * 1.15 + i / 3) % 1;
        const swirl = time * 2.6 + i * 2.1;
        const r = 10 + u * 8;
        this.addSmoke(
          x + Math.cos(swirl) * r * 0.55,
          p.z + 20 + u * 44,
          y + Math.sin(swirl) * r * 0.55,
          3.2 + Math.sin(u * Math.PI) * 3.5,
          0xfff7eb
        );
      }
    }

    this.smokeMesh.instanceMatrix.needsUpdate = true;
    if (this.smokeMesh.instanceColor) this.smokeMesh.instanceColor.needsUpdate = true;
  }

  /** Simulates true 3D gravity, obstacle bounce/splatter, ground landing ripples & velocity-aligned streaks! */
  private stepAndRenderWaterParticles(arena: ArenaMap, dt: number): void {
    const gravity = 560;
    let dropCount = 0;

    for (let i = 0; i < MAX_DROPS; i++) {
      const d = this.drops[i];
      if (!d.active) continue;

      if (dt > 0) {
        d.age += dt;
        if (d.age >= d.maxAge) {
          d.active = false;
          continue;
        }
        d.vy -= gravity * dt;
        // Subtle aerodynamic drag so fine mist slows down naturally
        const drag = Math.exp(-dt * (d.splashOnly ? 2.4 : 0.75));
        d.vx *= drag;
        d.vz *= drag;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        d.z += d.vz * dt;

        // Real collision against tall solid hard cover -> splatter into frothy bounce droplets + mist!
        if (!d.splashOnly && d.y > 3 && d.y < 98) {
          const hitObs = arena.obstacles.some(
            (obs) => !obs.jumpable && circleIntersectsRect({ x: d.x, y: d.z }, 4, obs)
          );
          if (hitObs) {
            d.active = false;
            // Bounce a frothy mist puff & 2 fine splatter droplets off the obstacle surface
            this.spawnMist(
              d.x - d.vx * 0.015,
              Math.max(8, d.y),
              d.z - d.vz * 0.015,
              -d.vx * 0.08 + (Math.random() - 0.5) * 40,
              32 + Math.random() * 28,
              -d.vz * 0.08 + (Math.random() - 0.5) * 40,
              0.38,
              10,
              28
            );
            for (let k = 0; k < 2; k++) {
              const spAng = Math.atan2(-d.vz, -d.vx) + (Math.random() - 0.5) * 2.1;
              const spd = 75 + Math.random() * 110;
              this.spawnDrop(
                d.x - d.vx * 0.015,
                d.y,
                d.z - d.vz * 0.015,
                Math.cos(spAng) * spd,
                65 + Math.random() * 95,
                Math.sin(spAng) * spd,
                0.26 + Math.random() * 0.14,
                2.0 + Math.random() * 1.1,
                true,
                true
              );
            }
            continue;
          }
        }

        // Hit the lawn -> spawn expanding splash ripple & occasional tiny bounce bead!
        if (d.y <= 1.5) {
          if (!d.splashOnly) {
            if (Math.random() < 0.32) {
              this.spawnRipple(d.x, d.z, 11 + Math.random() * 8);
            }
            if (Math.random() < 0.25) {
              const ba = Math.random() * Math.PI * 2;
              this.spawnDrop(
                d.x,
                2.2,
                d.z,
                Math.cos(ba) * (35 + Math.random() * 45),
                55 + Math.random() * 55,
                Math.sin(ba) * (35 + Math.random() * 45),
                0.22,
                1.45,
                true,
                true
              );
            }
          }
          d.active = false;
          continue;
        }
      }

      // Align droplet stretch strictly along its true 3D velocity vector (sleek water streaks in motion!)
      const spd = Math.hypot(d.vx, d.vy, d.vz);
      const life = 1 - d.age / d.maxAge;
      const stretch = d.splashOnly ? 1.3 + spd * 0.004 : 1.8 + Math.min(4.8, spd * 0.0052);
      const rad = d.size * (0.55 + 0.45 * life);

      this.partObj.position.set(d.x, Math.max(1.5, d.y), d.z);
      if (spd > 5) {
        this.tmpDir.set(d.vx / spd, d.vy / spd, d.vz / spd);
        this.tmpQuat.setFromUnitVectors(this.upAxis, this.tmpDir);
        this.partObj.quaternion.copy(this.tmpQuat);
      } else {
        this.partObj.quaternion.identity();
      }
      this.partObj.scale.set(rad, rad * stretch, rad);
      this.partObj.updateMatrix();
      this.dropMesh.setMatrixAt(dropCount, this.partObj.matrix);
      // Natural sunlit water palette: crisp sparkling white glints + airy crystalline aqua-cyan
      const colHex = d.glint ? 0xffffff : life > 0.55 ? 0xc2f5ff : 0x62d9ff;
      this.dropMesh.setColorAt(dropCount, this.tmpColor.setHex(colHex));
      dropCount++;
    }
    this.dropMesh.count = dropCount;
    this.dropMesh.instanceMatrix.needsUpdate = true;
    if (this.dropMesh.instanceColor) this.dropMesh.instanceColor.needsUpdate = true;

    // Step & render soft sunlit spray mist puffs
    let mistCount = 0;
    for (let i = 0; i < MAX_MIST; i++) {
      const m = this.mists[i];
      if (!m.active) continue;
      if (dt > 0) {
        m.age += dt;
        if (m.age >= m.maxAge) {
          m.active = false;
          continue;
        }
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        m.z += m.vz * dt;
        m.vx *= Math.exp(-dt * 2.2);
        m.vz *= Math.exp(-dt * 2.2);
        m.vy = Math.max(-18, m.vy - 35 * dt);
      }
      const u = clamp01(m.age / m.maxAge);
      const fade = Math.sin(u * Math.PI);
      const sz = (m.startSize + (m.endSize - m.startSize) * u) * (0.55 + 0.45 * fade);
      this.partObj.position.set(m.x, Math.max(4, m.y), m.z);
      this.partObj.rotation.set(0, 0, u * 1.4);
      this.partObj.scale.set(sz, sz, 1);
      this.partObj.updateMatrix();
      this.mistMesh.setMatrixAt(mistCount, this.partObj.matrix);
      this.mistMesh.setColorAt(mistCount, this.tmpColor.setHex(u < 0.4 ? 0xf5feff : 0xbaefff));
      mistCount++;
    }
    this.mistMesh.count = mistCount;
    this.mistMesh.instanceMatrix.needsUpdate = true;
    if (this.mistMesh.instanceColor) this.mistMesh.instanceColor.needsUpdate = true;

    // Step & render ground landing splash ripples
    let rippleCount = 0;
    for (let i = 0; i < MAX_SPLASH_RINGS; i++) {
      const r = this.ripples[i];
      if (!r.active) continue;
      if (dt > 0) {
        r.age += dt;
        if (r.age >= r.maxAge) {
          r.active = false;
          continue;
        }
      }
      const u = clamp01(r.age / r.maxAge);
      const rad = 2.5 + u * r.maxRadius;
      this.partObj.position.set(r.x, 1.4, r.z);
      this.partObj.rotation.set(0, 0, 0);
      this.partObj.scale.set(rad, 1, rad);
      this.partObj.updateMatrix();
      this.rippleMesh.setMatrixAt(rippleCount, this.partObj.matrix);
      this.rippleMesh.setColorAt(rippleCount, this.tmpColor.setHex(u < 0.5 ? 0xffffff : 0x8beeff));
      rippleCount++;
    }
    this.rippleMesh.count = rippleCount;
    this.rippleMesh.instanceMatrix.needsUpdate = true;
    if (this.rippleMesh.instanceColor) this.rippleMesh.instanceColor.needsUpdate = true;
  }

  private updateBbqGrill(feeder: AutomaticFeederEntity, engine: GameEngine, time: number): void {
    const by = engine.arena.backyard;
    if (!by) return;

    this.grillRoot.position.set(feeder.pos.x, 0, feeder.pos.y);
    this.grillRoot.rotation.y = -feeder.facingAngle + Math.PI / 2;
    this.platterGroup.position.set(feeder.bowlPos.x, 0, feeder.bowlPos.y);

    const pourU = feeder.dispenseTimer > 0 ? Math.sin(feeder.dispenseTimer * 28) * 0.08 : 0;
    const clinkU = feeder.emptyClinkTimer > 0 ? Math.sin(feeder.emptyClinkTimer * 44) * 0.06 : 0;
    this.grillLidPivot.rotation.x = -0.92 + pourU + clinkU;

    const anyoneDrying = engine.players.some((p) => p.hp > 0 && p.backyard?.nearGrill && (p.backyard?.wet ?? 0) > 0);
    const emberBoost = anyoneDrying ? 0.6 : 0;
    this.emberMat.emissiveIntensity = 1.3 + emberBoost + 0.35 * Math.sin(time * 5.4);

    this.grillAuraRing.position.set(by.grillDryPos.x, 1.6, by.grillDryPos.y);
    this.grillWarmDisc.position.set(by.grillDryPos.x, 1.2, by.grillDryPos.y);
    const pulse = 1 + 0.014 * Math.sin(time * (anyoneDrying ? 7 : 2.6));
    this.grillAuraRing.scale.setScalar(pulse);
    this.grillAuraMat.color.setHex(anyoneDrying ? 0xffd166 : 0xffaa4c);
    this.grillAuraMat.opacity = anyoneDrying
      ? 0.62 + 0.2 * Math.sin(time * 8)
      : 0.26 + 0.09 * Math.sin(time * 2.4);
    this.grillWarmDiscMat.opacity = anyoneDrying ? 0.16 + 0.05 * Math.sin(time * 6) : 0.07;

    const fillFrac = clamp01(feeder.amount / Math.max(1, feeder.maxAmount));
    const eatBounce = feeder.activeEaters > 0 ? 1 + 0.08 * Math.sin(time * 22) : 1;
    const pourHop =
      feeder.dispenseTimer > 0
        ? Math.sin(clamp01(feeder.dispenseTimer / Math.max(0.1, feeder.dispenseDuration)) * Math.PI)
        : 0;
    for (const item of this.grillFoodItems) {
      const visible = fillFrac >= item.threshold;
      item.mesh.visible = visible;
      if (visible) {
        item.mesh.position.copy(item.restPos);
        item.mesh.position.y += pourHop * 12;
        item.mesh.scale.setScalar(eatBounce * (1 + pourHop * 0.18));
      }
    }

    if (feeder.isFull) {
      this.grillProgressMat.color.setHex(0x80ed99);
      this.grillProgressMat.opacity = 0.44 + 0.14 * Math.sin(time * 4);
      this.grillProgressRing.scale.setScalar(1.02);
    } else {
      const prog = 1 - clamp01(feeder.timer / Math.max(0.1, feeder.interval));
      this.grillProgressMat.color.setHex(prog > 0.8 ? 0xff9f1c : 0xffd166);
      this.grillProgressMat.opacity = 0.26 + prog * 0.45;
      this.grillProgressRing.scale.setScalar(0.86 + prog * 0.18);
    }

    const smokeCount = feeder.dispenseTimer > 0 ? 10 : 5;
    for (let i = 0; i < smokeCount; i++) {
      const u = (time * 0.42 + i / smokeCount) % 1;
      const driftX = Math.sin(time * 1.4 + i * 2.1) * (6 + u * 16);
      const driftZ = Math.cos(time * 1.1 + i * 1.7) * (5 + u * 12);
      const radius = 3.0 + Math.sin(u * Math.PI) * (feeder.dispenseTimer > 0 ? 7.0 : 4.8);
      this.addSmoke(
        feeder.pos.x + driftX,
        51 + u * 64,
        feeder.pos.y + driftZ,
        radius,
        u < 0.18 ? 0xffcfa0 : 0xf4eee8
      );
    }
  }

  private updateSprinkler(idx: number, sp: SprinklerEntity, arena: ArenaMap, dt: number, time: number): void {
    const rig = this.ensureSprinklerRig(idx, sp, arena);
    rig.root.visible = true;
    rig.root.position.set(sp.pos.x, 0, sp.pos.y);

    // Align rotating brass turret with the active water launch direction
    const turretAngle = sp.phase === 'active' ? sp.angle + sp.dir * 0.08 : sp.angle;
    rig.turretSpin.rotation.y = -turretAngle;

    // Hit-recoil spring wobble & golden/aqua flash ring
    if (sp.hitFlashTimer > 0) {
      const u = sp.hitFlashTimer / BACKYARD.sprinkler.hitAnimDuration;
      const wobble = Math.sin(u * Math.PI * 4) * u * 0.34;
      rig.turretPivot.rotation.z = -sp.hitTiltX * wobble;
      rig.turretPivot.rotation.x = sp.hitTiltY * wobble;

      const expand = 1 - u;
      rig.hitRing.visible = true;
      rig.hitRing.scale.setScalar(22 + expand * 78);
      rig.hitRingMat.opacity = u * 0.92;
      rig.hitRingMat.color.setHex(sp.phase === 'active' ? 0x8ef7ff : 0xffe66d);

      if (dt > 0 && Math.random() < 0.65) {
        const a = Math.random() * Math.PI * 2;
        this.spawnDrop(
          sp.pos.x + Math.cos(a) * 14,
          24,
          sp.pos.y + Math.sin(a) * 14,
          Math.cos(a) * (120 + Math.random() * 140),
          110 + Math.random() * 100,
          Math.sin(a) * (120 + Math.random() * 140),
          0.35,
          2.1,
          true,
          true
        );
      }
    } else {
      rig.turretPivot.rotation.set(0, 0, 0);
      rig.hitRing.visible = false;
    }

    if (sp.phase === 'idle') {
      rig.hammerPivot.rotation.y = 0;
      rig.rangeRingMat.opacity = 0;
      rig.warnPulseRing.visible = false;
      rig.streams[0].coreMesh.visible = false;
      rig.streams[0].sheathMesh.visible = false;
      rig.streams[1].coreMesh.visible = false;
      rig.streams[1].sheathMesh.visible = false;
    } else if (sp.phase === 'warning') {
      const prog = 1 - clamp01(sp.timer / Math.max(0.1, sp.duration));
      // Excited mechanical clicking on the bronze impact rocker arm!
      const jitter = Math.sin(time * 48) * (0.05 + prog * 0.12);
      rig.turretPivot.rotation.z += jitter;
      rig.hammerPivot.rotation.y = Math.sin(time * 36) * 0.52;

      rig.rangeRingMat.opacity = 0.22 + prog * 0.4 + 0.1 * Math.sin(time * 16);
      rig.warnPulseRing.visible = true;
      const pulsePhase = (time * 2.1) % 1;
      rig.warnPulseRing.scale.setScalar(22 + pulsePhase * (sp.range - 22));
      rig.warnPulseMat.opacity = Math.sin(pulsePhase * Math.PI) * (0.35 + prog * 0.35);

      rig.streams[0].coreMesh.visible = false;
      rig.streams[0].sheathMesh.visible = false;
      rig.streams[1].coreMesh.visible = false;
      rig.streams[1].sheathMesh.visible = false;

      // Realistic sputtering cough droplets popping out of both brass nozzles as pressure builds!
      if (dt > 0) {
        rig.emitAccum += dt * (22 + prog * 34);
        while (rig.emitAccum >= 1) {
          rig.emitAccum -= 1;
          for (const arm of sp.arms) {
            const a = arm.angle + (Math.random() - 0.5) * 0.18;
            const spd = 120 + prog * 240 + Math.random() * 90;
            this.spawnDrop(
              sp.pos.x + Math.cos(arm.angle) * 20,
              25.5,
              sp.pos.y + Math.sin(arm.angle) * 20,
              Math.cos(a) * spd,
              85 + Math.random() * 75,
              Math.sin(a) * spd,
              0.42,
              1.9 + Math.random() * 0.9,
              Math.random() < 0.55,
              false
            );
          }
        }
      }
    } else {
      // ACTIVE HIGH-PRESSURE SPRAY!
      // Subtle translucent range cue so the realistic water spray takes center stage
      rig.rangeRingMat.opacity = 0.16 + 0.05 * Math.sin(time * 7);
      rig.warnPulseRing.visible = false;

      // Rhythmic bronze impact-hammer tick every ~0.19s: snaps into the jet -> sends a sparkling mist fan!
      let hammerSnap = false;
      if (dt > 0) {
        rig.hammerTimer += dt;
        if (rig.hammerTimer >= 0.19) {
          rig.hammerTimer -= 0.19;
          rig.hammerKick = 1.0;
          hammerSnap = true;
        }
        rig.hammerKick = Math.max(0, rig.hammerKick - dt * 6.5);
      }
      // Realistic asymmetrical kick-out & snap-back angle on the bronze impact spoon
      rig.hammerPivot.rotation.y = -sp.dir * (Math.pow(rig.hammerKick, 0.7) * 0.68 - 0.14);

      // Update BOTH continuous translucent Coriolis-curved parabolic water ribbons!
      this.updateStreamRibbon(rig.streams[0], sp, 0, time);
      this.updateStreamRibbon(rig.streams[1], sp, 1, time);

      // Emit true ballistic 3D water droplets & airy mist clouds from both brass nozzles!
      if (dt > 0) {
        rig.emitAccum += dt * 135;
        while (rig.emitAccum >= 1) {
          rig.emitAccum -= 1;
          for (let armIdx = 0; armIdx < 2; armIdx++) {
            const arm = sp.arms[armIdx];
            const emitAngle = arm.angle + sp.dir * 0.08;
            const nx = sp.pos.x + Math.cos(emitAngle) * 20;
            const nz = sp.pos.y + Math.sin(emitAngle) * 20;

            // Varied horizontal speed so droplets rain naturally in high realistic arcs over tables & lawn!
            const reachFrac = 0.35 + Math.random() * 0.68;
            const targetDist = Math.min(arm.length, sp.range * reachFrac);
            const flightTime = 0.28 + (targetDist / sp.range) * 0.24;
            const horizSpd = targetDist / Math.max(0.16, flightTime);
            // Solve vertical launch velocity for a graceful high arc landing on the lawn at `flightTime`
            const vy = (0.5 * 560 * flightTime * flightTime - 24) / flightTime + (Math.random() - 0.5) * 30;
            const spreadAng = emitAngle + (Math.random() - 0.5) * 0.085;

            this.spawnDrop(
              nx,
              25.0,
              nz,
              Math.cos(spreadAng) * horizSpd,
              vy,
              Math.sin(spreadAng) * horizSpd,
              flightTime + 0.18,
              1.35 + Math.random() * 1.15,
              Math.random() < 0.42,
              false
            );
          }
        }

        // Impact-hammer chop fan: every snap sprays an authentic shimmering curtain of fine droplets + sunlit mist!
        if (hammerSnap) {
          for (const arm of sp.arms) {
            const emitAngle = arm.angle + sp.dir * 0.08;
            const nx = sp.pos.x + Math.cos(emitAngle) * 21;
            const nz = sp.pos.y + Math.sin(emitAngle) * 21;
            for (let k = 0; k < 5; k++) {
              const fan = emitAngle + (k - 2) * 0.065;
              const spd = 280 + Math.random() * 340;
              this.spawnDrop(
                nx,
                25.5,
                nz,
                Math.cos(fan) * spd,
                85 + Math.random() * 65,
                Math.sin(fan) * spd,
                0.38,
                1.25 + Math.random() * 0.7,
                true,
                false
              );
            }
            // Airy sunlit mist drifting along the stream
            const midDist = Math.min(arm.length * 0.65, sp.range * 0.55);
            const mistAng = emitAngle - sp.dir * 0.08;
            this.spawnMist(
              sp.pos.x + Math.cos(mistAng) * midDist,
              16,
              sp.pos.y + Math.sin(mistAng) * midDist,
              Math.cos(mistAng) * 75,
              18 + Math.random() * 14,
              Math.sin(mistAng) * 75,
              0.46,
              14,
              34
            );
          }
        }

        // Continuous frothy mist & splash droplets right at any blocked hedge/fence/birdbath impact!
        for (const arm of sp.arms) {
          if (arm.blocked && Math.random() < 0.7) {
            const ex = arm.hitPoint.x;
            const ez = arm.hitPoint.y;
            this.spawnMist(
              ex,
              14 + Math.random() * 10,
              ez,
              -Math.cos(arm.angle) * 45 + (Math.random() - 0.5) * 45,
              28 + Math.random() * 24,
              -Math.sin(arm.angle) * 45 + (Math.random() - 0.5) * 45,
              0.36,
              12,
              30
            );
            const bounceAng = arm.angle + Math.PI + (Math.random() - 0.5) * 1.9;
            const spd = 65 + Math.random() * 115;
            this.spawnDrop(
              ex,
              15 + Math.random() * 8,
              ez,
              Math.cos(bounceAng) * spd,
              70 + Math.random() * 95,
              Math.sin(bounceAng) * spd,
              0.28,
              1.7 + Math.random() * 0.9,
              true,
              true
            );
          } else if (!arm.blocked && Math.random() < 0.35) {
            // Soft outer-edge lawn landing ripple & mist
            this.spawnRipple(arm.hitPoint.x, arm.hitPoint.y, 14 + Math.random() * 7);
          }
        }
      }

      // Drop subtle fading wet-grass darkening swath behind the sweeping rain curtain
      const angleDiff = Math.abs(sp.angle - rig.lastTrailAngle);
      if (angleDiff >= 0.22) {
        rig.lastTrailAngle = sp.angle;
        for (const arm of sp.arms) {
          const sec = rig.wetSectors[rig.nextSectorIdx % rig.wetSectors.length];
          rig.nextSectorIdx++;
          sec.active = true;
          sec.age = 0;
          sec.mesh.visible = true;
          const len = Math.max(12, arm.length - 20);
          sec.mesh.scale.set(len, 1, 1.45);
          sec.mesh.position.set(
            Math.cos(arm.angle) * (20 + len * 0.5),
            0,
            Math.sin(arm.angle) * (20 + len * 0.5)
          );
          sec.mesh.rotation.y = -arm.angle;
          sec.mat.opacity = 0.22;
        }
      }
    }

    for (const sec of rig.wetSectors) {
      if (!sec.active) continue;
      sec.age += dt;
      if (sec.age >= sec.maxAge) {
        sec.active = false;
        sec.mesh.visible = false;
      } else {
        const life = 1 - sec.age / sec.maxAge;
        sec.mat.opacity = 0.22 * life * life;
      }
    }
  }

  private updateCatGrass(treats: TreatStickEntity[], time: number): void {
    for (let i = 0; i < treats.length; i++) {
      const t = treats[i];
      const rig = this.ensureCatGrassRig(i);
      rig.root.visible = true;
      rig.root.position.set(t.pos.x, 0, t.pos.y);

      const spawnU = t.spawnAnimTimer > 0 ? 1 - clamp01(t.spawnAnimTimer / 0.28) : 1;
      const sproutScale =
        spawnU < 1
          ? 0.1 + 0.9 * (1 + Math.sin(spawnU * Math.PI * 1.4) * 0.28 * (1 - spawnU)) * spawnU
          : 1;

      const amt = clamp01(t.amount / Math.max(1, t.maxAmount));
      const munchShake = t.activeEaters > 0 ? Math.sin(time * 28 + t.id) * 0.18 : 0;

      rig.clump.scale.set(
        sproutScale * (0.76 + 0.24 * Math.sqrt(amt)),
        sproutScale * (0.28 + 0.72 * Math.pow(amt, 0.72)),
        sproutScale * (0.76 + 0.24 * Math.sqrt(amt))
      );

      for (const b of rig.blades) {
        const breeze = Math.sin(time * 2.5 + b.phase + t.pos.x * 0.015) * 0.11;
        b.mesh.rotation.x = b.baseTilt + breeze + munchShake;
        b.mesh.scale.set(1, b.heightScale, 1);
      }

      rig.shadow.scale.setScalar(0.65 + 0.35 * sproutScale);
      rig.glowRingMat.color.set(t.activeEaters > 0 ? '#ffe66d' : '#7ef287');
      rig.glowRingMat.opacity =
        (t.activeEaters > 0
          ? 0.56 + Math.sin(time * 12) * 0.16
          : 0.3 + Math.sin(t.pulsePhase) * 0.08) * sproutScale;
    }

    for (let i = treats.length; i < this.grassRigs.length; i++) {
      this.grassRigs[i].root.visible = false;
    }
  }

  public dispose(): void {
    this.root.removeFromParent();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
