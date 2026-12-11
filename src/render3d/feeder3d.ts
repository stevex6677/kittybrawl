import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mulberry32 } from '../render/view';
import { AutomaticFeederEntity } from '../types';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

interface FallingKibble {
  active: boolean;
  delay: number;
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
  vrz: number;
  scale: number;
  bounces: number;
  settleTimer: number;
  color: THREE.Color;
}

interface MoundNuggetSpec {
  x: number;
  z: number;
  baseY: number;
  threshold: number;
  rx: number;
  ry: number;
  rz: number;
  scale: number;
  colorHex: string;
}

const KIBBLE_SHADES = ['#c87c38', '#dfa952', '#9b5927', '#b76a2e', '#e5ba68'];

/**
 * Generates one of 5 rich illustrated bowl-interior images (256x256):
 *   stage 0 = Empty gleaming stainless steel bowl with embossed paw print
 *   stage 1 = Low kibble (1 small scoop in center, steel floor visible around edges)
 *   stage 2 = Medium kibble (solid appetizing layer filling half the bowl)
 *   stage 3 = High kibble (generous heaped mound nearly to the rim)
 *   stage 4 = Full / Overflowing kibble mountain with golden sheen highlights
 */
function makeBowlFoodStageTexture(stage: 0 | 1 | 2 | 3 | 4): THREE.CanvasTexture {
  const S = 256;
  const cx = S / 2;
  const cy = S / 2;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  // 1. Brushed stainless-steel bowl interior base
  const steelGrad = g.createRadialGradient(cx - 22, cy - 26, 8, cx, cy, S * 0.52);
  steelGrad.addColorStop(0, '#eef3f8');
  steelGrad.addColorStop(0.45, '#ccd5df');
  steelGrad.addColorStop(0.78, '#9aa6b4');
  steelGrad.addColorStop(1, '#6f7c8b');
  g.fillStyle = steelGrad;
  g.fillRect(0, 0, S, S);

  // Subtle concentric lathe-brushed steel rings
  g.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  g.lineWidth = 1.4;
  for (let r = 20; r < S * 0.48; r += 11) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }

  // Diagonal metallic specular sheen streak
  const sheen = g.createLinearGradient(0, 0, S, S);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.42, 'rgba(255,255,255,0.28)');
  sheen.addColorStop(0.55, 'rgba(255,255,255,0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, S, S);

  // Embossed cute cat paw print at bottom of empty steel bowl
  if (stage === 0) {
    g.save();
    g.translate(cx, cy + 4);
    g.fillStyle = 'rgba(84, 96, 112, 0.32)';
    // Main pad
    g.beginPath();
    g.ellipse(0, 14, 24, 18, 0, 0, Math.PI * 2);
    g.fill();
    // 4 toe beans
    const toes: [number, number, number][] = [
      [-26, -10, -0.35],
      [-9, -22, -0.12],
      [9, -22, 0.12],
      [26, -10, 0.35],
    ];
    for (const [tx, ty, rot] of toes) {
      g.save();
      g.translate(tx, ty);
      g.rotate(rot);
      g.beginPath();
      g.ellipse(0, 0, 9.5, 13, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // 2. Kibble fill backdrop disc sized to stage fullness
  const rng = mulberry32(4100 + stage * 917);
  const fillRadius =
    stage === 1 ? 74 : stage === 2 ? 104 : stage === 3 ? 120 : 128;

  // Soft dark-roasted shadow bed under the kibble cluster
  const bedGrad = g.createRadialGradient(
    cx - 10,
    cy - 10,
    fillRadius * 0.12,
    cx,
    cy,
    fillRadius
  );
  if (stage === 1) {
    bedGrad.addColorStop(0, '#8d5324');
    bedGrad.addColorStop(0.7, '#6f3e19');
    bedGrad.addColorStop(1, 'rgba(111, 62, 25, 0)');
  } else {
    bedGrad.addColorStop(0, '#9d5f2b');
    bedGrad.addColorStop(0.68, '#7a451d');
    bedGrad.addColorStop(0.95, '#593012');
    bedGrad.addColorStop(1, stage === 4 ? '#593012' : 'rgba(89, 48, 18, 0.2)');
  }
  g.fillStyle = bedGrad;
  g.beginPath();
  g.arc(cx, cy, fillRadius, 0, Math.PI * 2);
  g.fill();

  // 3. Illustrated individual kibble pieces (round, clover, fish-biscuit shapes)
  const pelletCount =
    stage === 1 ? 42 : stage === 2 ? 98 : stage === 3 ? 155 : 210;
  const maxR = fillRadius - (stage === 1 ? 10 : 6);

  const palette = [
    { base: '#c97e38', hi: '#f1c77d', rim: '#7b4318' },
    { base: '#b16528', hi: '#e3ac60', rim: '#693713' },
    { base: '#d99a48', hi: '#fae09e', rim: '#8d5520' },
    { base: '#8e4d1f', hi: '#c98646', rim: '#52290e' },
  ];

  // Draw in rings from outer edge inward so center pieces overlap naturally like a mound!
  const pellets: { x: number; y: number; r: number; dist: number; ang: number; kind: number; pal: number }[] = [];
  for (let i = 0; i < pelletCount; i++) {
    const u = Math.pow(rng(), stage === 1 ? 0.72 : 0.56);
    const dist = u * maxR;
    const theta = rng() * Math.PI * 2;
    const x = cx + Math.cos(theta) * dist;
    const y = cy + Math.sin(theta) * dist;
    const sizeBoost = stage >= 3 ? 1 + (1 - u) * 0.24 : 1;
    const r = (7.2 + rng() * 4.4) * sizeBoost;
    pellets.push({
      x,
      y,
      r,
      dist,
      ang: rng() * Math.PI * 2,
      kind: Math.floor(rng() * 3),
      pal: Math.floor(rng() * palette.length),
    });
  }
  // Painter's order: outer/lower pellets first, central peak pellets on top
  pellets.sort((a, b) => b.dist - a.dist);

  for (const p of pellets) {
    const col = palette[p.pal];
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.ang);

    // Contact micro-shadow
    g.fillStyle = 'rgba(42, 20, 6, 0.42)';
    g.beginPath();
    g.ellipse(1.6, 2.4, p.r * 1.05, p.r * 0.78, 0, 0, Math.PI * 2);
    g.fill();

    // Kibble body silhouette
    g.fillStyle = col.base;
    g.strokeStyle = col.rim;
    g.lineWidth = 1.4;
    g.beginPath();
    if (p.kind === 0) {
      // Classic rounded oval kibble biscuit
      g.ellipse(0, 0, p.r * 1.08, p.r * 0.78, 0, 0, Math.PI * 2);
    } else if (p.kind === 1) {
      // Cute 3-lobed triangle/clover cat kibble
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2;
        const lx = Math.cos(a) * p.r * 0.42;
        const ly = Math.sin(a) * p.r * 0.42;
        g.moveTo(lx + p.r * 0.62, ly);
        g.arc(lx, ly, p.r * 0.62, 0, Math.PI * 2);
      }
    } else {
      // Cute mini fish-shaped kibble cracker
      g.ellipse(-p.r * 0.14, 0, p.r * 0.92, p.r * 0.62, 0, 0, Math.PI * 2);
      g.moveTo(p.r * 0.55, 0);
      g.lineTo(p.r * 1.15, -p.r * 0.52);
      g.lineTo(p.r * 1.15, p.r * 0.52);
      g.closePath();
    }
    g.fill();
    g.stroke();

    // Warm sunlit top highlight dot
    g.fillStyle = col.hi;
    g.globalAlpha = 0.62;
    g.beginPath();
    g.ellipse(-p.r * 0.26, -p.r * 0.24, p.r * 0.44, p.r * 0.26, -0.3, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // Stage 3 & 4: warm radial dome illumination + golden fullness shimmer at peak
  if (stage >= 3) {
    const peakGlow = g.createRadialGradient(
      cx - 12,
      cy - 14,
      6,
      cx,
      cy,
      fillRadius * 0.85
    );
    peakGlow.addColorStop(0, stage === 4 ? 'rgba(255, 238, 175, 0.34)' : 'rgba(255, 226, 150, 0.2)');
    peakGlow.addColorStop(0.55, 'rgba(255, 210, 120, 0.05)');
    peakGlow.addColorStop(1, 'rgba(54, 24, 6, 0.28)');
    g.fillStyle = peakGlow;
    g.beginPath();
    g.arc(cx, cy, fillRadius, 0, Math.PI * 2);
    g.fill();
  }

  // Tiny appetizing sparkle stars on overflowing Stage 4
  if (stage === 4) {
    g.fillStyle = 'rgba(255, 250, 210, 0.9)';
    for (const [sx, sy, sr] of [
      [cx - 32, cy - 26, 7],
      [cx + 36, cy - 18, 6],
      [cx + 4, cy + 28, 5.5],
    ]) {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const rad = i % 2 === 0 ? sr : sr * 0.28;
        const px = sx + Math.cos(a) * rad;
        const py = sy + Math.sin(a) * rad;
        if (i === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Generates a tileable crunchy kibble reservoir texture for the translucent upper hopper.
 */
function makeHopperKibbleTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  g.fillStyle = '#73421c';
  g.fillRect(0, 0, W, H);

  const rng = mulberry32(9901);
  for (let i = 0; i < 180; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const rx = 5 + rng() * 4.5;
    const ry = 3.5 + rng() * 3;
    const ang = rng() * Math.PI;
    const col = KIBBLE_SHADES[Math.floor(rng() * KIBBLE_SHADES.length)];
    for (const ox of [-W, 0, W]) {
      g.save();
      g.translate(x + ox, y);
      g.rotate(ang);
      g.fillStyle = 'rgba(40, 18, 5, 0.35)';
      g.beginPath();
      g.ellipse(1, 1.8, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = col;
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = 'rgba(255, 232, 180, 0.36)';
      g.beginPath();
      g.ellipse(-rx * 0.25, -ry * 0.25, rx * 0.4, ry * 0.25, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Builds a convex circular mound geometry (radius 1, y from 0 at rim to +1 at apex)
 * with flat top-down planar UVs so our illustrated bowl-food images map crisply.
 */
function buildFoodDomeGeometry(): THREE.BufferGeometry {
  const rings = 10;
  const segs = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Center apex vertex
  positions.push(0, 1, 0);
  uvs.push(0.5, 0.5);

  for (let r = 1; r <= rings; r++) {
    const t = r / rings; // 0 -> 1
    // Smooth cosine mound profile (plump dome in middle, tucks neatly at bowl edge)
    const y = Math.cos(t * Math.PI * 0.5);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const x = Math.cos(a) * t;
      const z = Math.sin(a) * t;
      positions.push(x, y, z);
      uvs.push(0.5 + x * 0.49, 0.5 - z * 0.49);
    }
  }

  // Center fan
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }
  // Concentric quad strips
  for (let r = 1; r < rings; r++) {
    const ringStart = 1 + (r - 1) * segs;
    const nextRingStart = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const a = ringStart + s;
      const b = ringStart + next;
      const c = nextRingStart + s;
      const d = nextRingStart + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Chunky rounded-pillow 3D kibble pellet geometry */
function buildKibblePelletGeometry(): THREE.BufferGeometry {
  const geo = new THREE.DodecahedronGeometry(1, 0);
  geo.scale(1.18, 0.72, 0.96);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 3D Automatic Smart Cat Feeder with:
 * - Tilted smart digital LED countdown timer screen right on the top lid
 * - Translucent upper kibble hopper with rotating auger
 * - Animated metallic dispenser chute flap + 36 tumbling 3D falling/bouncing kibble pellets
 * - Generous glossy ceramic & steel food bowl whose accumulated amount is depicted via
 *   5 crisp illustrated food-level images + smoothly rising 3D kibble mound & chunky nuggets
 */
export class AutomaticFeeder3D {
  public readonly root = new THREE.Group();

  private readonly disposables: { dispose: () => void }[] = [];
  private readonly bodyGroup = new THREE.Group();
  private readonly augerGroup = new THREE.Group();
  private readonly hopperKibbleMesh: THREE.Mesh;
  private readonly chuteFlapPivot = new THREE.Group();
  private readonly bowlGroup = new THREE.Group();
  private readonly bowlFoodMesh: THREE.Mesh;
  private readonly bowlFoodMat: THREE.MeshStandardMaterial;
  private readonly foodStageTextures: THREE.CanvasTexture[];
  private currentFoodStage = -1;

  private readonly statusLedMat: THREE.MeshBasicMaterial;
  private readonly glowRing: THREE.Mesh;
  private readonly glowRingMat: THREE.MeshBasicMaterial;

  // Dynamic top digital countdown display canvas
  private readonly timerCanvas: HTMLCanvasElement;
  private readonly timerCtx: CanvasRenderingContext2D;
  private readonly timerTex: THREE.CanvasTexture;
  private lastTimerKey = '';

  // Progressive 3D chunky kibble nuggets crowning the bowl pile
  private readonly moundNuggetSpecs: MoundNuggetSpec[] = [];
  private readonly moundNuggetMesh: THREE.InstancedMesh;

  // Cascading 3D kibble stream pellets during food release animation
  private readonly kibblePool: FallingKibble[] = [];
  private readonly kibbleStreamMesh: THREE.InstancedMesh;
  private lastDispenseCount = 0;
  private bowlRattle = 0;

  private readonly dummy = new THREE.Object3D();

  constructor(shadowTex: THREE.Texture) {
    const creamMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f6f1e7',
        roughness: 0.28,
        metalness: 0.04,
        clearcoat: 0.55,
        clearcoatRoughness: 0.22,
      })
    );
    const tealAccentMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#2fa4a9',
        roughness: 0.26,
        metalness: 0.08,
        clearcoat: 0.65,
      })
    );
    const walnutTrimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#6b472d',
        roughness: 0.52,
        metalness: 0.06,
      })
    );
    const darkBezelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#202632',
        roughness: 0.34,
        metalness: 0.25,
      })
    );
    const steelMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#cfd8e3',
        roughness: 0.22,
        metalness: 0.78,
      })
    );
    const siliconeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#4c5866',
        roughness: 0.85,
        metalness: 0.02,
      })
    );
    const ceramicBowlMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#fffbf2',
        roughness: 0.16,
        metalness: 0.02,
        clearcoat: 0.92,
        clearcoatRoughness: 0.1,
      })
    );

    // 1. Soft grounding shadow & non-slip silicone feeding mat
    const shadow = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(78, 108)),
      this.track(
        new THREE.MeshBasicMaterial({
          map: shadowTex,
          transparent: true,
          opacity: 0.55,
          depthWrite: false,
        })
      )
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(0, 0.12, 18);
    this.root.add(shadow);

    const matMesh = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(56, 1.6, 86, 2, 0.7)),
      siliconeMat
    );
    matMesh.position.set(0, 0.8, 17);
    matMesh.receiveShadow = true;
    this.root.add(matMesh);

    // Inviting floor glow ring encircling the bowl
    this.glowRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#4cc9f0',
        transparent: true,
        opacity: 0.26,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.glowRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(24.5, 27.8, 40)),
      this.glowRingMat
    );
    this.glowRing.rotation.x = -Math.PI / 2;
    this.glowRing.position.set(0, 0.24, 36);
    this.root.add(this.glowRing);

    // 2. Feeder Tower Body Group (pivots at floor so vibration/squash animates naturally)
    this.root.add(this.bodyGroup);

    // Walnut lower plinth
    const plinth = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(38, 5, 34, 2, 1.4)),
      walnutTrimMat
    );
    plinth.position.set(0, 3.6, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.bodyGroup.add(plinth);

    // Main matte-cream smart feeder base housing (Y = 5..33)
    const lowerBody = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(36, 28, 32, 3, 4.5)),
      creamMat
    );
    lowerBody.position.set(0, 19, 0);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    this.bodyGroup.add(lowerBody);

    // Teal accent collar ring between base and clear kibble hopper
    const collar = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(16.8, 17.4, 3.6, 28)),
      tealAccentMat
    );
    collar.position.set(0, 34.2, 0);
    collar.castShadow = true;
    this.bodyGroup.add(collar);

    // Sleek front control panel + status LED bar (above chute)
    const frontPanel = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(18, 7.2, 2.2, 2, 0.9)),
      darkBezelMat
    );
    frontPanel.position.set(0, 28.2, 15.6);
    this.bodyGroup.add(frontPanel);

    this.statusLedMat = this.track(
      new THREE.MeshBasicMaterial({ color: '#4cc9f0' })
    );
    const statusLed = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(11.5, 1.9, 0.8, 1, 0.35)),
      this.statusLedMat
    );
    statusLed.position.set(0, 28.2, 16.6);
    this.bodyGroup.add(statusLed);

    // Recessed dispenser chute throat + stainless slide ramp
    const chuteHousing = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(15.5, 11.2, 5.4, 2, 1.2)),
      darkBezelMat
    );
    chuteHousing.position.set(0, 17.6, 15.2);
    this.bodyGroup.add(chuteHousing);

    const chuteRamp = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(11.6, 1.4, 11.5)),
      steelMat
    );
    chuteRamp.position.set(0, 12.6, 19.8);
    chuteRamp.rotation.x = 0.42;
    chuteRamp.castShadow = true;
    this.bodyGroup.add(chuteRamp);

    // Side rails on chute slide ramp
    for (const sx of [-5.6, 5.6]) {
      const rail = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(1.1, 2.8, 11.2)),
        steelMat
      );
      rail.position.set(sx, 13.7, 19.6);
      rail.rotation.x = 0.42;
      this.bodyGroup.add(rail);
    }

    // Articulated hinged metallic chute door (swings open during release!)
    this.chuteFlapPivot.position.set(0, 22.4, 17.6);
    const flapMesh = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(12.2, 8.6, 1.4, 1, 0.35)),
      steelMat
    );
    flapMesh.position.set(0, -4.2, 0.35);
    flapMesh.castShadow = true;
    const flapHandle = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(5.6, 1.1, 0.9)),
      tealAccentMat
    );
    flapHandle.position.set(0, -7.0, 1.1);
    this.chuteFlapPivot.add(flapMesh, flapHandle);
    this.bodyGroup.add(this.chuteFlapPivot);

    // Translucent smoked-acrylic kibble hopper (Y = 36..55)
    const hopperTex = this.track(makeHopperKibbleTexture());
    const hopperKibbleMat = this.track(
      new THREE.MeshStandardMaterial({
        map: hopperTex,
        roughness: 0.78,
        metalness: 0.04,
      })
    );
    this.hopperKibbleMesh = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(14.0, 14.3, 15.2, 24)),
      hopperKibbleMat
    );
    this.hopperKibbleMesh.position.set(0, 43.8, 0);
    this.bodyGroup.add(this.hopperKibbleMesh);

    // Internal spinning dispenser auger visible inside the clear hopper
    this.augerGroup.position.set(0, 39.5, 0);
    const augerHub = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(3.2, 3.2, 7.5, 12)),
      tealAccentMat
    );
    this.augerGroup.add(augerHub);
    for (let k = 0; k < 4; k++) {
      const blade = new THREE.Mesh(
        this.track(new THREE.BoxGeometry(13.6, 4.4, 1.6)),
        tealAccentMat
      );
      blade.rotation.y = (k / 4) * Math.PI;
      this.augerGroup.add(blade);
    }
    this.bodyGroup.add(this.augerGroup);

    // Clear outer acrylic hopper cylinder
    const acrylicMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f5fbff',
        roughness: 0.08,
        metalness: 0.04,
        transparent: true,
        opacity: 0.34,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        depthWrite: false,
      })
    );
    const hopperGlass = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(16.0, 16.4, 19.6, 28, 1, true)),
      acrylicMat
    );
    hopperGlass.position.set(0, 45.6, 0);
    this.bodyGroup.add(hopperGlass);

    // Top lid cap + cute stylized cat-ear silhouette accents
    const lidCap = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(17.0, 16.6, 4.4, 28)),
      creamMat
    );
    lidCap.position.set(0, 57.2, 0);
    lidCap.castShadow = true;
    lidCap.receiveShadow = true;
    this.bodyGroup.add(lidCap);

    const earGeo = this.track(new THREE.ConeGeometry(4.2, 7.2, 4));
    for (const sx of [-11.8, 11.8]) {
      const ear = new THREE.Mesh(earGeo, tealAccentMat);
      ear.position.set(sx, 61.5, -6.5);
      ear.rotation.set(-0.18, Math.PI / 4, sx < 0 ? 0.24 : -0.24);
      ear.castShadow = true;
      this.bodyGroup.add(ear);
    }

    // 3. Tilted Smart Digital Top Timer Display (angled toward the South camera!)
    const timerHousing = new THREE.Group();
    timerHousing.position.set(0, 61.4, 2.2);
    timerHousing.rotation.x = -0.82; // Tilted squarely toward the 46.5° tabletop camera!

    const timerBezel = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(26.5, 18.0, 3.2, 2, 1.4)),
      darkBezelMat
    );
    timerBezel.castShadow = true;
    timerHousing.add(timerBezel);

    this.timerCanvas = document.createElement('canvas');
    this.timerCanvas.width = 256;
    this.timerCanvas.height = 176;
    const tCtx = this.timerCanvas.getContext('2d');
    if (!tCtx) throw new Error('2D context unavailable');
    this.timerCtx = tCtx;
    this.timerTex = this.track(new THREE.CanvasTexture(this.timerCanvas));
    this.timerTex.colorSpace = THREE.SRGBColorSpace;

    const timerScreenMat = this.track(
      new THREE.MeshBasicMaterial({
        map: this.timerTex,
      })
    );
    const timerScreen = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(24.0, 15.6)),
      timerScreenMat
    );
    timerScreen.position.z = 1.66;
    timerHousing.add(timerScreen);
    this.bodyGroup.add(timerHousing);

    // 4. Generous Glossy Ceramic + Stainless Food Bowl (at local z = +36)
    this.bowlGroup.position.set(0, 1.5, 36);
    this.root.add(this.bowlGroup);

    // Outer ceramic shell (HOLLOW open-ended tapered bowl so the interior & food are always visible!)
    const bowlOuter = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(20.6, 22.4, 10.6, 32, 1, true)),
      ceramicBowlMat
    );
    bowlOuter.position.y = 5.3;
    bowlOuter.castShadow = true;
    bowlOuter.receiveShadow = true;
    this.bowlGroup.add(bowlOuter);

    // Solid bottom ceramic base disc so the hollow bowl is sealed underneath
    const bowlBottom = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(22.2, 32)),
      ceramicBowlMat
    );
    bowlBottom.rotation.x = -Math.PI / 2;
    bowlBottom.position.y = 0.2;
    this.bowlGroup.add(bowlBottom);

    // Decorative teal band hugging the bowl exterior
    const bowlBand = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(21.5, 22.0, 2.8, 32, 1, true)),
      tealAccentMat
    );
    bowlBand.position.y = 4.2;
    this.bowlGroup.add(bowlBand);

    // Rounded polished stainless-steel top rim lip
    const bowlRim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(19.6, 1.55, 12, 36)),
      steelMat
    );
    bowlRim.rotation.x = Math.PI / 2;
    bowlRim.position.y = 10.4;
    this.bowlGroup.add(bowlRim);

    // Inner metallic bowl wall (creates true concave hollow stainless bowl interior!)
    const innerWall = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(18.9, 16.4, 8.6, 32, 1, true)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#b4c0ce',
          roughness: 0.28,
          metalness: 0.68,
          side: THREE.BackSide,
        })
      )
    );
    innerWall.position.y = 6.2;
    this.bowlGroup.add(innerWall);

    // 5. Multi-stage Illustrated Food Image Mound inside the Bowl!
    this.foodStageTextures = [
      this.track(makeBowlFoodStageTexture(0)),
      this.track(makeBowlFoodStageTexture(1)),
      this.track(makeBowlFoodStageTexture(2)),
      this.track(makeBowlFoodStageTexture(3)),
      this.track(makeBowlFoodStageTexture(4)),
    ];

    // Permanent stainless-steel bowl bottom floor so the interior is always seamless around low mounds
    const innerFloor = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(16.6, 32)),
      this.track(
        new THREE.MeshStandardMaterial({
          map: this.foodStageTextures[0],
          roughness: 0.24,
          metalness: 0.72,
        })
      )
    );
    innerFloor.rotation.x = -Math.PI / 2;
    innerFloor.position.y = 2.2;
    innerFloor.receiveShadow = true;
    this.bowlGroup.add(innerFloor);

    this.bowlFoodMat = this.track(
      new THREE.MeshStandardMaterial({
        map: this.foodStageTextures[0],
        roughness: 0.42,
        metalness: 0.25,
      })
    );
    this.bowlFoodMesh = new THREE.Mesh(
      this.track(buildFoodDomeGeometry()),
      this.bowlFoodMat
    );
    this.bowlFoodMesh.position.y = 2.6;
    this.bowlFoodMesh.scale.set(16.4, 0.12, 16.4);
    this.bowlFoodMesh.visible = false;
    this.bowlFoodMesh.receiveShadow = true;
    this.bowlGroup.add(this.bowlFoodMesh);

    // 6. 22 Progressive 3D Chunky Kibble Nuggets crowning the rising food mound
    const pelletGeo = this.track(buildKibblePelletGeometry());
    const nuggetMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.62,
        metalness: 0.04,
      })
    );
    const nuggetRng = mulberry32(2026);
    const nuggetCount = 22;
    for (let i = 0; i < nuggetCount; i++) {
      // Arrange in rising concentric spiral: outer lower nuggets appear first, summit peak nuggets last
      const frac = i / (nuggetCount - 1); // 0..1
      const radial = (1 - frac * 0.82) * 12.8 * (0.72 + nuggetRng() * 0.28);
      const ang = i * 2.39996 + nuggetRng() * 0.35; // golden angle
      this.moundNuggetSpecs.push({
        x: Math.cos(ang) * radial,
        z: Math.sin(ang) * radial,
        baseY: Math.cos(Math.min(1, radial / 17.5) * Math.PI * 0.5),
        threshold: 0.08 + frac * 0.87,
        rx: nuggetRng() * Math.PI,
        ry: nuggetRng() * Math.PI,
        rz: nuggetRng() * Math.PI,
        scale: 1.5 + nuggetRng() * 0.65,
        colorHex: KIBBLE_SHADES[i % KIBBLE_SHADES.length],
      });
    }
    this.moundNuggetMesh = new THREE.InstancedMesh(pelletGeo, nuggetMat, nuggetCount);
    this.moundNuggetMesh.castShadow = true;
    this.moundNuggetMesh.receiveShadow = true;
    this.moundNuggetMesh.frustumCulled = false;
    const tmpCol = new THREE.Color();
    for (let i = 0; i < nuggetCount; i++) {
      tmpCol.set(this.moundNuggetSpecs[i].colorHex);
      this.moundNuggetMesh.setColorAt(i, tmpCol);
    }
    if (this.moundNuggetMesh.instanceColor) {
      this.moundNuggetMesh.instanceColor.needsUpdate = true;
    }
    this.moundNuggetMesh.count = 0;
    this.bowlGroup.add(this.moundNuggetMesh);

    // 7. Pooled 22 Cascading 3D Kibble Pellets for the Release Animation
    const streamCount = 22;
    const streamMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.52,
        metalness: 0.05,
      })
    );
    this.kibbleStreamMesh = new THREE.InstancedMesh(pelletGeo, streamMat, streamCount);
    this.kibbleStreamMesh.castShadow = true;
    this.kibbleStreamMesh.frustumCulled = false;
    this.kibbleStreamMesh.count = 0;
    this.root.add(this.kibbleStreamMesh);

    for (let i = 0; i < streamCount; i++) {
      this.kibblePool.push({
        active: false,
        delay: 0,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        scale: 2.2,
        bounces: 0,
        settleTimer: 0,
        color: new THREE.Color(KIBBLE_SHADES[i % KIBBLE_SHADES.length]),
      });
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  public syncFromEngine(feeder: AutomaticFeederEntity): void {
    this.lastDispenseCount = feeder.dispenseCount;
    this.clearTransient();
  }

  public clearTransient(): void {
    for (const k of this.kibblePool) {
      k.active = false;
    }
    this.kibbleStreamMesh.count = 0;
    this.bowlRattle = 0;
  }

  private triggerKibbleCascade(): void {
    const count = this.kibblePool.length;
    for (let i = 0; i < count; i++) {
      const k = this.kibblePool[i];
      k.active = true;
      // Stagger release smoothly across the 2.00s .. 3.40s pour window (after the 2.0s motor spin-up)
      k.delay = 2.0 + (i / count) * 1.38 + (Math.random() - 0.5) * 0.04;
      k.x = (Math.random() - 0.5) * 7.2;
      k.y = 17.5 + (Math.random() - 0.5) * 2.0;
      k.z = 17.5 + (Math.random() - 0.5) * 1.5;
      // Parabolic spray from chute mouth straight into the bowl at z = 36
      k.vx = (Math.random() - 0.5) * 34;
      k.vy = 14 + Math.random() * 24;
      k.vz = 58 + Math.random() * 32;
      k.rx = Math.random() * Math.PI * 2;
      k.ry = Math.random() * Math.PI * 2;
      k.rz = Math.random() * Math.PI * 2;
      k.vrx = (Math.random() - 0.5) * 16;
      k.vry = (Math.random() - 0.5) * 16;
      k.vrz = (Math.random() - 0.5) * 16;
      k.scale = 1.55 + Math.random() * 0.65;
      k.bounces = 0;
      k.settleTimer = 0;
      k.color.set(KIBBLE_SHADES[Math.floor(Math.random() * KIBBLE_SHADES.length)]);
    }
  }

  private redrawTopTimerScreen(feeder: AutomaticFeederEntity, time: number): void {
    const dispensing = feeder.dispenseTimer > 0;
    const isFull = feeder.isFull && !dispensing;
    const urgent = !dispensing && !isFull && feeder.timer <= 3.0;

    // Quantize key so we redraw crisply without wasting canvas work every idle frame
    const fracStep = Math.round(
      clamp01(feeder.timer / Math.max(0.1, feeder.interval)) * 40
    );
    const secLabel = Math.max(0, Math.ceil(feeder.timer));
    const pulseStep = dispensing || urgent ? Math.floor(time * 12) % 12 : 0;
    const key = `${dispensing ? 'D' : isFull ? 'F' : 'T'}:${secLabel}:${fracStep}:${pulseStep}`;
    if (key === this.lastTimerKey) return;
    this.lastTimerKey = key;

    const g = this.timerCtx;
    const W = this.timerCanvas.width;
    const H = this.timerCanvas.height;

    // Deep glossy smart-screen backdrop
    g.fillStyle = '#0e1420';
    g.fillRect(0, 0, W, H);

    // Subtle rim glow
    const accent = dispensing
      ? '#ffd166'
      : isFull
        ? '#6ee7b7'
        : urgent
          ? '#ff9f1c'
          : '#4cc9f0';

    g.strokeStyle = accent;
    g.globalAlpha = 0.25;
    g.lineWidth = 6;
    g.strokeRect(5, 5, W - 10, H - 10);
    g.globalAlpha = 1;

    // Circular countdown progress dial centered on screen
    const cx = W * 0.5;
    const cy = H * 0.52;
    const rad = 66;

    // Track ring
    g.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    g.lineWidth = 11;
    g.beginPath();
    g.arc(cx, cy, rad, 0, Math.PI * 2);
    g.stroke();

    // Active arc
    const progress = dispensing
      ? 1
      : isFull
        ? 1
        : clamp01(feeder.timer / Math.max(0.1, feeder.interval));
    g.strokeStyle = accent;
    g.lineWidth = 11;
    g.lineCap = 'round';
    g.beginPath();
    g.arc(
      cx,
      cy,
      rad,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * progress
    );
    g.stroke();

    // Bold digital label
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (dispensing) {
      const flash = 0.72 + 0.28 * Math.sin(time * 22);
      g.globalAlpha = flash;
      g.fillStyle = '#ffe66d';
      g.font = '900 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      g.fillText('POUR!', cx, cy - 2);
      g.globalAlpha = 1;
    } else if (isFull) {
      g.fillStyle = '#80ed99';
      g.font = '900 34px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      g.fillText('FULL', cx, cy - 2);
    } else {
      g.fillStyle = urgent ? '#ffd166' : '#f8fafc';
      g.font = '900 54px ui-monospace, SFMono-Regular, Menlo, monospace';
      g.fillText(`${secLabel}`, cx, cy - 2);
      g.fillStyle = accent;
      g.font = '800 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      g.fillText('SEC', cx, cy + 34);
    }

    this.timerTex.needsUpdate = true;
  }

  public update(
    feeder: AutomaticFeederEntity,
    surfY: number,
    simDt: number,
    time: number
  ): void {
    this.root.position.set(feeder.pos.x, surfY, feeder.pos.y);
    this.root.rotation.set(0, Math.PI / 2 - feeder.facingAngle, 0);

    // Detect newly started dispense cycle (or clean round reset)
    if (feeder.dispenseCount !== this.lastDispenseCount) {
      const reset = feeder.dispenseCount < this.lastDispenseCount;
      this.lastDispenseCount = feeder.dispenseCount;
      if (reset) {
        this.clearTransient();
      } else if (feeder.dispenseTimer > 0) {
        this.triggerKibbleCascade();
      }
    }

    const dispensing = feeder.dispenseTimer > 0;
    const elapsed = dispensing ? feeder.dispenseDuration - feeder.dispenseTimer : 0;
    const foodFrac = clamp01(feeder.amount / Math.max(1, feeder.maxAmount));

    // 1. Dispenser mechanical animation: 2.0s turntable motor warm-up, chute open, kibble cascade, flap close
    let flapOpen = 0;
    if (dispensing) {
      // Closed during 0..1.82s motor spin-up, spring open [1.82..2.02s], stay open [2.02..3.50s], snap shut [3.50..3.80s]
      if (elapsed < 1.82) {
        flapOpen = 0;
      } else if (elapsed < 2.02) {
        const u = clamp01((elapsed - 1.82) / 0.2);
        flapOpen = 1 - Math.pow(1 - u, 3);
      } else if (elapsed < 3.5) {
        flapOpen = 1 + Math.sin(elapsed * 32) * 0.04;
      } else {
        const u = clamp01((elapsed - 3.5) / 0.3);
        flapOpen = Math.pow(1 - u, 2);
      }

      // Motor hum vibration throughout spin-up & pouring, plus joyful chute-open bounce at ~2.0s
      const motorActive = elapsed <= 3.55;
      const motorRamp = clamp01(elapsed / 0.35);
      const hum = motorActive ? Math.sin(elapsed * 46) * motorRamp : 0;
      const bounce =
        elapsed >= 1.82 && elapsed < 2.06
          ? Math.sin(((elapsed - 1.82) / 0.24) * Math.PI) * 0.055
          : 0;
      this.bodyGroup.scale.set(
        1 + bounce * 0.7 + hum * 0.01,
        1 - bounce + hum * 0.012,
        1 + bounce * 0.7 - hum * 0.01
      );
      this.bodyGroup.rotation.z = hum * 0.022;

      // Spin internal hopper turntable/auger & agitate hopper kibble during motor run
      const augerSpeed = motorActive ? 9.5 + motorRamp * 4.0 : 0;
      this.augerGroup.rotation.y += simDt * augerSpeed;
      this.hopperKibbleMesh.rotation.y += simDt * (1.2 + motorRamp * 0.9);
      this.hopperKibbleMesh.position.y = 43.8 + Math.sin(elapsed * 36) * 0.4 * motorRamp;
    } else {
      // Subtle pre-release anticipation tremor in the final 0.6s
      const preTremor =
        !feeder.isFull && feeder.timer <= 0.6 && feeder.timer > 0
          ? Math.sin(time * 52) * (1 - feeder.timer / 0.6) * 0.015
          : 0;
      this.bodyGroup.scale.set(1, 1, 1);
      this.bodyGroup.rotation.z = preTremor;
      this.hopperKibbleMesh.position.y = 43.8;
    }
    this.chuteFlapPivot.rotation.x = -flapOpen * 0.92;

    // 2. Status LED bar & floor glow ring feedback
    const urgent = !dispensing && !feeder.isFull && feeder.timer <= 3.0;
    if (feeder.emptyClinkTimer > 0 && !dispensing) {
      const flash = clamp01(feeder.emptyClinkTimer / 0.45);
      this.statusLedMat.color.set('#ff6b6b');
      this.glowRingMat.color.set('#ff6b6b');
      this.glowRingMat.opacity = 0.25 + 0.45 * flash;
      this.glowRing.scale.setScalar(1 + 0.06 * Math.sin(feeder.emptyClinkTimer * 36));
    } else if (dispensing) {
      const pulse = 0.6 + 0.4 * Math.sin(time * 18);
      this.statusLedMat.color.set('#ffe066');
      this.glowRingMat.color.set('#ffd166');
      this.glowRingMat.opacity = 0.44 + 0.24 * pulse;
      this.glowRing.scale.setScalar(1 + 0.08 * pulse);
    } else if (feeder.activeEaters > 0) {
      this.statusLedMat.color.set('#80ed99');
      this.glowRingMat.color.set('#ffe66d');
      this.glowRingMat.opacity = 0.45 + 0.14 * Math.sin(time * 12);
      this.glowRing.scale.setScalar(1.03);
    } else if (feeder.isFull) {
      this.statusLedMat.color.set('#6ee7b7');
      this.glowRingMat.color.set('#80ed99');
      this.glowRingMat.opacity = 0.34 + 0.1 * Math.sin(feeder.pulsePhase);
      this.glowRing.scale.setScalar(1);
    } else if (urgent) {
      const flash = 0.5 + 0.5 * Math.sin(time * 14);
      this.statusLedMat.color.set('#ff9f1c');
      this.glowRingMat.color.set('#ffbe0b');
      this.glowRingMat.opacity = 0.28 + 0.24 * flash;
      this.glowRing.scale.setScalar(1 + 0.04 * flash);
    } else {
      this.statusLedMat.color.set(foodFrac > 0.01 ? '#80ed99' : '#4cc9f0');
      this.glowRingMat.color.set(foodFrac > 0.01 ? '#80ed99' : '#4cc9f0');
      this.glowRingMat.opacity =
        (foodFrac > 0.01 ? 0.28 : 0.16) + 0.07 * Math.sin(feeder.pulsePhase);
      this.glowRing.scale.setScalar(1);
    }

    // 3. Update top LED countdown screen texture
    this.redrawTopTimerScreen(feeder, time);

    // 4. Update Bowl Food Image Stage & Rising 3D Volumetric Kibble Mound!
    const nextStage: 0 | 1 | 2 | 3 | 4 =
      feeder.amount <= 0.01
        ? 0
        : foodFrac <= 0.25
          ? 1
          : foodFrac <= 0.55
            ? 2
            : foodFrac <= 0.85
              ? 3
              : 4;

    if (nextStage !== this.currentFoodStage) {
      this.currentFoodStage = nextStage;
      this.bowlFoodMat.map = this.foodStageTextures[nextStage];
      // Empty steel bowl is glossy & metallic; kibble is matte warm & crunchy!
      this.bowlFoodMat.roughness = nextStage === 0 ? 0.24 : 0.76;
      this.bowlFoodMat.metalness = nextStage === 0 ? 0.72 : 0.04;
      this.bowlFoodMat.needsUpdate = true;
    }

    // Gradual, realistic bowl fill height (stays neatly inside the 10.5 rim until ~65%+, only heaps above at high/full)
    this.bowlFoodMesh.visible = nextStage > 0;
    const domeBaseY = nextStage === 0 ? 2.5 : 2.6 + foodFrac * 5.2;
    const domeHeight = nextStage === 0 ? 0.12 : 1.0 + Math.pow(foodFrac, 1.05) * 6.0;
    const domeRadius = nextStage === 0 ? 16.4 : 15.2 + foodFrac * 3.0;
    this.bowlFoodMesh.position.y = domeBaseY;
    this.bowlFoodMesh.scale.set(domeRadius, domeHeight, domeRadius);

    // Update progressive 3D chunky kibble nuggets crowning the pile
    let activeNuggets = 0;
    if (foodFrac > 0.05) {
      for (let i = 0; i < this.moundNuggetSpecs.length; i++) {
        const sp = this.moundNuggetSpecs[i];
        if (foodFrac < sp.threshold) continue;
        const pop = clamp01((foodFrac - sp.threshold) / 0.1);
        const yOnDome = domeBaseY + sp.baseY * domeHeight + 0.35;
        const scale = sp.scale * (0.45 + 0.55 * pop);
        this.dummy.position.set(sp.x * (domeRadius / 17.5), yOnDome, sp.z * (domeRadius / 17.5));
        this.dummy.rotation.set(sp.rx, sp.ry, sp.rz);
        this.dummy.scale.setScalar(scale);
        this.dummy.updateMatrix();
        this.moundNuggetMesh.setMatrixAt(activeNuggets, this.dummy.matrix);
        activeNuggets++;
      }
    }
    this.moundNuggetMesh.count = activeNuggets;
    if (activeNuggets > 0) {
      this.moundNuggetMesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Simulate cascading 3D kibble stream pellets hitting & bouncing in the bowl
    const pileSurfaceY = 1.5 + domeBaseY + domeHeight * 0.65;
    let activeStream = 0;
    for (let i = 0; i < this.kibblePool.length; i++) {
      const k = this.kibblePool[i];
      if (!k.active) continue;

      if (k.delay > 0) {
        k.delay -= simDt;
        continue;
      }

      if (k.settleTimer > 0) {
        k.settleTimer -= simDt;
        if (k.settleTimer <= 0) {
          k.active = false;
          continue;
        }
      } else {
        k.vy -= 460 * simDt;
        k.x += k.vx * simDt;
        k.y += k.vy * simDt;
        k.z += k.vz * simDt;
        k.rx += k.vrx * simDt;
        k.ry += k.vry * simDt;
        k.rz += k.vrz * simDt;

        // Keep pellets funneling smoothly into the bowl rim
        const bdx = k.x;
        const bdz = k.z - 36;
        const bDist = Math.hypot(bdx, bdz);
        if (bDist > 16.5 && k.y < 14) {
          const pull = 16.2 / bDist;
          k.x = bdx * pull;
          k.z = 36 + bdz * pull;
          k.vx *= -0.35;
          k.vz *= -0.35;
        }

        if (k.y <= pileSurfaceY) {
          k.y = pileSurfaceY;
          if (k.bounces < 2 && Math.abs(k.vy) > 42) {
            k.vy = Math.abs(k.vy) * (0.34 + Math.random() * 0.14);
            k.vx = (Math.random() - 0.5) * 44;
            k.vz = (Math.random() - 0.5) * 44;
            k.bounces += 1;
            this.bowlRattle = Math.min(1, this.bowlRattle + 0.22);
          } else {
            k.vx = 0;
            k.vy = 0;
            k.vz = 0;
            k.settleTimer = 0.24;
          }
        }
      }

      const fade = k.settleTimer > 0 ? clamp01(k.settleTimer / 0.24) : 1;
      this.dummy.position.set(k.x, k.y, k.z);
      this.dummy.rotation.set(k.rx, k.ry, k.rz);
      this.dummy.scale.setScalar(Math.max(0.2, k.scale * fade));
      this.dummy.updateMatrix();
      this.kibbleStreamMesh.setMatrixAt(activeStream, this.dummy.matrix);
      this.kibbleStreamMesh.setColorAt(activeStream, k.color);
      activeStream++;
    }
    this.kibbleStreamMesh.count = activeStream;
    if (activeStream > 0) {
      this.kibbleStreamMesh.instanceMatrix.needsUpdate = true;
      if (this.kibbleStreamMesh.instanceColor) {
        this.kibbleStreamMesh.instanceColor.needsUpdate = true;
      }
    }

    // Subtle tactile bowl rattle when kibble pellets ping into it, cats munch, or empty bowl clinks!
    this.bowlRattle = Math.max(0, this.bowlRattle - simDt * 3.6);
    const munchJitter = feeder.activeEaters > 0 ? Math.sin(time * 26) * 0.45 : 0;
    const emptyShake =
      feeder.emptyClinkTimer > 0
        ? Math.sin(feeder.emptyClinkTimer * 52) * (feeder.emptyClinkTimer / 0.45) * 1.4
        : 0;
    const rattleX = Math.sin(time * 62) * this.bowlRattle * 0.65 + munchJitter + emptyShake;
    const rattleY = Math.abs(Math.sin(time * 48)) * this.bowlRattle * 0.45;
    this.bowlGroup.position.set(rattleX, 1.5 + rattleY, 36);
  }

  public dispose(): void {
    this.clearTransient();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
