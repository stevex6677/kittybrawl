import { BackyardEffects3D } from './backyardEffects';
import { SnowBackyardEffects3D } from './snowBackyardEffects';
import { TreehouseEffects3D } from './treehouseEffects';
import { BathEffects } from './bathEffects';
import { KitchenItems3D } from './kitchenItems3d';
import { WaterParkEffects3D, type KayakPaddleGripWorld } from './waterparkEffects';
import * as THREE from 'three';
import { getJumpableSurfaceAt } from '../arena';
import { GameEngine } from '../engine';
import { BREEDS } from '../render/cat';
import {
  ArenaMap,
  BombEntity,
  BreakableBoxEntity,
  DartProjectile,
  ExplosionEffect,
  MagicTomeEntity,
  MAX_PLAYERS,
  PlayerId,
  PushablePropEntity,
  SlashEffect,
  TreatFlavor,
  TreatStickEntity,
} from '../types';
import { getPlayerAccentColor, getPlayerColor } from '../ui/players';
import { ActiveCatScratchInfo, ActiveCatThrowInfo } from './cat3d';
import { AutomaticFeeder3D } from './feeder3d';
import { getArenaSurfaceY } from './sceneBase3d';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
/** Flight distance (world units) a seated overhand pitch takes to whip the paw from behind the ear to the front */
const PITCH_RELEASE_DIST = 26;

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

function makeMysteryBoxFaceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  // Warm corrugated kraft cardboard base
  const grad = g.createLinearGradient(0, 0, S, S);
  grad.addColorStop(0, '#deb37c');
  grad.addColorStop(0.5, '#cc9a5e');
  grad.addColorStop(1, '#b68145');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  // Subtle cardboard corrugation lines
  g.fillStyle = 'rgba(92, 54, 18, 0.1)';
  for (let y = 0; y < S; y += 6) {
    g.fillRect(0, y, S, 2);
  }

  // Thick royal-purple + gold border trim so it pops unmistakably from static decor
  g.strokeStyle = '#6d28d9';
  g.lineWidth = 10;
  g.strokeRect(5, 5, S - 10, S - 10);
  g.strokeStyle = '#ffd166';
  g.lineWidth = 3;
  g.strokeRect(12, 12, S - 24, S - 24);

  // Diagonal magic tape stripe across center
  g.fillStyle = 'rgba(124, 58, 237, 0.28)';
  g.fillRect(0, S / 2 - 14, S, 28);

  // Glowing golden "?" mystery badge in the middle
  const glow = g.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, 42);
  glow.addColorStop(0, 'rgba(255, 236, 153, 0.85)');
  glow.addColorStop(0.6, 'rgba(199, 125, 255, 0.35)');
  glow.addColorStop(1, 'rgba(199, 125, 255, 0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, S, S);

  g.font = '900 72px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 8;
  g.strokeStyle = '#3b1066';
  g.strokeText('?', S / 2, S / 2 + 4);
  g.fillStyle = '#ffe566';
  g.fillText('?', S / 2, S / 2 + 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTomePageTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  g.fillStyle = '#fff7e0';
  g.fillRect(0, 0, S, S);
  g.strokeStyle = '#d4a359';
  g.lineWidth = 4;
  g.strokeRect(6, 6, S - 12, S - 12);

  // Glowing arcane cat-paw & star glyph on the open spellbook page
  g.fillStyle = '#9333ea';
  g.beginPath();
  g.ellipse(S / 2, S / 2 + 12, 22, 17, 0, 0, Math.PI * 2);
  g.fill();
  for (const [tx, ty] of [
    [-20, -14],
    [-7, -23],
    [7, -23],
    [20, -14],
  ]) {
    g.beginPath();
    g.arc(S / 2 + tx, S / 2 + ty, 8.5, 0, Math.PI * 2);
    g.fill();
  }

  g.fillStyle = '#f59e0b';
  g.fillRect(16, S - 22, S - 32, 5);
  g.fillRect(24, 16, S - 48, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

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
  coil: THREE.Mesh;
  snowball: THREE.Mesh;
  trail: THREE.Mesh;
  pickupRing: THREE.Mesh;
  pickupRingMat: THREE.MeshBasicMaterial;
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

interface BoxSlot {
  group: THREE.Group;
  crateGroup: THREE.Group;
  shadow: THREE.Mesh;
  glowRing: THREE.Mesh;
  glowRingMat: THREE.MeshBasicMaterial;
  sparkleOrb: THREE.Mesh;
}

interface PushablePropSlot {
  group: THREE.Group;
  propGroup: THREE.Group;
  waterCupGroup: THREE.Group;
  remoteGroup: THREE.Group;
  coffeeMugGroup: THREE.Group;
  shadow: THREE.Mesh;
  ringGroup: THREE.Group;
  ringMesh: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  arrowPivot: THREE.Group;
  arrowMesh: THREE.Mesh;
  arrowMat: THREE.MeshBasicMaterial;
}

interface TomeSlot {
  group: THREE.Group;
  bookGroup: THREE.Group;
  leftWing: THREE.Group;
  rightWing: THREE.Group;
  runeGlow: THREE.Mesh;
  starsGroup: THREE.Group;
  shadow: THREE.Mesh;
  haloRing: THREE.Mesh;
  haloRingMat: THREE.MeshBasicMaterial;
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

  private readonly helixGeo: THREE.BufferGeometry;
  private readonly snowballGeo: THREE.BufferGeometry;
  private readonly snowballMat: THREE.MeshStandardMaterial;
  private readonly balloonGeo: THREE.BufferGeometry;
  private readonly treatTubeGeo: THREE.BufferGeometry;
  private readonly puddleGeo: THREE.BufferGeometry;
  private readonly gashBladeGeo: THREE.BufferGeometry;
  private readonly throwRingGeo: THREE.BufferGeometry;
  private readonly trailTex: THREE.CanvasTexture;
  private readonly mysteryBoxTex: THREE.CanvasTexture;
  private readonly tomePageTex: THREE.CanvasTexture;
  private readonly shadowTex: THREE.Texture;

  private readonly springSlots: SpringSlot[] = [];
  private readonly balloonSlots: BalloonSlot[] = [];
  private readonly treatSlots: TreatSlot[] = [];
  private readonly boxSlots: BoxSlot[] = [];
  private bath?: BathEffects;
  private backyard?: BackyardEffects3D;
  private snowBackyard?: SnowBackyardEffects3D;
  private waterpark?: WaterParkEffects3D;
  private treehouse?: TreehouseEffects3D;
  private readonly kitchen = new KitchenItems3D();
  private readonly pushablePropSlots: PushablePropSlot[] = [];
  private readonly tomeSlots: TomeSlot[] = [];
  private readonly scratchRigs: ClawScratchRig[] = [];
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
  private prevPlayerHp: number[] = Array.from({ length: MAX_PLAYERS }, () => 100);
  private arena!: ArenaMap;

  private surfaceY(x: number, y: number): number {
    return getArenaSurfaceY(this.arena, x, y);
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
  private readonly feeder3d: AutomaticFeeder3D;
  private readonly maxDroplets = 128;
  private readonly maxFurTufts = 96;
  private readonly maxParticles = 180;

  private readonly dummy = new THREE.Object3D();
  private readonly colorScratch = new THREE.Color();
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(shadowTexture: THREE.Texture) {
    this.shadowTex = shadowTexture;
    this.helixGeo = this.track(buildHelixGeometry('#ffffff', '#fff5cc'));
    this.snowballGeo = this.track(new THREE.IcosahedronGeometry(7.8, 1));
    {
      const pos = this.snowballGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const bump = 1 + Math.sin(x * 0.65) * Math.cos(y * 0.58) * Math.sin(z * 0.72) * 0.14;
        pos.setXYZ(i, x * bump, y * bump, z * bump);
      }
      this.snowballGeo.computeVertexNormals();
    }
    this.snowballMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf4faff,
        emissive: 0xbae6fd,
        emissiveIntensity: 0.14,
        roughness: 0.78,
        metalness: 0.02,
      })
    );
    this.balloonGeo = this.track(buildBalloonTeardropGeometry());
    this.treatTubeGeo = this.track(buildTreatTubeGeometry());
    this.puddleGeo = this.track(new THREE.CircleGeometry(1, 24));
    this.trailTex = this.track(makeSwooshTrailTexture());
    this.mysteryBoxTex = this.track(makeMysteryBoxFaceTexture());
    this.tomePageTex = this.track(makeTomePageTexture());

    // Razor diamond blade for on-hit 4-claw cross-gash impact flash
    const gashShape = new THREE.Shape();
    gashShape.moveTo(-16, 0);
    gashShape.quadraticCurveTo(0, 2.2, 16, 0);
    gashShape.quadraticCurveTo(0, -2.2, -16, 0);
    this.gashBladeGeo = this.track(new THREE.ShapeGeometry(gashShape));
    this.throwRingGeo = this.track(new THREE.RingGeometry(0.68, 1.0, 28));

    this.ensureScratchRig(0);
    this.ensureScratchRig(1);
    this.feeder3d = new AutomaticFeeder3D(shadowTexture);
    this.root.add(this.feeder3d.root);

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
    this.prewarmPools();
  }

  /**
   * Pre-allocates 1 hidden slot of every lazy prop/VFX pool + splash puddle template so
   * `renderer.compile(scene, camera)` compiles all prop/VFX WebGL shaders during load
   * instead of stalling mid-match on the first spring/balloon/treat/box/tome spawn.
   */
  private prewarmPools(): void {
    this.ensureSpringSlot(0).group.visible = false;
    this.ensureBalloonSlot(0).group.visible = false;
    this.ensureTreatSlot(0).group.visible = false;
    this.ensureBoxSlot(0).group.visible = false;
    this.ensurePushablePropSlot(0).group.visible = false;
    this.ensureTomeSlot(0).group.visible = false;
    this.ensureSplashDome(0).group.visible = false;

    const puddleTemplateMat = this.track(
      new THREE.MeshPhysicalMaterial({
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
      })
    );
    const puddleTemplate = new THREE.Mesh(this.puddleGeo, puddleTemplateMat);
    puddleTemplate.visible = false;
    this.root.add(puddleTemplate);
  }

  private ensureScratchRig(ownerId: PlayerId): ClawScratchRig {
    while (this.scratchRigs.length <= ownerId) {
      this.scratchRigs.push(this.createScratchRig(this.scratchRigs.length));
    }
    return this.scratchRigs[ownerId];
  }

  private createScratchRig(ownerId: PlayerId): ClawScratchRig {
    const group = new THREE.Group();
    group.visible = false;

    const outerBuf = createMultiClawRibbonGeometry();
    this.track(outerBuf.geo);
    const outerMat = this.track(
      new THREE.MeshBasicMaterial({
        color: getPlayerColor(ownerId),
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
    this.prevPlayerHp = Array.from({ length: MAX_PLAYERS }, (_, i) => engine.players[i]?.hp ?? 100);
    if (engine.feeder) this.feeder3d.syncFromEngine(engine.feeder);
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
    this.bath?.dispose();
    this.bath = undefined;
    this.backyard?.dispose();
    this.backyard = undefined;
    this.snowBackyard?.dispose();
    this.snowBackyard = undefined;
    this.waterpark?.dispose();
    this.waterpark = undefined;
    this.treehouse?.dispose();
    this.treehouse = undefined;
    this.kitchen.dispose();
    this.feeder3d.clearTransient();
  }

  public update(
    engine: GameEngine,
    simDt: number,
    time: number,
    scratchInfos: ActiveCatScratchInfo[],
    throwInfos: ActiveCatThrowInfo[],
    onBalloonSplashCat?: (playerId: PlayerId) => void,
    paddleGrips?: readonly KayakPaddleGripWorld[]
  ): void {
    this.arena = engine.arena;
    if (engine.arena.waterpark) {
      for (const slot of this.springSlots) slot.group.visible = false;
      for (const slot of this.balloonSlots) slot.group.visible = false;
      for (const slot of this.treatSlots) slot.group.visible = false;
      for (const slot of this.boxSlots) slot.group.visible = false;
      this.feeder3d.root.visible = false;
      this.bath?.dispose();
      this.bath = undefined;
      this.backyard?.dispose();
      this.backyard = undefined;
      this.snowBackyard?.dispose();
      this.snowBackyard = undefined;
      this.treehouse?.dispose();
      this.treehouse = undefined;
      if (!this.waterpark) {
        this.waterpark = new WaterParkEffects3D();
        this.root.add(this.waterpark.root);
      }
      this.waterpark.update(engine, time, paddleGrips);
    } else {
      if (this.waterpark) {
        this.waterpark.dispose();
        this.waterpark = undefined;
      }
      if (engine.arena.bath) {
        for (const slot of this.springSlots) slot.group.visible = false;
        (this.bath ??= new BathEffects(this.root)).update(engine);
      } else {
        this.bath?.dispose();
        this.bath = undefined;
        this.updateSprings(engine, simDt, time, throwInfos);
      }
      this.updateBalloons(engine.bombs, engine.config.bombBlastRadius, time);
      if (engine.arena.backyard) {
        // Backyard replaces Treat Sticks with swaying 3D Cat Grass and Auto Feeder with the BBQ Grill!
        for (const slot of this.treatSlots) slot.group.visible = false;
        this.feeder3d.root.visible = false;
        if (this.snowBackyard) {
          this.snowBackyard.dispose();
          this.snowBackyard = undefined;
        }
        if (this.treehouse) {
          this.treehouse.dispose();
          this.treehouse = undefined;
        }
        if (!this.backyard) {
          this.backyard = new BackyardEffects3D(this.shadowTex);
          this.root.add(this.backyard.root);
        }
        this.backyard.update(engine, time);
      } else if (engine.arena.snowBackyard) {
        // Snowy Backyard keeps standard Treat Sticks and replaces the Auto Feeder with the outdoor BBQ Grill!
        this.feeder3d.root.visible = false;
        if (this.backyard) {
          this.backyard.dispose();
          this.backyard = undefined;
        }
        if (this.treehouse) {
          this.treehouse.dispose();
          this.treehouse = undefined;
        }
        this.updateTreatSticks(engine.treats, time);
        if (!this.snowBackyard) {
          this.snowBackyard = new SnowBackyardEffects3D(this.shadowTex);
          this.root.add(this.snowBackyard.root);
        }
        this.snowBackyard.update(engine, time);
      } else if (engine.arena.treehouse) {
        // Treehouse Park omits the Auto Feeder and replaces Treat Sticks with swaying 3D Cat Grass,
        // plus renders animated Giant Seesaws, swaying Rope Bridges & drifting leaves!
        for (const slot of this.treatSlots) slot.group.visible = false;
        this.feeder3d.root.visible = false;
        if (this.backyard) {
          this.backyard.dispose();
          this.backyard = undefined;
        }
        if (this.snowBackyard) {
          this.snowBackyard.dispose();
          this.snowBackyard = undefined;
        }
        if (!this.treehouse) {
          this.treehouse = new TreehouseEffects3D(this.shadowTex);
          this.root.add(this.treehouse.root);
        }
        this.treehouse.update(engine, time);
      } else {
        if (this.backyard) {
          this.backyard.dispose();
          this.backyard = undefined;
        }
        if (this.snowBackyard) {
          this.snowBackyard.dispose();
          this.snowBackyard = undefined;
        }
        if (this.treehouse) {
          this.treehouse.dispose();
          this.treehouse = undefined;
        }
        this.updateTreatSticks(engine.treats, time);
        if (engine.feeder) {
          this.feeder3d.root.visible = true;
          this.feeder3d.update(
            engine.feeder,
            this.surfaceY(engine.feeder.pos.x, engine.feeder.pos.y),
            simDt,
            time
          );
        } else {
          this.feeder3d.root.visible = false;
        }
      }
      this.updateBreakableBoxes(engine.boxes, time);
    }
    this.kitchen.update(engine, this.root);
    this.updatePushableProps(engine.pushableProps, time);
    this.updateTomes(engine.tomes, time);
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
      const coil = new THREE.Mesh(this.helixGeo, mat);
      coil.castShadow = true;
      bodyGroup.add(coil);

      const snowball = new THREE.Mesh(this.snowballGeo, this.snowballMat);
      snowball.castShadow = true;
      snowball.visible = false;
      bodyGroup.add(snowball);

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

      // Subtle glowing floor halo for collectible grounded springs
      const pickupRingGeo = this.track(new THREE.RingGeometry(11.5, 14.5, 24));
      pickupRingGeo.rotateX(-Math.PI / 2);
      const pickupRingMat = this.track(
        new THREE.MeshBasicMaterial({
          color: '#ffe89a',
          transparent: true,
          opacity: 0.65,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const pickupRing = new THREE.Mesh(pickupRingGeo, pickupRingMat);
      pickupRing.visible = false;
      group.add(pickupRing);

      this.root.add(group);
      this.springSlots.push({
        group,
        bodyGroup,
        coil,
        snowball,
        trail,
        pickupRing,
        pickupRingMat,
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
    throwInfos: ActiveCatThrowInfo[]
  ): void {
    const darts = engine.darts;
    for (let i = 0; i < darts.length; i++) {
      const d = darts[i];
      const slot = this.ensureSpringSlot(i);
      slot.group.visible = true;

      const grounded = d.grounded;
      const floorSurfY = this.surfaceY(d.pos.x, d.pos.y);
      const furnSurfY = getJumpableSurfaceAt(engine.arena, d.pos, 0, d.z + 10);
      const surfY = Math.max(floorSurfY, furnSurfY);
      const idleBob = grounded && d.vz === 0 ? 1.2 + Math.sin(time * 4.5 + d.id * 1.7) * 1.1 : 0;
      const baseHeight = grounded
        ? Math.max(floorSurfY, d.z) + 4.2 + idleBob
        : Math.max(surfY + 12, d.z);

      // Spawn a crisp 3D wrist-flick release ring when a fresh toy spring is pitched!
      const tInfo = throwInfos[d.ownerId];
      const isMega = Boolean(d.megaShot);
      if (!this.seenThrownDarts.has(d)) {
        this.seenThrownDarts.add(d);
        if (!grounded && !d.hasBounced && d.distanceTraveled < 64) {
          const ringMat = new THREE.MeshBasicMaterial({
            color: isMega ? '#ffd166' : getPlayerAccentColor(d.ownerId),
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            side: THREE.DoubleSide,
          });
          const ringMesh = new THREE.Mesh(this.throwRingGeo, ringMat);
          const rx = d.pos.x + Math.cos(d.angle) * 6;
          const rz = d.pos.y + Math.sin(d.angle) * 6;
          const ry = tInfo?.pitched ? d.z + 8 : tInfo?.active ? Math.max(17, tInfo.pawWorld.y) : 20.5;
          ringMesh.position.set(rx, ry, rz);
          ringMesh.rotation.y = -d.angle + Math.PI / 2;
          ringMesh.scale.setScalar(isMega ? 9.0 : 5.5);
          this.root.add(ringMesh);
          this.throwRings.push({ mesh: ringMesh, mat: ringMat, life: 0, max: isMega ? 0.26 : 0.2 });
        }
      }

      // Seamlessly transition newborn spring from the cat's throwing paw onto the flight line!
      let renderX = d.pos.x;
      let renderY = baseHeight;
      let renderZ = d.pos.y;
      let launchStretch = 0;
      let trailScale = 1;

      // (a spring headed for a target close by has to leave the paw sooner)
      const near = d.elevationDist > 0 ? Math.max(16, d.elevationDist * 0.65) : Infinity;
      const blendDist = Math.min(near, tInfo?.pitched ? PITCH_RELEASE_DIST + 50 : 54);
      if (!grounded && !d.hasBounced && d.distanceTraveled < blendDist && tInfo?.active) {
        // Pitched: stays in the paw until the arm has come over, then leaves it at full stretch
        const hold = tInfo.pitched ? Math.min(PITCH_RELEASE_DIST, near * 0.35) : 0;
        const u = clamp01((d.distanceTraveled - hold) / (blendDist - hold));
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
        grounded || horizSpeed < 1
          ? grounded
            ? Math.sin(time * 3.5 + d.id) * 0.1
            : 0
          : Math.max(-1.15, Math.min(1.15, Math.atan2(d.vz, horizSpeed)));
      slot.bodyGroup.rotation.z = pitch;

      const isSnowball = Boolean(d.snowball);
      const megaScale = isMega ? 1.72 : 1;
      slot.coil.visible = !isSnowball;
      slot.snowball.visible = isSnowball;

      if (isSnowball) {
        const stretch = 1 + launchStretch * 0.45;
        const squash = 1 / Math.sqrt(stretch);
        slot.snowball.scale.set(stretch * megaScale, squash * megaScale, squash * megaScale);
        slot.snowball.rotation.set(time * 12 + d.id, time * 9, time * 14);
        slot.trail.visible = !grounded && trailScale > 0.12;
        if (!grounded) {
          slot.trail.scale.set(trailScale * (isMega ? 1.55 : 0.85), 1, isMega ? 1.65 : 0.85);
          slot.trailMat.color.set(isMega ? '#ffd166' : '#dff3ff');
        }
      } else {
        slot.mat.color.set(isMega ? '#ff8533' : d.color);
        slot.mat.emissive.set(isMega ? '#ff5400' : '#000000');
        slot.mat.emissiveIntensity = isMega ? 0.55 + 0.2 * Math.sin(time * 24) : 0;
        const activeCoil = slot.coil;

        const boing =
          Math.sin(d.sinceBounce * 40) * Math.exp(-d.sinceBounce * 7) * 0.54;
        const flight = grounded
          ? Math.sin(time * 30) * 0.2 * clamp01(d.stuckTimer / 0.55)
          : Math.sin(time * 22 + d.id) * 0.1;
        const axial = Math.max(0.42, 1 + boing + flight + launchStretch);
        const radial = 1 / Math.sqrt(axial);

        activeCoil.scale.set(axial * megaScale, radial * megaScale, radial * megaScale);
        activeCoil.rotation.x = grounded ? d.id * 1.3 + time * 1.2 : time * 15 + d.id;

        slot.mat.opacity = 1;
        slot.trail.visible = !grounded && trailScale > 0.12;
        if (!grounded) {
          slot.trail.scale.set(trailScale * (isMega ? 1.6 : 1), 1, isMega ? 1.75 : 1);
          slot.trailMat.color.set(isMega ? '#ff9f43' : d.color);
        }
      }

      const renderFloorY = this.surfaceY(renderX, renderZ);
      const renderFurnY = getJumpableSurfaceAt(
        engine.arena,
        { x: renderX, y: renderZ },
        0,
        renderY + 10
      );
      const renderSurfY = Math.max(
        renderFloorY,
        renderY >= renderFurnY - 4 ? renderFurnY : 0
      );
      const heightAboveSurf = Math.max(0, renderY - renderSurfY);
      slot.shadow.visible = true;
      slot.shadow.position.set(grounded ? 0 : 2.5, -renderY + renderSurfY + 0.14, grounded ? 0 : 3.0);
      slot.shadow.scale.setScalar(
        (grounded ? 0.85 : Math.max(0.55, 1.0 - heightAboveSurf * 0.0045)) * (isMega ? 1.48 : 1)
      );
      slot.shadowMat.opacity = grounded
        ? 0.42
        : Math.max(0.2, 0.58 - heightAboveSurf * 0.0045);

      // Pulsing golden pickup halo on the surface beneath grounded collectible springs
      slot.pickupRing.visible = grounded && d.collectible;
      if (slot.pickupRing.visible) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 5.2 + d.id * 1.3);
        slot.pickupRing.position.set(0, -renderY + renderSurfY + 0.22, 0);
        slot.pickupRing.scale.setScalar(0.92 + pulse * 0.16);
        slot.pickupRingMat.opacity = d.pickupDelay > 0 ? 0.22 : 0.42 + pulse * 0.32;
      }
    }

    // Springs and snowballs held in a cocked paw reuse the slots after the flying ones
    let used = darts.length;
    for (const p of engine.players) {
      const held = throwInfos[p.id];
      if (!held?.active || held.holding <= 0.01) continue;
      const mega = p.megaShotCharges > 0;
      const size = held.holding * (mega ? 1.72 : 1);
      const slot = this.ensureSpringSlot(used++);
      slot.group.visible = true;
      slot.group.position.copy(held.pawWorld);
      slot.group.rotation.set(0, -p.facingAngle, 0);
      slot.trail.visible = false;
      slot.shadow.visible = false;
      slot.pickupRing.visible = false;
      slot.coil.visible = !p.snowBackyard;
      slot.snowball.visible = Boolean(p.snowBackyard);
      if (p.snowBackyard) {
        slot.bodyGroup.rotation.z = 0;
        slot.snowball.scale.setScalar(size);
        slot.snowball.rotation.set(0.4, 0.7, 0);
      } else {
        // The paw squeezes the spring tighter as the throw charges
        const axial = 0.82 - 0.24 * held.charge;
        slot.bodyGroup.rotation.z = 0.3;
        slot.coil.scale.set(axial * size, size / Math.sqrt(axial), size / Math.sqrt(axial));
        slot.coil.rotation.x = p.id;
        slot.mat.color.set(mega ? '#ff8533' : p.color);
        slot.mat.emissive.set(mega ? '#ff5400' : '#000000');
        slot.mat.emissiveIntensity = mega ? 0.55 + 0.2 * Math.sin(time * 24) : 0;
        slot.mat.opacity = 1;
      }
    }

    for (let i = used; i < this.springSlots.length; i++) {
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
  // 2c. Breakable Floor Mystery Boxes (Melee or Toy Spring Smashes Them)
  // ---------------------------------------------------------------------------

  private ensureBoxSlot(index: number): BoxSlot {
    while (this.boxSlots.length <= index) {
      const group = new THREE.Group();
      const crateGroup = new THREE.Group();

      const boxMat = this.track(
        new THREE.MeshStandardMaterial({
          map: this.mysteryBoxTex,
          roughness: 0.62,
          metalness: 0.05,
        })
      );
      const tapeMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#7c3aed',
          emissive: '#4c1d95',
          emissiveIntensity: 0.35,
          roughness: 0.32,
          metalness: 0.15,
        })
      );
      const goldMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#ffd166',
          emissive: '#b45309',
          emissiveIntensity: 0.38,
          roughness: 0.22,
          metalness: 0.65,
        })
      );

      const cube = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(28, 25, 28)),
        boxMat
      );
      cube.position.y = 12.5;
      cube.castShadow = true;
      cube.receiveShadow = true;
      crateGroup.add(cube);

      // Decorative purple-gold crossed ribbon/tape lid strips
      const strapA = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(29.2, 2.2, 5.2)),
        tapeMat
      );
      strapA.position.y = 24.4;
      const strapB = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(5.2, 2.2, 29.2)),
        tapeMat
      );
      strapB.position.y = 24.4;
      const topBow = new THREE.Mesh(
        this.track(new THREE.OctahedronGeometry(3.6, 0)),
        goldMat
      );
      topBow.position.y = 27.6;
      topBow.scale.set(1.2, 0.75, 1.2);
      crateGroup.add(strapA, strapB, topBow);

      // Floating subtle magic mote above the box hinting at Meowgic Tome inside
      const sparkleOrb = new THREE.Mesh(
        this.track(new THREE.OctahedronGeometry(2.4, 0)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: '#ffe566',
            transparent: true,
            opacity: 0.85,
          })
        )
      );
      sparkleOrb.position.set(0, 33, 0);
      crateGroup.add(sparkleOrb);

      group.add(crateGroup);

      const shadow = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(46, 46)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: this.shadowTex,
            transparent: true,
            opacity: 0.68,
            depthWrite: false,
          })
        )
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(2.5, 0.1, 3.0);
      group.add(shadow);

      const glowRingMat = this.track(
        new THREE.MeshBasicMaterial({
          color: '#ffd166',
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const glowRing = new THREE.Mesh(
        this.track(new THREE.RingGeometry(21.5, 24.8, 36)),
        glowRingMat
      );
      glowRing.rotation.x = -Math.PI / 2;
      glowRing.position.y = 0.16;
      group.add(glowRing);

      this.root.add(group);
      this.boxSlots.push({
        group,
        crateGroup,
        shadow,
        glowRing,
        glowRingMat,
        sparkleOrb,
      });
    }
    return this.boxSlots[index];
  }

  private updateBreakableBoxes(boxes: BreakableBoxEntity[], time: number): void {
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      const slot = this.ensureBoxSlot(i);
      slot.group.visible = true;

      const surfY = b.z !== undefined ? b.z : this.surfaceY(b.pos.x, b.pos.y);
      slot.group.position.set(b.pos.x, surfY, b.pos.y);

      const drop =
        b.spawnAnimTimer > 0 ? Math.pow(b.spawnAnimTimer / 0.3, 2) * 130 : 0;
      const landed = 1 - clamp01(drop / 130);

      // Playful periodic mystery-box rattle/hop every ~2.4s so players know it's breakable!
      const cycle = (time + b.id * 0.73) % 2.4;
      const rattle = cycle < 0.42 ? Math.sin((cycle / 0.42) * Math.PI) : 0;
      const rockZ = rattle * Math.sin(cycle * 38) * 0.13;
      const hopY = rattle * 3.4;

      slot.crateGroup.position.set(0, drop + hopY, 0);
      slot.crateGroup.rotation.set(0, b.angle, rockZ);
      const squash =
        b.spawnAnimTimer > 0 && b.spawnAnimTimer < 0.08 ? 0.84 : 1.0;
      slot.crateGroup.scale.set(
        (1 / Math.sqrt(squash)) * (0.85 + 0.15 * landed),
        squash * (0.85 + 0.15 * landed),
        (1 / Math.sqrt(squash)) * (0.85 + 0.15 * landed)
      );

      slot.sparkleOrb.position.y = 33 + Math.sin(time * 4.5 + b.id) * 2.8;
      slot.sparkleOrb.rotation.y = time * 3.2;
      slot.sparkleOrb.rotation.x = time * 2.1;

      slot.shadow.scale.setScalar(0.55 + 0.45 * landed);
      slot.glowRingMat.opacity = (0.38 + Math.sin(b.pulsePhase * 1.4) * 0.16) * landed;
      const ringScale = 1 + Math.sin(b.pulsePhase * 1.4) * 0.04;
      slot.glowRing.scale.setScalar(ringScale);
    }

    for (let i = boxes.length; i < this.boxSlots.length; i++) {
      this.boxSlots[i].group.visible = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 2d. Pushable Furniture Props (Water Cup, TV Remote, Coffee Mug)
  // ---------------------------------------------------------------------------

  private ensurePushablePropSlot(index: number): PushablePropSlot {
    while (this.pushablePropSlots.length <= index) {
      const group = new THREE.Group();
      const propGroup = new THREE.Group();

      // 1) Tall Sparkling Water Cup (glass tumbler + vivid cyan water + ice cubes + straw)
      const waterCupGroup = new THREE.Group();
      const glassMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#e6f9ff',
          roughness: 0.05,
          metalness: 0.02,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.52,
          depthWrite: false,
        })
      );
      const waterMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#29b6f6',
          emissive: '#0277bd',
          emissiveIntensity: 0.34,
          roughness: 0.08,
          clearcoat: 1.0,
          transparent: true,
          opacity: 0.85,
        })
      );
      const iceMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#ffffff',
          emissive: '#b3e5fc',
          emissiveIntensity: 0.25,
          roughness: 0.12,
          clearcoat: 1.0,
        })
      );
      const strawMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#ff6b8b',
          emissive: '#8f1d3b',
          emissiveIntensity: 0.25,
          roughness: 0.3,
        })
      );

      const waterFill = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(6.0, 4.7, 13.5, 16)),
        waterMat
      );
      waterFill.position.y = 7.4;
      waterCupGroup.add(waterFill);

      const ice1 = new THREE.Mesh(this.track(new THREE.BoxGeometry(3.2, 2.8, 3.2)), iceMat);
      ice1.position.set(-1.6, 13.6, 1.0);
      ice1.rotation.set(0.3, 0.5, 0.2);
      const ice2 = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.8, 2.6, 2.8)), iceMat);
      ice2.position.set(1.8, 13.3, -1.2);
      ice2.rotation.set(-0.2, 0.8, 0.35);
      waterCupGroup.add(ice1, ice2);

      const glassOuter = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(7.0, 5.4, 19.0, 18)),
        glassMat
      );
      glassOuter.position.y = 9.5;
      glassOuter.castShadow = true;
      waterCupGroup.add(glassOuter);

      const rim = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(6.9, 0.55, 8, 20)),
        iceMat
      );
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 19.0;
      waterCupGroup.add(rim);

      const straw = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(0.75, 0.75, 22, 8)),
        strawMat
      );
      straw.position.set(2.2, 13.5, 0);
      straw.rotation.z = -0.22;
      waterCupGroup.add(straw);
      propGroup.add(waterCupGroup);

      // 2) Chunky TV Remote Control (sleek dark chassis + glowing red power button + colorful keys)
      const remoteGroup = new THREE.Group();
      const bodyMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#252932',
          roughness: 0.32,
          metalness: 0.18,
        })
      );
      const remoteBody = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(10.8, 4.2, 26.0)),
        bodyMat
      );
      remoteBody.position.y = 2.6;
      remoteBody.castShadow = true;
      remoteGroup.add(remoteBody);

      // Glowing red power button at top
      const powerBtn = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.75, 1.75, 1.0, 12)),
        this.track(
          new THREE.MeshBasicMaterial({ color: '#ff4d5a' })
        )
      );
      powerBtn.position.set(-2.6, 5.0, -9.2);
      remoteGroup.add(powerBtn);

      // Bright cyan D-pad ring in middle
      const dpad = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(2.6, 0.75, 8, 16)),
        this.track(
          new THREE.MeshStandardMaterial({
            color: '#64dfdf',
            emissive: '#1d9bf0',
            emissiveIntensity: 0.45,
            roughness: 0.25,
          })
        )
      );
      dpad.rotation.x = Math.PI / 2;
      dpad.position.set(0, 5.0, -2.0);
      remoteGroup.add(dpad);

      // Colorful keypad buttons so the remote pops on dark or light furniture
      const keyColors = ['#ffd166', '#80ed99', '#4cc9f0', '#f7f9fc'];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) {
          const btn = new THREE.Mesh(
            this.track(new THREE.BoxGeometry(1.9, 0.9, 1.7)),
            this.track(
              new THREE.MeshStandardMaterial({
                color: keyColors[(r * 3 + c) % keyColors.length],
                emissive: keyColors[(r * 3 + c) % keyColors.length],
                emissiveIntensity: 0.22,
                roughness: 0.35,
              })
            )
          );
          btn.position.set((c - 1) * 2.8, 5.0, 3.6 + r * 3.1);
          remoteGroup.add(btn);
        }
      }
      propGroup.add(remoteGroup);

      // 3) Glossy Coral-Cream Ceramic Coffee Mug with chunky handle & latte foam top
      const coffeeMugGroup = new THREE.Group();
      const mugGlazeMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#ff8a65',
          emissive: '#7f240b',
          emissiveIntensity: 0.16,
          roughness: 0.14,
          clearcoat: 1.0,
          clearcoatRoughness: 0.08,
        })
      );
      const mugBody = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(6.8, 6.0, 15.5, 18)),
        mugGlazeMat
      );
      mugBody.position.y = 7.75;
      mugBody.castShadow = true;
      coffeeMugGroup.add(mugBody);

      const mugHandle = new THREE.Mesh(
        this.track(new THREE.TorusGeometry(4.0, 1.25, 10, 14, Math.PI * 1.15)),
        mugGlazeMat
      );
      mugHandle.rotation.z = -Math.PI / 2;
      mugHandle.position.set(-6.4, 8.0, 0);
      coffeeMugGroup.add(mugHandle);

      const coffeeTop = new THREE.Mesh(
        this.track(new THREE.CircleGeometry(6.1, 16)),
        this.track(new THREE.MeshStandardMaterial({ color: '#6b3e26', roughness: 0.3 }))
      );
      coffeeTop.rotation.x = -Math.PI / 2;
      coffeeTop.position.y = 15.6;
      const foamDot = new THREE.Mesh(
        this.track(new THREE.CircleGeometry(3.1, 12)),
        this.track(new THREE.MeshStandardMaterial({ color: '#fff4e6', roughness: 0.4 }))
      );
      foamDot.rotation.x = -Math.PI / 2;
      foamDot.position.y = 15.7;
      coffeeMugGroup.add(coffeeTop, foamDot);
      propGroup.add(coffeeMugGroup);

      group.add(propGroup);

      // Soft contact shadow directly underneath
      const shadow = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(30, 30)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: this.shadowTex,
            transparent: true,
            opacity: 0.56,
            depthWrite: false,
          })
        )
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(1.5, 0.25, 2.0);
      group.add(shadow);

      // Bright interactive pushable ring + animated edge-push directional chevron!
      const ringGroup = new THREE.Group();
      const ringMat = this.track(
        new THREE.MeshBasicMaterial({
          color: '#64dfdf',
          transparent: true,
          opacity: 0.72,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const ringMesh = new THREE.Mesh(
        this.track(new THREE.RingGeometry(14.5, 17.5, 32)),
        ringMat
      );
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.35;
      ringGroup.add(ringMesh);

      const arrowPivot = new THREE.Group();
      const arrowShape = new THREE.Shape();
      arrowShape.moveTo(27, 0);
      arrowShape.lineTo(19, -5.5);
      arrowShape.lineTo(21.2, 0);
      arrowShape.lineTo(19, 5.5);
      arrowShape.closePath();
      const arrowGeo = this.track(new THREE.ShapeGeometry(arrowShape));
      arrowGeo.rotateX(Math.PI / 2);
      const arrowMat = this.track(
        new THREE.MeshBasicMaterial({
          color: '#ffe066',
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
      arrowMesh.position.y = 0.42;
      arrowPivot.add(arrowMesh);
      ringGroup.add(arrowPivot);

      group.add(ringGroup);
      this.root.add(group);

      this.pushablePropSlots.push({
        group,
        propGroup,
        waterCupGroup,
        remoteGroup,
        coffeeMugGroup,
        shadow,
        ringGroup,
        ringMesh,
        ringMat,
        arrowPivot,
        arrowMesh,
        arrowMat,
      });
    }
    return this.pushablePropSlots[index];
  }

  private updatePushableProps(props: PushablePropEntity[], time: number): void {
    for (let i = 0; i < props.length; i++) {
      const p = props[i];
      const slot = this.ensurePushablePropSlot(i);
      slot.group.visible = true;

      slot.waterCupGroup.visible = p.kind === 'water-cup';
      slot.remoteGroup.visible = p.kind === 'remote';
      slot.coffeeMugGroup.visible = p.kind === 'coffee-mug';

      const dropSpawn =
        p.spawnAnimTimer > 0 ? Math.pow(p.spawnAnimTimer / 0.3, 2) * 85 : 0;
      const landed = 1 - clamp01(dropSpawn / 85);

      slot.group.position.set(p.pos.x, p.z, p.pos.y);

      const idleWiggle =
        p.state === 'on-surface' && Math.hypot(p.vel.x, p.vel.y) < 5
          ? Math.sin(p.pulsePhase * 1.6) * 0.06
          : 0;
      const hitPop = p.hitFlashTimer > 0 ? 1 + (p.hitFlashTimer / 0.18) * 0.18 : 1;

      slot.propGroup.position.set(0, dropSpawn, 0);
      slot.propGroup.rotation.set(
        p.tiltX + idleWiggle,
        -p.angle,
        p.tiltZ + idleWiggle * 0.6
      );
      slot.propGroup.scale.setScalar((0.82 + 0.18 * landed) * hitPop);

      const onSurface = p.state === 'on-surface';
      slot.ringGroup.visible = onSurface;
      slot.shadow.visible = onSurface;
      if (onSurface) {
        slot.shadow.scale.setScalar(0.55 + 0.45 * landed);
        const pulse = 0.5 + 0.5 * Math.sin(p.pulsePhase * 1.5);
        slot.ringMat.color.set(p.hitFlashTimer > 0 ? '#ffffff' : '#64dfdf');
        slot.ringMat.opacity = (0.48 + pulse * 0.32) * landed;
        slot.ringMesh.scale.setScalar(1 + pulse * 0.07);

        // Point animated chevron toward the nearest open drop edge!
        const edgeAngle = Math.atan2(p.nearestEdgeDir.y, p.nearestEdgeDir.x);
        slot.arrowPivot.rotation.y = -edgeAngle;
        const nudge = Math.sin(time * 6.5 + p.id) * 3.0;
        slot.arrowMesh.position.set(nudge, 0.42, 0);
        slot.arrowMat.opacity = (0.62 + 0.34 * Math.sin(time * 6.5 + p.id)) * landed;
      }
    }

    for (let i = props.length; i < this.pushablePropSlots.length; i++) {
      this.pushablePropSlots[i].group.visible = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 2e. Floating Glowing Meowgic Tome Power-Up
  // ---------------------------------------------------------------------------

  private ensureTomeSlot(index: number): TomeSlot {
    while (this.tomeSlots.length <= index) {
      const group = new THREE.Group();
      const bookGroup = new THREE.Group();

      const coverMat = this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#6d28d9',
          emissive: '#4c1d95',
          emissiveIntensity: 0.48,
          roughness: 0.25,
          metalness: 0.22,
          clearcoat: 0.85,
        })
      );
      const goldMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#ffd166',
          emissive: '#d97706',
          emissiveIntensity: 0.45,
          roughness: 0.2,
          metalness: 0.78,
        })
      );
      const pageMat = this.track(
        new THREE.MeshStandardMaterial({
          map: this.tomePageTex,
          emissive: '#fef3c7',
          emissiveIntensity: 0.28,
          roughness: 0.42,
        })
      );

      // Ornate gold spine
      const spine = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(3.2, 3.0, 20.5)),
        goldMat
      );
      bookGroup.add(spine);

      // Left & right open wings (hardcover + illuminated parchment pages)
      const buildWing = (side: -1 | 1): THREE.Group => {
        const wing = new THREE.Group();
        const cover = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(12.2, 1.5, 20.0)),
          coverMat
        );
        cover.position.set(side * 6.4, -0.35, 0);
        cover.castShadow = true;

        const trim = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(12.8, 0.7, 20.6)),
          goldMat
        );
        trim.position.set(side * 6.5, -0.85, 0);

        const pages = new THREE.Mesh(
          this.track(new THREE.BoxGeometry(10.8, 1.6, 18.2)),
          pageMat
        );
        pages.position.set(side * 5.8, 0.9, 0);
        wing.add(cover, trim, pages);
        return wing;
      };

      const leftWing = buildWing(-1);
      const rightWing = buildWing(1);
      bookGroup.add(leftWing, rightWing);

      // Shimmering arcane aura orb hovering over the open pages
      const runeGlow = new THREE.Mesh(
        this.track(new THREE.OctahedronGeometry(4.2, 1)),
        this.track(
          new THREE.MeshBasicMaterial({
            color: '#f5d0fe',
            transparent: true,
            opacity: 0.78,
          })
        )
      );
      runeGlow.position.set(0, 7.5, 0);
      bookGroup.add(runeGlow);

      // 3 orbiting golden magic stars
      const starsGroup = new THREE.Group();
      const starGeo = this.track(new THREE.OctahedronGeometry(2.1, 0));
      const starMat = this.track(
        new THREE.MeshBasicMaterial({ color: '#ffe566' })
      );
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        const st = new THREE.Mesh(starGeo, starMat);
        st.position.set(Math.cos(a) * 16.5, 5.5 + (k % 2) * 3.0, Math.sin(a) * 16.5);
        starsGroup.add(st);
      }
      bookGroup.add(starsGroup);

      group.add(bookGroup);

      const shadow = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(34, 34)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: this.shadowTex,
            transparent: true,
            opacity: 0.58,
            depthWrite: false,
          })
        )
      );
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.set(2.0, 0.12, 2.5);
      group.add(shadow);

      const haloRingMat = this.track(
        new THREE.MeshBasicMaterial({
          color: '#c77dff',
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const haloRing = new THREE.Mesh(
        this.track(new THREE.RingGeometry(17.5, 22.0, 36)),
        haloRingMat
      );
      haloRing.rotation.x = -Math.PI / 2;
      haloRing.position.y = 0.18;
      group.add(haloRing);

      this.root.add(group);
      this.tomeSlots.push({
        group,
        bookGroup,
        leftWing,
        rightWing,
        runeGlow,
        starsGroup,
        shadow,
        haloRing,
        haloRingMat,
      });
    }
    return this.tomeSlots[index];
  }

  private updateTomes(tomes: MagicTomeEntity[], time: number): void {
    for (let i = 0; i < tomes.length; i++) {
      const tm = tomes[i];
      const slot = this.ensureTomeSlot(i);
      slot.group.visible = true;

      const floorY = this.surfaceY(tm.pos.x, tm.pos.y);
      slot.group.position.set(tm.pos.x, floorY + tm.groundZ, tm.pos.y);

      const hoverBob = 14.5 + Math.sin(tm.bobPhase) * 3.8 + (tm.z - tm.groundZ);
      const spawnScale =
        tm.spawnAnimTimer > 0
          ? 0.45 + 0.55 * (1 - tm.spawnAnimTimer / 0.36)
          : 1.0;

      slot.bookGroup.position.set(0, hoverBob, 0);
      slot.bookGroup.rotation.set(0.32, time * 1.45 + tm.id, Math.sin(tm.bobPhase * 0.7) * 0.12);
      slot.bookGroup.scale.setScalar(spawnScale);

      // Gentle magical page flap!
      const flap = 0.34 + Math.sin(tm.bobPhase * 1.5) * 0.14;
      slot.leftWing.rotation.z = -flap;
      slot.rightWing.rotation.z = flap;

      slot.runeGlow.rotation.y = -time * 3.0;
      slot.runeGlow.scale.setScalar(0.85 + 0.25 * Math.sin(time * 5.2 + tm.id));
      slot.starsGroup.rotation.y = time * 2.8;

      const hFactor = clamp01(1 - (tm.z - tm.groundZ) / 90);
      slot.shadow.scale.setScalar(0.6 + 0.4 * hFactor);
      slot.haloRingMat.opacity = (0.42 + 0.28 * Math.sin(tm.bobPhase * 1.3)) * hFactor;
      slot.haloRing.scale.setScalar(1 + Math.sin(tm.bobPhase * 1.3) * 0.1);
    }

    for (let i = tomes.length; i < this.tomeSlots.length; i++) {
      this.tomeSlots[i].group.visible = false;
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
      if (ex.kind === 'mega') continue;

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
      const isMega = ex.kind === 'mega';
      slot.group.visible = true;
      const baseSurfY = this.surfaceY(ex.pos.x, ex.pos.y);
      slot.group.position.set(
        ex.pos.x,
        isMega ? Math.max(baseSurfY + 0.3, (ex.z ?? 0) * 0.45) : baseSurfY,
        ex.pos.y
      );

      if (isMega) {
        slot.domeMat.color.set('#ff8c38');
        slot.domeMat.emissive.set('#ff4500');
        slot.domeMat.emissiveIntensity = 0.72;
        slot.rippleMat.color.set('#ffe066');
      } else {
        slot.domeMat.color.set('#9ee0ff');
        slot.domeMat.emissive.set('#3898e8');
        slot.domeMat.emissiveIntensity = 0.35;
        slot.rippleMat.color.set('#e6f8ff');
      }

      const t = clamp01(ex.timer / Math.max(0.01, ex.duration));
      const fade = 1 - t;
      const rad = ex.radius * (0.28 + (isMega ? 0.72 : 0.65) * Math.sqrt(t));
      const domeH = ex.radius * (isMega ? 0.42 : 0.35 + 0.35 * Math.sin(t * Math.PI)) * (isMega ? 0.75 + 0.45 * Math.sin(t * Math.PI) : 1);

      slot.dome.scale.set(rad, domeH, rad);
      slot.domeMat.opacity = (isMega ? 0.68 : 0.62) * fade;

      const ripR = ex.radius * (0.25 + (isMega ? 0.98 : 0.95) * (1 - Math.pow(1 - t, 3)));
      slot.ripple.scale.setScalar(ripR);
      slot.rippleMat.opacity = (isMega ? 0.95 : 0.85) * fade;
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
    scratchInfos: ActiveCatScratchInfo[]
  ): void {
    // 1. Trigger a fresh 4-claw 3D scratch rig whenever a player performs a melee slash
    for (const sl of engine.slashes) {
      if (!this.seenSlashes.has(sl)) {
        this.seenSlashes.add(sl);
        if (sl.cloneId !== undefined || sl.kind === 'pillow') continue;
        const rig = this.ensureScratchRig(sl.ownerId);
        const info = scratchInfos[sl.ownerId];
        rig.active = true;
        rig.x = sl.pos.x;
        rig.y = sl.pos.y;
        rig.surfaceY = Math.max(this.surfaceY(sl.pos.x, sl.pos.y), sl.z);
        rig.facingAngle = sl.angle;
        rig.arcRad = sl.arcRad;
        rig.range = sl.range;
        rig.side = info?.active ? info.side : 1;
        rig.color = getPlayerColor(sl.ownerId);
        rig.duration = 0.36;
        // Sync initial progress if slash was already partially elapsed (e.g. frozen snapshot)
        rig.timer =
          clamp01(sl.timer / Math.max(0.01, sl.duration)) * (rig.duration * 0.54);
      }
    }

    // 2. Detect melee hit on opponent -> burst of breed-colored flying fur tufts + 4-claw gash!
    for (const p of engine.players) {
      const prev = this.prevPlayerHp[p.id] ?? p.hp;
      const lost = prev - p.hp;
      if (lost > 0.5) {
        let bestAttacker: PlayerId | null = null;
        let bestDist = engine.config.meleeRange + p.radius + 36;
        for (const other of engine.players) {
          if (other.id === p.id || other.hp <= 0) continue;
          const otherRig = this.scratchRigs[other.id];
          const otherInfo = scratchInfos[other.id];
          const otherScratching =
            Boolean(otherInfo?.active) ||
            Boolean(otherRig?.active) ||
            engine.slashes.some((s) => s.ownerId === other.id && s.kind !== 'pillow');
          if (!otherScratching) continue;
          const dist = Math.hypot(p.pos.x - other.pos.x, p.pos.y - other.pos.y);
          if (dist <= bestDist) {
            bestDist = dist;
            bestAttacker = other.id;
          }
        }
        if (bestAttacker !== null) {
          this.spawnMeleeFurHitBurst(
            engine,
            bestAttacker,
            p.id,
            scratchInfos[bestAttacker]?.side ?? 1
          );
        }
      }
      this.prevPlayerHp[p.id] = p.hp;
    }

    // 3. Advance & deform all players' 3D 4-claw scratch blades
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
      if (!owner) {
        rig.active = false;
        rig.group.visible = false;
        continue;
      }
      rig.x = THREE.MathUtils.lerp(rig.x, owner.pos.x, Math.min(1, simDt * 18));
      rig.y = THREE.MathUtils.lerp(rig.y, owner.pos.y, Math.min(1, simDt * 18));
      rig.surfaceY = Math.max(this.surfaceY(rig.x, rig.y), owner.z);

      // Subtle vertical slash tilt toward nearest enemy when fighting across different heights (table <-> floor)
      let nearestOpp = null;
      let nearestOppDist = Infinity;
      for (const cand of engine.players) {
        if (cand.id === owner.id || cand.hp <= 0) continue;
        const d = Math.hypot(cand.pos.x - owner.pos.x, cand.pos.y - owner.pos.y);
        if (d < nearestOppDist) {
          nearestOppDist = d;
          nearestOpp = cand;
        }
      }
      const heightDiff = nearestOpp ? nearestOpp.z - owner.z : 0;
      const crossHeightTilt =
        nearestOpp && nearestOppDist <= rig.range + nearestOpp.radius + 40 && Math.abs(heightDiff) > 8
          ? THREE.MathUtils.clamp(Math.atan2(heightDiff, Math.max(36, nearestOppDist)) * 0.65, -0.45, 0.45)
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
    this.feeder3d.dispose();
    for (const b of this.balloonSlots) {
      b.warnRing.geometry.dispose();
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
