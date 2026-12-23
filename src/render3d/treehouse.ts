import { TreehouseAssets } from './treehouseAssets';
import { TreehouseEffects3D } from './treehouseEffects';
import { createSoftShadowTexture } from './textures';
import { leafTexture, woodlandBorder } from './treehouseGrove';
import type { SceneState } from './prefs';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TREEHOUSE_WALL_FRACTION, WALL_THICKNESS } from '../arena';
import type { GameEngine } from '../engine';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { LADDER_RUNG_REACH, TREEHOUSE, ladderRungLayout, type VineLadderConfig } from '../treehouse';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';

// -----------------------------------------------------------------------------
// Procedural High-Craft PBR Textures for Treehouse Park
// -----------------------------------------------------------------------------

function makeStumpRingsTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(3141);
  const cx = S / 2;
  const cy = S / 2;

  const bg = g.createRadialGradient(cx, cy, 12, cx, cy, S * 0.5);
  bg.addColorStop(0, '#f3dcb0');
  bg.addColorStop(0.55, '#e2be84');
  bg.addColorStop(0.86, '#c79658');
  bg.addColorStop(0.95, '#68442a');
  bg.addColorStop(1, '#4d2f1a');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // Organic concentric growth rings
  for (let r = 14; r < S * 0.44; r += 11 + rand() * 6) {
    g.strokeStyle = rand() < 0.5 ? 'rgba(122,74,34,0.34)' : 'rgba(92,52,22,0.22)';
    g.lineWidth = 1.4 + rand() * 2.2;
    g.beginPath();
    for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.2) {
      const wobble = Math.sin(a * 3 + r * 0.12) * 3.5 + Math.cos(a * 5 - r * 0.08) * 2.2;
      const px = cx + Math.cos(a) * (r + wobble);
      const py = cy + Math.sin(a) * (r + wobble);
      if (a === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
    g.stroke();
  }

  // Fine radial drying checks
  g.strokeStyle = 'rgba(72,38,16,0.34)';
  g.lineWidth = 2.2;
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const len = 60 + rand() * 145;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14);
    g.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeMossyStoneTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const rand = mulberry32(7741);

  g.fillStyle = '#8b938d';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 220; i++) {
    g.fillStyle = i % 3 === 0 ? '#a4aba3' : i % 3 === 1 ? '#6e7570' : '#7b8a6b';
    g.globalAlpha = 0.25 + rand() * 0.3;
    g.beginPath();
    g.arc(rand() * S, rand() * S, 3 + rand() * 11, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function treehouseFloorTexture(arena: ArenaMap, assets: TreehouseAssets): THREE.CanvasTexture {
  const { width: w, height: h } = arena;
  const W = 2048;
  const H = Math.round((W * h) / w);
  const sx = W / w;
  const sy = H / h;

  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const rand = mulberry32(2026);

  // 1. Lush sunlit meadow base gradient (slightly deeper cool-forest green near north trees, warmer golden-green in clearing)
  const lawnGrad = g.createLinearGradient(0, 0, 0, H);
  lawnGrad.addColorStop(0, '#3a773e');
  lawnGrad.addColorStop(0.28, '#589749');
  lawnGrad.addColorStop(0.65, '#78af4d');
  lawnGrad.addColorStop(1, '#5c9943');
  const turf = g.createPattern(assets.grass.image as HTMLImageElement, 'repeat')!;
  turf.setTransform(new DOMMatrix().scale(360 * sx / 1024));
  g.fillStyle = turf;
  g.fillRect(0, 0, W, H);
  g.globalAlpha = .24;
  g.fillStyle = lawnGrad;
  g.fillRect(0, 0, W, H);

  g.globalAlpha = 1;

  // 2. Organic forest shade & dappled golden sunbeams across the glade
  for (let i = 0; i < 64; i++) {
    const px = rand() * W;
    const py = rand() * H;
    const rad = (44 + rand() * 88) * (W / 1024);
    const warmSun = i % 3 !== 0;
    const grad = g.createRadialGradient(px, py, 6, px, py, rad);
    grad.addColorStop(
      0,
      warmSun ? 'rgba(218, 240, 128, 0.24)' : 'rgba(42, 82, 34, 0.18)'
    );
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(px, py, rad, 0, Math.PI * 2);
    g.fill();
  }

  // Soft canopy shade tint along the very northern trunk strip (makes the sunlit clearing pop!)
  const northShade = g.createLinearGradient(0, 0, 0, 235 * sy);
  northShade.addColorStop(0, 'rgba(34, 68, 28, 0.28)');
  northShade.addColorStop(1, 'rgba(34, 68, 28, 0)');
  g.fillStyle = northShade;
  g.fillRect(0, 0, W, 235 * sy);

  const cx = w / 2;
  const soil = g.createPattern(assets.dirt.image as HTMLImageElement, 'repeat')!;
  soil.setTransform(new DOMMatrix().scale(240 * sx / 512));
  // Build up irregular, overlapping patches of compacted soil. Fade the
  // edges into the lawn so the trails don't read as hard arena boundaries.
  function trail(x: number, z: number, endX: number, endZ: number, radius: number) {
    const steps = Math.ceil(Math.hypot(endX - x, endZ - z) / 6);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const bend = Math.sin(t * 5 * Math.PI) * 7 + (rand() - 0.5) * 7;
      const px = (x + t * (endX - x) + (x === endX ? bend : 0)) * sx;
      const py = (z + t * (endZ - z) + (z === endZ ? bend : 0)) * sy;
      const r = (radius + rand() * 14) * sx;
      const dust = g.createRadialGradient(px, py, 0, px, py, r);
      dust.addColorStop(0, 'rgba(226,194,139,0.45)');
      dust.addColorStop(0.58, 'rgba(200,153,96,0.23)');
      dust.addColorStop(1, 'rgba(154,115,66,0)');
      g.globalAlpha = .28;
      g.fillStyle = soil;
      g.beginPath();
      g.arc(px, py, r * .78, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = .65;
      g.fillStyle = dust;
      g.fillRect(px - r, py - r, r * 2, r * 2);
      g.globalAlpha = 1;
      for (let k = 0; k < 11; k++) {
        g.fillStyle = k % 2 ? 'rgba(117,76,35,.22)' : 'rgba(255,226,175,.46)';
        g.beginPath();
        g.ellipse(px + (rand() - 0.5) * r * 2, py + (rand() - 0.5) * r * 2,
          0.8 + rand() * 2, 0.5 + rand(), rand() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // Central sunny clearing plaza circle
  const plazaY = h * 0.50;
  const plazaR = w * 0.16;
  const plazaGrad = g.createRadialGradient(cx * sx, plazaY * sy, 10, cx * sx, plazaY * sy, plazaR * sx);
  plazaGrad.addColorStop(0, 'rgba(226, 198, 146, 0.72)');
  plazaGrad.addColorStop(0.65, 'rgba(208, 178, 126, 0.42)');
  plazaGrad.addColorStop(1, 'rgba(208, 178, 126, 0)');
  g.fillStyle = plazaGrad;
  g.beginPath();
  g.arc(cx * sx, plazaY * sy, plazaR * sx, 0, Math.PI * 2);
  g.fill();

  const th = arena.treehouse;
  if (th) {
    // Graceful sunlit meadow cross-paths linking the central clearing to both seesaws, north glade & south pass-under!
    trail(cx, h * 0.22, cx, h - 58, 42);
    trail(184, plazaY, w - 184, plazaY, 38);

    // Subtle wooden boardwalk sleeper crossings tucked cleanly beneath each perimeter bridge midpoint!
    for (const br of th.bridges) {
      const perpX = -Math.sin(br.angle);
      const perpY = Math.cos(br.angle);
      const plankCount = 5;
      for (let i = 0; i < plankCount; i++) {
        const off = -36 + (i / (plankCount - 1)) * 72;
        const px = br.cx + perpX * off;
        const py = br.cy + perpY * off;
        g.save();
        g.translate(px * sx, py * sy);
        g.rotate(br.angle + (rand() - 0.5) * 0.05);
        g.fillStyle = i % 2 === 0 ? '#b7814c' : '#a8723e';
        g.strokeStyle = '#6f4623';
        g.lineWidth = 1.3;
        const pw = 36 * sx;
        const ph = 9.5 * sy;
        g.beginPath();
        g.roundRect(-pw / 2, -ph / 2, pw, ph, 2.5);
        g.fill();
        g.stroke();
        g.restore();
      }
    }

    // Warm compacted earth & stone rings beneath each Giant Seesaw so its base reads crisply!
    for (const ss of th.seesaws) {
      const px = ss.pivot.x * sx;
      const py = ss.pivot.y * sy;
      g.save();
      g.translate(px, py);
      g.rotate(ss.angle);
      const ovalGrad = g.createRadialGradient(0, 0, 12, 0, 0, (ss.armLength + 54) * sx);
      ovalGrad.addColorStop(0, 'rgba(202, 168, 114, 0.72)');
      ovalGrad.addColorStop(0.68, 'rgba(176, 144, 94, 0.42)');
      ovalGrad.addColorStop(1, 'rgba(176, 144, 94, 0)');
      g.fillStyle = ovalGrad;
      g.beginPath();
      g.ellipse(0, 0, (ss.armLength + 56) * sx, 68 * sy, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();

      // Stepping stones leading from center clearing to each Tier-1 stepping stump
      const sxStep = ss.stepStumpPos.x;
      const syStep = ss.stepStumpPos.y + 46;
      for (let k = 0; k < 4; k++) {
        const u = k / 3;
        const stx = (cx * (1 - u * 0.72) + sxStep * (u * 0.72)) * sx;
        const sty = (plazaY * (1 - u) + syStep * u) * sy;
        g.fillStyle = k % 2 === 0 ? '#d8d3c3' : '#ccc6b5';
        g.strokeStyle = 'rgba(78, 86, 66, 0.42)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.ellipse(stx, sty, 13 * sx, 9.5 * sy, (rand() - 0.5) * 0.5, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
    }
  }

  // Soft contact shadows remain visible even with shadow maps disabled.
  function shade(x: number, z: number, rx: number, rz: number, strength: number) {
    g.save();
    g.translate(x * sx, z * sy);
    g.scale(rx * sx, rz * sy);
    const shadow = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    shadow.addColorStop(0, '#211a11');
    shadow.addColorStop(0.53, 'rgba(36,36,15,0.79)');
    shadow.addColorStop(1, 'rgba(34,55,20,0)');
    g.globalAlpha = strength;
    g.fillStyle = shadow;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  }
  for (const obs of arena.obstacles) {
    if (!obs.prop) continue;
    const x = obs.x + obs.w / 2, z = obs.y + obs.h / 2;
    if (obs.prop === 'treehouse-south') {
      for (const sign of [-1, 1]) shade(x + sign * obs.w * 0.34, obs.y + obs.h + 26, 54, 45, 0.78);
    } else if (obs.prop.startsWith('treehouse-corner-')) {
      const offset = (Math.min(obs.w, obs.h) / 2 + 20) * 0.78;
      shade(x + Math.sign(x - cx) * offset, z + Math.sign(z - plazaY) * offset, 48, 42, 0.78);
    }
    if (obs.passUnder) continue;
    shade(x, z, obs.w * 0.75 + 12, obs.h * 0.75 + 12, 0.76);
    if (obs.prop === 'treehouse-north' || obs.prop === 'treehouse-east' || obs.prop === 'treehouse-west') {
      for (const dx of [15, obs.w - 15]) {
        for (const dz of [14, obs.h - 14]) shade(obs.x + dx, obs.y + dz, 20, 16, 0.75);
      }
    }
  }
  for (const br of th?.bridges ?? []) {
    g.save();
    g.translate(br.cx * sx, br.cy * sy);
    g.rotate(br.angle);
    shade(0, 0, br.length * 0.77, br.width * 1.48, 0.24);
    g.restore();
  }

  // Broken shade cast across the verge. Keep the central clearing bright.
  for (let i = 0; i < 94; i++) {
    const x = rand() * w;
    const z = rand() * h;
    if (Math.min(x, w - x) > .2 * w && z > .26 * h && z < .87 * h) continue;
    shade(x, z, 114, 86, .27);
    for (let j = 0; j < 35; j++) {
      shade(x + (rand() - .5) * 160, z + (rand() - .5) * 120, 10 + rand() * 24, 8 + rand() * 18, .11);
    }
  }

  // Grain across the grass and compacted soil, below the boundary paint.
  const grain = g.getImageData(0, 0, W, H);
  const pixels = grain.data;
  for (let i = 0; i < pixels.length; i += 4) {
    const delta = (rand() - 0.5) * 21;
    pixels[i] += delta;
    pixels[i + 1] += delta;
    pixels[i + 2] += delta;
  }
  g.putImageData(grain, 0, 0);

  // 5. Tiny clover leaves, daisies & buttercups around the grass clearing
  for (let i = 0; i < 68; i++) {
    const fx = (46 + rand() * (w - 92)) * sx;
    const fy = (240 + rand() * (h - 290)) * sy;
    g.fillStyle = i % 3 === 0 ? '#fffbe2' : i % 3 === 1 ? '#ffe36b' : '#ffffff';
    g.globalAlpha = 0.85;
    g.beginPath();
    g.arc(fx, fy, 2.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#f2b830';
    g.beginPath();
    g.arc(fx, fy, 1.0, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // 6. Crisp dashed warm-timber-peg out-of-bounds park boundary along lower sides & south edge
  const edgeX = WALL_THICKNESS * sx;
  const edgeR = (w - WALL_THICKNESS) * sx;
  const edgeB = (h - WALL_THICKNESS) * sy;
  const openY = h * TREEHOUSE_WALL_FRACTION * sy;

  g.save();
  g.strokeStyle = 'rgba(62, 40, 18, 0.62)';
  g.lineWidth = 15;
  g.lineCap = 'round';
  g.setLineDash([40, 28]);
  g.beginPath();
  g.moveTo(edgeX, openY);
  g.lineTo(edgeX, edgeB);
  g.lineTo(edgeR, edgeB);
  g.lineTo(edgeR, openY);
  g.stroke();

  g.strokeStyle = '#ffd978';
  g.lineWidth = 8.4;
  g.beginPath();
  g.moveTo(edgeX, openY);
  g.lineTo(edgeX, edgeB);
  g.lineTo(edgeR, edgeB);
  g.lineTo(edgeR, openY);
  g.stroke();
  g.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface SwayNode {
  obj: THREE.Object3D;
  baseRotX: number;
  baseRotZ: number;
  amp: number;
  speed: number;
  phase: number;
}

export class TreehouseScene3D implements IArenaScene3D {
  public readonly arena: ArenaMap;
  public readonly root = new THREE.Group();
  public readonly backgroundHex = '#88c47e';
  public readonly envIntensity = 0.64;
  public readonly ambientKind = 'dust' as const;
  public readonly ambientColorHex = '#fff6cc';

  private readonly sunLight: THREE.DirectionalLight;
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly swayNodes: SwayNode[] = [];
  private readonly bulbMats: THREE.MeshStandardMaterial[] = [];

  // Shared PBR Materials
  private readonly cedarDeckMat: THREE.MeshStandardMaterial;
  private readonly darkTimberMat: THREE.MeshStandardMaterial;
  private readonly warmCabinMat: THREE.MeshStandardMaterial;
  private readonly assets = new TreehouseAssets();
  private effects?: TreehouseEffects3D;
  private disposed = false;
  get environment() { return this.assets.environment; }
  loadState: SceneState = 'loading';
  private readonly barkMat: THREE.MeshStandardMaterial;
  private readonly stumpTopMat: THREE.MeshStandardMaterial;
  private readonly stoneMat: THREE.MeshStandardMaterial;
  private readonly mossMat: THREE.MeshStandardMaterial;
  private readonly foliageBrightMat: THREE.MeshStandardMaterial;
  private readonly foliageMidMat: THREE.MeshStandardMaterial;
  private readonly foliageDeepMat: THREE.MeshStandardMaterial;
  private readonly windowGlowMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly lanternGlass = this.track(new THREE.BoxGeometry(8, 9, 8));

  constructor(arena: ArenaMap) {
    this.arena = arena;
    const { width: w, height: h } = arena;
    const cx = w / 2;

    // 1. Golden Afternoon Woodland Lighting
    const hemi = new THREE.HemisphereLight(0xe1f2ff, 0x8e8160, 0.52);
    this.root.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xffe5bc, 2.14);
    this.sunLight.position.set(cx - 510, 690, h * 0.42 + 255);
    this.sunLight.target.position.set(cx, 20, h * 0.48);
    const shadowHalf = Math.max(w, h) * 0.74;
    this.sunLight.shadow.camera.left = -shadowHalf;
    this.sunLight.shadow.camera.right = shadowHalf;
    this.sunLight.shadow.camera.top = shadowHalf;
    this.sunLight.shadow.camera.bottom = -shadowHalf;
    this.sunLight.shadow.camera.near = 140;
    this.sunLight.shadow.camera.far = 1950;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.85;
    this.root.add(this.sunLight, this.sunLight.target);

    // Warm golden treehouse lantern pools illuminating all 4 Diamond Canopy platforms!
    for (const [lx, lz] of [
      [cx, h * 0.14],
      [cx, h * 0.84],
      [w * 0.12, h * 0.45],
      [w * 0.88, h * 0.45],
    ] as const) {
      const lamp = new THREE.PointLight(0xffc36b, 95, 190, 1.5);
      lamp.position.set(lx, 215, lz);
      this.root.add(lamp);
    }

    const stumpTopTex = this.track(makeStumpRingsTexture());
    const stoneTex = this.track(makeMossyStoneTexture());
    const timber = (color: number) => this.track(new THREE.MeshStandardMaterial({
      ...this.assets.cedar, color, roughness: .92,
    }));
    this.cedarDeckMat = timber(0xffd5a3);
    this.darkTimberMat = timber(0xaa795d);
    this.warmCabinMat = timber(0xffebc7);
    this.barkMat = this.track(new THREE.MeshStandardMaterial({ ...this.assets.bark, roughness: .95 }));
    this.stumpTopMat = this.track(new THREE.MeshStandardMaterial({ map: stumpTopTex, roughness: 0.74 }));
    this.stoneMat = this.track(new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.86 }));
    this.mossMat = this.track(new THREE.MeshStandardMaterial({ color: 0x6ca844, roughness: 0.92 }));
    const leaves = this.track(leafTexture());
    const foliage = (color: number) => this.track(new THREE.MeshStandardMaterial({
      color, map: leaves, alphaTest: .32, vertexColors: true, side: THREE.DoubleSide, roughness: .86,
    }));
    this.foliageBrightMat = foliage(0xc2cb75);
    this.foliageMidMat = foliage(0x8caa61);
    this.foliageDeepMat = foliage(0x587d59);
    this.windowGlowMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xffe49c,
        emissive: 0xffb84d,
        emissiveIntensity: 0.85,
        roughness: 0.3,
      })
    );
    this.ironMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x34383d, roughness: 0.45, metalness: 0.65 })
    );

    // Install the finished assemblies before the fader clones their materials.
    this.assets.load(stumpTopTex).then(() => {
      if (this.disposed) return;
      this.build(arena);
      this.loadState = 'ready';
    }).catch(error => {
      if (this.disposed) return;
      this.loadState = 'failed';
      console.error('Could not load Treehouse Park', error);
    });
  }

  private build(arena: ArenaMap) {
    const {width: w, height: h} = arena;
    const cx = w / 2;
    const {grass, grassNormal} = this.assets;
    grass.repeat.set((w + 3400) / 360, (h + 2600) / 360);
    // Match the exterior UV phase to the turf pattern on the canvas.
    grass.offset.set(-1700 / 360, 1 - (h + 1300) / 360);
    grassNormal.repeat.set(w / 360, h / 360);
    grassNormal.offset.y = 1 - h / 360;
    const meadow = this.addMesh(this.root, this.track(new THREE.PlaneGeometry(w + 3400, h + 2600)),
      this.track(new THREE.MeshStandardMaterial({ map: grass, roughness: .95 })), cx, -.25, h / 2, false);
    meadow.rotation.x = -Math.PI / 2;
    const floorTex = this.track(treehouseFloorTexture(arena, this.assets));
    const floorMat = this.track(new THREE.MeshStandardMaterial({
      map: floorTex, normalMap: grassNormal, normalScale: new THREE.Vector2(.46, .46), roughness: .95,
    }));
    const floorGeo = this.track(new THREE.PlaneGeometry(w, h));
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, 0, h / 2);
    floor.receiveShadow = true;
    this.root.add(floor);

    // 4. Rustic Split-Rail Timber Perimeter Fence + Lush Woodland Forest Backdrop Ring
    this.buildParkFences(w, h);
    const shadow = this.track(createSoftShadowTexture());
    this.buildSurroundingForest(w, h, shadow);

    // 5. Build Every Gameplay Landmark & Obstacle with Rich Diorama Craft
    for (const obs of arena.obstacles) {
      if (!obs.prop) continue;
      switch (obs.prop) {
        case 'treehouse-north':
          this.buildTreehouseDeck(obs, 'north');
          break;
        case 'treehouse-west':
          this.buildTreehouseDeck(obs, 'west');
          this.buildSideLookoutPavilion(obs, 'west');
          break;
        case 'treehouse-east':
          this.buildTreehouseDeck(obs, 'east');
          this.buildSideLookoutPavilion(obs, 'east');
          break;
        case 'treehouse-south':
          this.buildSouthSunlitTerrace(obs);
          break;
        case 'treehouse-corner-nw':
          this.buildCornerCanopyPerch(obs, 'nw');
          break;
        case 'treehouse-corner-ne':
          this.buildCornerCanopyPerch(obs, 'ne');
          break;
        case 'treehouse-corner-sw':
          this.buildCornerCanopyPerch(obs, 'sw');
          break;
        case 'treehouse-corner-se':
          this.buildCornerCanopyPerch(obs, 'se');
          break;
        case 'treehouse-cabin-north':
          this.buildTreehouseCabinAndCanopy(obs);
          break;
        case 'stump-tier1':
        case 'moss-stump':
          this.buildSteppingStump(obs, false);
          break;
        case 'stump-tier2':
          this.buildTier2SlamPlatform(obs, cx);
          break;
        case 'fallen-log':
          this.buildFallenCedarLog(obs);
          break;
        case 'park-boulder':
          this.buildParkBoulderLantern(obs);
          break;
        // 'rope-bridge' is dynamically built & swayed in TreehouseEffects3D!
      }
    }

    for (const ladder of arena.treehouse?.ladders ?? []) this.buildVineLadder(ladder);

    // 6. Decorative Woodland Accents (mushrooms, ferns, flowers) outside playable colliders
    this.buildParkGroundAccents(w, h);
    const plants = this.track(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.addMesh(this.root, this.track(woodlandBorder(arena)), plants, 0, 0, 0, false);

    // Moving planks share the loaded geometry and materials with this arena.
    this.effects = new TreehouseEffects3D(shadow, this.assets);
    this.root.add(this.effects.root);

    const dynamicNodes: THREE.Object3D[] = this.swayNodes.map((s) => s.obj);
    freezeStaticHierarchy(this.root, [...dynamicNodes, this.effects.root]);
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private addMesh(
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    x: number,
    y: number,
    z: number,
    cast = true,
    receive = true
  ): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = receive;
    parent.add(m);
    return m;
  }

  private oak(parent: THREE.Group, x: number, z: number, radius: number, height: number) {
    this.assets.place(parent, 'Oak', x, 0, z, radius / 44, height / 150, radius / 44);
    const scale = Math.min(.95, radius / 38);
    for (const sign of [-1, 1]) {
      const fern = this.assets.place(parent, 'Fern', x + sign * radius, 0, z + radius * .48, scale, scale, scale);
      fern.rotation.y = sign * x;
    }
  }

  private crown(parent: THREE.Group, mat: THREE.Material, radius: number, angle: number,
                x: number, y: number, z: number, distant = false) {
    const geo = this.assets.mesh(distant ? 'Distant' : 'Crown').geometry;
    const obj = this.addMesh(parent, geo, mat, x, y, z, false);
    obj.scale.setScalar(radius);
    obj.rotation.y = angle;
    return obj;
  }

  private lantern(parent: THREE.Group, x: number, y: number, z: number, scale = 1, glow = this.windowGlowMat) {
    this.addMesh(parent, this.lanternGlass, glow, x, y, z, false, false).scale.setScalar(scale);
    this.assets.place(parent, 'Cage', x, y, z, scale, scale, scale);
  }

  private addBox(
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    matOrColor: THREE.Material | number,
    x: number,
    y: number,
    z: number,
    radius = 0
  ): THREE.Mesh {
    const geo =
      radius > 0
        ? this.track(new RoundedBoxGeometry(w, h, d, 1, radius))
        : this.track(new THREE.BoxGeometry(w, h, d));
    const mat =
      typeof matOrColor === 'number'
        ? this.track(new THREE.MeshStandardMaterial({ color: matOrColor, roughness: 0.72 }))
        : matOrColor;
    return this.addMesh(parent, geo, mat, x, y, z);
  }

  /**
   * Tier-3 Walkable Treehouse Deck (`Y = 162..166`):
   * Built cleanly OPEN on top and along the south front lip so cats & Cat Cans are 100% visible!
   * Anchored by a massive gnarled oak trunk + buttress roots + heavy diagonal timber stilts.
   */
  private buildTreehouseDeck(obs: RectObstacle, side: 'west' | 'north' | 'east'): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 162;
    const deckThick = 13;

    // 1. Massive central oak trunk supporting the treehouse from ground up to deck underside
    const trunkR = side === 'north' ? 46 : 38;
    const trunkShiftX = side === 'west' ? -14 : side === 'east' ? 14 : 0;
    const trunkShiftZ = side === 'north' ? -16 : 0;
    this.oak(g, ox + trunkShiftX, oz + trunkShiftZ, trunkR, topY - deckThick);

    // 2. Sturdy timber corner stilts + diagonal knee-braces supporting the overhanging deck corners
    const stiltInsetX = obs.w * 0.5 - 15;
    const stiltInsetZ = obs.h * 0.5 - 14;
    const postGeo = this.track(new THREE.CylinderGeometry(5.6, 6.8, topY - deckThick, 9));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const px = ox + sx * stiltInsetX;
        const pz = oz + sz * stiltInsetZ;
        this.addMesh(g, postGeo, this.darkTimberMat, px, (topY - deckThick) * 0.5, pz);

        // Diagonal wooden knee brace from corner stilt inward toward the oak trunk
        const brace = this.addBox(
          g,
          7,
          56,
          7,
          this.darkTimberMat,
          px - sx * 22,
          topY - deckThick - 22,
          pz - sz * 12,
          1
        );
        brace.rotation.z = sx * 0.62;
      }
    }

    // Horizontal cross-joists under the deck planks
    this.addBox(g, obs.w - 8, 9, 10, this.darkTimberMat, ox, topY - deckThick - 4, obs.y + 16, 1);
    this.addBox(g, obs.w - 8, 9, 10, this.darkTimberMat, ox, topY - deckThick - 4, obs.y + obs.h - 16, 1);
    this.addBox(g, 10, 9, obs.h - 8, this.darkTimberMat, obs.x + 16, topY - deckThick - 4, oz, 1);
    this.addBox(g, 10, 9, obs.h - 8, this.darkTimberMat, obs.x + obs.w - 16, topY - deckThick - 4, oz, 1);

    if (side === 'north') this.assets.place(g, 'Gallery', ox, topY, oz, obs.w / 256, 1, obs.h / 108);
    else this.assets.place(g, 'Lookout', ox, topY, oz, obs.w / 130, 1, obs.h / 152);

    // Crisp outer dark-timber trim fascia framing the deck perimeter (flush with topY so cats stand cleanly on top!)
    const rimH = 6.5;
    this.addBox(g, obs.w + 4, rimH, 5, this.darkTimberMat, ox, topY - rimH * 0.5 + 1.2, obs.y + obs.h + 1, 1);
    this.addBox(g, obs.w + 4, rimH, 5, this.darkTimberMat, ox, topY - rimH * 0.5 + 1.2, obs.y - 1, 1);
    this.addBox(g, 5, rimH, obs.h + 4, this.darkTimberMat, obs.x - 1, topY - rimH * 0.5 + 1.2, oz, 1);
    this.addBox(g, 5, rimH, obs.h + 4, this.darkTimberMat, obs.x + obs.w + 1, topY - rimH * 0.5 + 1.2, oz, 1);

    // Painted floor medallion (golden seesaw landing-ring on West/East Lookouts, woodland sunburst on North Grand Deck!)
    if (side === 'west' || side === 'east') {
      const matRing = this.track(
        new THREE.MeshBasicMaterial({
          color: 0xffe885,
          transparent: true,
          opacity: 0.38,
          depthWrite: false,
        })
      );
      const ring = new THREE.Mesh(this.track(new THREE.RingGeometry(24, 32, 28).rotateX(-Math.PI / 2)), matRing);
      ring.position.set(ox, topY + 0.55, oz);
      g.add(ring);
      const innerRing = new THREE.Mesh(this.track(new THREE.RingGeometry(11, 15, 22).rotateX(-Math.PI / 2)), matRing);
      innerRing.position.set(ox, topY + 0.55, oz);
      g.add(innerRing);
    } else {
      const matRing = this.track(
        new THREE.MeshBasicMaterial({
          color: 0xffdf80,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
        })
      );
      const ring = new THREE.Mesh(this.track(new THREE.RingGeometry(32, 39, 32).rotateX(-Math.PI / 2)), matRing);
      ring.position.set(ox, topY + 0.55, oz + 8);
      g.add(ring);
    }

    // Low rustic wooden corner posts with glowing warm brass lantern caps (keep bridge openings & front sightline wide open!)
    const railH = 22;
    const cornerPostGeo = this.track(new THREE.CylinderGeometry(4.2, 4.8, railH, 8));
    const outerCorners: [number, number][] =
      side === 'west'
        ? [
            [obs.x + 9, obs.y + 9],
            [obs.x + 9, obs.y + obs.h - 9],
          ]
        : side === 'east'
          ? [
              [obs.x + obs.w - 9, obs.y + 9],
              [obs.x + obs.w - 9, obs.y + obs.h - 9],
            ]
          : [
              [obs.x + 11, obs.y + 10],
              [obs.x + obs.w - 11, obs.y + 10],
            ];
    for (const [cxp, czp] of outerCorners) {
      this.addMesh(g, cornerPostGeo, this.darkTimberMat, cxp, topY + railH * 0.5, czp);
      this.lantern(g, cxp, topY + railH + 4.5, czp);
    }
    // Outer side rail bar for West & East decks (away from the rope bridge side)
    if (side === 'west') {
      this.addBox(g, 4.5, 4.5, obs.h - 20, this.darkTimberMat, obs.x + 9, topY + railH - 4, oz, 1);
      this.addBox(g, 4, 3.5, obs.h - 20, this.darkTimberMat, obs.x + 9, topY + railH * 0.5, oz, 1);
    } else if (side === 'east') {
      this.addBox(g, 4.5, 4.5, obs.h - 20, this.darkTimberMat, obs.x + obs.w - 9, topY + railH - 4, oz, 1);
      this.addBox(g, 4, 3.5, obs.h - 20, this.darkTimberMat, obs.x + obs.w - 9, topY + railH * 0.5, oz, 1);
    }

    this.root.add(g);
    if (side === 'west' || side === 'east') {
      // Use walkable deck height `topY` (not railing/post tips) so cats walking on the canopy never fade it!
      this.occlusionFader.addBox(g, obs, topY, { minAlpha: 0.44 });
    }
  }

  /**
   * Climbable vine ladder hanging off a canopy deck's front lip: two twisted vines, branch rungs,
   * leaf clusters and a soft mint ring at its foot so players spot where to press Jump.
   */
  private buildVineLadder(ladder: VineLadderConfig): void {
    const g = new THREE.Group();
    const fx = Math.cos(ladder.faceAngle);
    const fy = Math.sin(ladder.faceAngle);
    const px = -fy;
    const py = fx;
    const x = ladder.hang.x + fx * 6;
    const z = ladder.hang.y + fy * 6;
    const topY = ladder.topZ;
    const vineMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5f7a2e, roughness: 0.9 }));
    const rungMat = this.track(new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 }));
    const leafMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x7cc04e, roughness: 0.8, side: THREE.DoubleSide })
    );

    // Two gently wavy vines from the deck lip down to the meadow (oriented along ladder.faceAngle)
    const halfW = 15;
    for (const sx of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        const sideOff = sx * halfW + Math.sin(t * 9 + sx) * 1.6;
        const depthOff = Math.cos(t * 7) * 1.2;
        pts.push(
          new THREE.Vector3(
            x + px * sideOff + fx * depthOff,
            topY - 4 - t * (topY - 2),
            z + py * sideOff + fy * depthOff
          )
        );
      }
      const geo = this.track(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 2.1, 7, false));
      const vine = new THREE.Mesh(geo, vineMat);
      vine.castShadow = true;
      g.add(vine);
    }

    // Branch rungs positioned at the exact rung-reach distance ahead of the climbing cat
    const rungGeo = this.track(new THREE.CylinderGeometry(1.8, 2.1, halfW * 2 + 6, 7));
    const rungs = ladderRungLayout(ladder);
    const rungX = ladder.hang.x + fx * LADDER_RUNG_REACH;
    const rungZ = ladder.hang.y + fy * LADDER_RUNG_REACH;
    const rungYaw = Math.atan2(py, px);
    for (let r = 0; r < rungs.count; r++) {
      const y = rungs.first + r * rungs.spacing;
      const rung = this.addMesh(g, rungGeo, rungMat, rungX, y, rungZ);
      rung.rotation.order = 'YXZ';
      rung.rotation.y = -rungYaw;
      rung.rotation.z = Math.PI / 2 + Math.sin(r * 2.3) * 0.06;
    }

    // Leaf clusters along the outer face of the vines
    const leafGeo = this.track(new THREE.CircleGeometry(4.2, 6));
    for (let i = 0; i < 18; i++) {
      const sx = i % 2 === 0 ? -1 : 1;
      const sideOff = sx * (halfW + 3 + (i % 3));
      const outOff = -(2 + (i % 4));
      const leaf = this.addMesh(
        g,
        leafGeo,
        leafMat,
        x + px * sideOff + fx * outOff,
        10 + ((i * 37) % Math.max(20, topY - 20)),
        z + py * sideOff + fy * outOff
      );
      leaf.rotation.set(-0.4 + (i % 5) * 0.2, sx * 0.7, (i * 1.3) % Math.PI);
      leaf.scale.set(1, 1.6, 1);
    }

    // Soft mint ring at the ladder foot (where cats press Jump)
    const ringMat = this.track(
      new THREE.MeshBasicMaterial({ color: 0x8ff5c0, transparent: true, opacity: 0.45, depthWrite: false })
    );
    const ring = new THREE.Mesh(
      this.track(new THREE.RingGeometry(TREEHOUSE.ladderReach - 14, TREEHOUSE.ladderReach - 6, 32).rotateX(-Math.PI / 2)),
      ringMat
    );
    ring.position.set(ladder.base.x, 0.6, ladder.base.y);
    g.add(ring);

    this.root.add(g);
  }

  /**
   * Charming Outer-Flank Woodland Watch-Pavilion + Shingled Awning + Hanging Lantern + Swaying Oak Plumes
   * for the West & East Canopy Lookouts (positioned STRICTLY on the outer edge so deck visibility stays 100%!).
   */
  private buildSideLookoutPavilion(obs: RectObstacle, side: 'west' | 'east'): void {
    const g = new THREE.Group();
    const isWest = side === 'west';
    const sign = isWest ? -1 : 1;
    const outerX = isWest ? obs.x + 6 : obs.x + obs.w - 6;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 162;

    // 1. Open Timber Watch-Arch + Slanted Cedar Shingle Canopy Awning hugging the outer edge
    const archH = 56;
    const archSpan = Math.min(obs.h * 0.56, 108);
    for (const sz of [-1, 1]) {
      this.addBox(g, 7.5, archH, 7.5, this.darkTimberMat, outerX + sign * 4, topY + archH * 0.5, oz + sz * (archSpan * 0.5), 1.5);
    }
    // Cross lintel & quaint cedar shingle lookout rooflet tilted outward
    this.addBox(g, 9, 7, archSpan + 18, this.darkTimberMat, outerX + sign * 4, topY + archH + 2, oz, 1.5);
    const awning = this.assets.place(g, 'Awning', outerX - sign * 5, topY + archH + 15, oz,
      (archSpan + 28) / 130);
    awning.rotation.y = sign * Math.PI / 2;
    // Wooden ridge finial
    this.addBox(g, 7, 6, archSpan + 30, this.darkTimberMat, outerX - sign * 3, topY + archH + 16, oz, 1.2);

    // Decorative back wall timber slats behind the watch-arch (strictly outside playable deck!)
    this.addBox(g, 7, archH * 0.68, archSpan - 8, this.warmCabinMat, outerX + sign * 8, topY + archH * 0.34, oz, 1.5);
    // Cute round porthole glow window facing inward
    const portFrame = this.track(new THREE.TorusGeometry(11, 2.2, 8, 18).rotateY(Math.PI / 2));
    this.addMesh(g, portFrame, this.darkTimberMat, outerX + sign * 3.5, topY + 26, oz);
    const portGlass = this.track(new THREE.CylinderGeometry(10, 10, 2.5, 16).rotateZ(Math.PI / 2));
    this.addMesh(g, portGlass, this.windowGlowMat, outerX + sign * 4.2, topY + 26, oz, false, false);

    // 2. Hanging Brass Trail Lantern + Wooden Directional Bridge Signpost!
    this.addBox(g, 20, 3.8, 3.8, this.ironMat, outerX - sign * 6, topY + archH - 4, oz, 0.8);
    const bulbMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff2bf,
        emissive: 0xffb84d,
        emissiveIntensity: 1.35,
        roughness: 0.2,
      })
    );
    bulbMat.userData.fadeOwned = true;
    this.bulbMats.push(bulbMat);
    this.lantern(g, outerX - sign * 13, topY + archH - 15, oz, 1.25, bulbMat);

    // Cute colorful pennants hanging beneath the watch-arch eaves
    const flagColors = [0xf26b5b, 0xffd166, 0x67c9a8, 0xff9f5a];
    for (let i = 0; i < 4; i++) {
      const u = (i + 0.5) / 4;
      const fz = oz + (u - 0.5) * (archSpan - 12);
      const fg = this.track(new THREE.ConeGeometry(4.2, 8.5, 3));
      fg.rotateX(Math.PI);
      const fm = this.track(new THREE.MeshStandardMaterial({ color: flagColors[i % flagColors.length], roughness: 0.72 }));
      this.addMesh(g, fg, fm, outerX - sign * 2, topY + archH - 6 - Math.sin(u * Math.PI) * 4, fz, false, false);
    }

    // 3. Billowing Swaying Oak Foliage Plumes tucked strictly to the OUTER flank (x < obs.x or x > obs.x + obs.w)!
    const canopyGroup = new THREE.Group();
    canopyGroup.position.set(outerX + sign * 46, topY + 38, oz - 14);
    const seedBase = isWest ? 61 : 83;
    const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
    const blobs: [number, number, number, number, 0 | 1 | 2][] = [
      [0, 14, -18, 44, 0],
      [sign * 22, -4, 18, 40, 1],
      [sign * 14, -18, -42, 38, 2],
      [-sign * 6, 28, -28, 34, 0],
      [sign * 26, -24, 46, 32, 1],
    ];
    blobs.forEach(([bx, by, bz, br, mIdx], idx) => {
      this.crown(canopyGroup, mats[mIdx], br, seedBase + idx * 4.3, bx, by, bz);
    });
    g.add(canopyGroup);
    this.swayNodes.push({
      obj: canopyGroup,
      baseRotX: 0,
      baseRotZ: 0,
      amp: 0.022,
      speed: 1.3,
      phase: seedBase * 0.4,
    });

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, topY, { minAlpha: 0.44 });
  }

  /**
   * Iconic Open-Air Cantilevered South Sunlit Canopy Terrace (`passUnder: true`):
   * - Supported by twin sculpted perimeter oak trunks anchored just outside the south rim + curved timber arch ribs!
   * - ZERO roof & low outer-south balustrade so downward sightlines stay breezy and open!
   * - Uses dedicated fadeable materials (`southFadeMats`) that smoothly turn translucent whenever a ground cat
   *   walks underneath or inside its 46.5° camera occlusion shadow!
   */
  private buildSouthSunlitTerrace(obs: RectObstacle): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 162;
    const deckThick = 11;

    // 1. Twin Sculpted Perimeter Ancient Oak Trunks planted cleanly OUTSIDE the south terrace edge (zero floor obstruction!)
    const trunkZ = obs.y + obs.h + 26;
    const trunkSpread = obs.w * 0.34;
    for (const sx of [-1, 1]) {
      const tx = ox + sx * trunkSpread;
      this.oak(g, tx, trunkZ, 21, topY - 12);
      this.addMushroomCluster(g, tx + sx * 24, trunkZ - 10, 1.0);

      // Sweeping organic cantilever timber arch rib curving northward from perimeter trunk under the floating terrace!
      const ribCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(tx, topY * 0.48, trunkZ - 6),
        new THREE.Vector3(tx - sx * 10, topY * 0.78, obs.y + obs.h - 14),
        new THREE.Vector3(tx - sx * 18, topY - deckThick - 2, obs.y + 22),
      ]);
      const ribGeo = this.track(new THREE.TubeGeometry(ribCurve, 14, 6.2, 8, false));
      this.addMesh(g, ribGeo, this.darkTimberMat, 0, 0, 0);

      // Warm hanging brass lantern tucked beneath each curved cantilever arch!
      const underLanternMat = this.track(
        new THREE.MeshStandardMaterial({
          color: 0xfff2bf,
          emissive: 0xffb84d,
          emissiveIntensity: 1.3,
          roughness: 0.2,
        })
      );
      this.bulbMats.push(underLanternMat);
      this.lantern(g, tx - sx * 10, topY * 0.72 - 8, obs.y + obs.h - 14, 1, underLanternMat);

      // Low flanking fern/foliage tufts tucked outside the south edge (strictly south of the deck!)
      const leafPlume = new THREE.Group();
      leafPlume.position.set(tx + sx * 34, topY - 28, trunkZ + 12);
      const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
      const clusters: [number, number, number, number, 0 | 1 | 2][] = [
        [0, 0, 0, 34, 1],
        [sx * 22, -10, 12, 28, 0],
        [-sx * 10, -14, 18, 26, 2],
      ];
      clusters.forEach(([cxp, cyp, czp, cr, mi], idx) => {
        this.crown(leafPlume, mats[mi], cr, 120 + idx * 7 + sx * 9, cxp, cyp, czp);
      });
      g.add(leafPlume);
      this.swayNodes.push({
        obj: leafPlume,
        baseRotX: 0,
        baseRotZ: 0,
        amp: 0.02,
        speed: 1.4,
        phase: sx > 0 ? 1.2 : 3.4,
      });
    }

    // 2. Open-Air Octagonal-Trimmed Sunlit Cedar Terrace Deck (localized semi-transparent occlusion fade)
    const fadeDark = this.darkTimberMat;
    const fadeVine = this.track(new THREE.MeshStandardMaterial({ color: 0x5cb344, roughness: 0.78 }));
    const fadeFlower = this.track(new THREE.MeshStandardMaterial({ color: 0xffe478, roughness: 0.5 }));

    // Main sunlit terrace deck planks + subtle recessed underside joists
    this.assets.place(g, 'Terrace', ox, topY, oz, obs.w / 228, 1, obs.h / 94);
    this.addBox(g, obs.w - 14, 7, 8, fadeDark, ox, topY - deckThick - 3, obs.y + 18, 1);
    this.addBox(g, obs.w - 14, 7, 8, fadeDark, ox, topY - deckThick - 3, obs.y + obs.h - 18, 1);

    // Crisp beveled dark-timber trim fascia framing the terrace
    const rimH = 5.5;
    this.addBox(g, obs.w + 4, rimH, 5, fadeDark, ox, topY - rimH * 0.5 + 1.0, obs.y + obs.h + 1, 1);
    this.addBox(g, obs.w + 4, rimH, 5, fadeDark, ox, topY - rimH * 0.5 + 1.0, obs.y - 1, 1);
    this.addBox(g, 5, rimH, obs.h + 4, fadeDark, obs.x - 1, topY - rimH * 0.5 + 1.0, oz, 1);
    this.addBox(g, 5, rimH, obs.h + 4, fadeDark, obs.x + obs.w + 1, topY - rimH * 0.5 + 1.0, oz, 1);

    // Carved sunlit golden medallion ring in the center of the terrace floor
    const medMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe680,
        transparent: true,
        opacity: 0.34,
        depthWrite: false,
      })
    );
    const medOuter = new THREE.Mesh(this.track(new THREE.RingGeometry(28, 35, 32).rotateX(-Math.PI / 2)), medMat);
    medOuter.position.set(ox, topY + 0.55, oz);
    g.add(medOuter);
    const medInner = new THREE.Mesh(this.track(new THREE.RingGeometry(12, 16, 24).rotateX(-Math.PI / 2)), medMat);
    medInner.position.set(ox, topY + 0.55, oz);
    g.add(medInner);

    // Low sculpted open balustrade ONLY along the outer SOUTH rim (keeps bridge entries & north edge 100% open!)
    const railH = 16;
    const southZ = obs.y + obs.h - 7;
    const postGeo = this.track(new THREE.CylinderGeometry(3.5, 4.0, railH, 8));
    const railPosts = 5;
    for (let i = 0; i < railPosts; i++) {
      const u = i / (railPosts - 1);
      const px = obs.x + 12 + u * (obs.w - 24);
      this.addMesh(g, postGeo, fadeDark, px, topY + railH * 0.5, southZ);
      if (i === 0 || i === railPosts - 1) {
        this.lantern(g, px, topY + railH + 4, southZ, 0.94);
      }
    }
    this.addBox(g, obs.w - 22, 3.8, 4.2, fadeDark, ox, topY + railH - 2, southZ, 1);
    this.addBox(g, obs.w - 22, 3.0, 3.4, fadeDark, ox, topY + railH * 0.48, southZ, 1);

    // Delicate trailing emerald ivy vines & golden woodland blossoms hanging gracefully from the south corners!
    const leafGeo = this.track(new THREE.OctahedronGeometry(3.8, 0));
    const budGeo = this.track(new THREE.SphereGeometry(2.3, 6, 5));
    for (const sx of [-1, 1]) {
      const baseVx = ox + sx * (obs.w * 0.44);
      for (let v = 0; v < 5; v++) {
        const vy = topY - 12 - v * 9.5;
        const vx = baseVx + Math.sin(v * 1.1) * 5;
        const vz = obs.y + obs.h + 2 + Math.cos(v * 0.9) * 2.5;
        const lf = this.addMesh(g, leafGeo, fadeVine, vx, vy, vz, false, false);
        lf.scale.set(1.2, 0.55, 0.9);
        lf.rotation.set(0.3, v * 0.9, 0.4);
        if (v % 2 === 1) {
          this.addMesh(g, budGeo, fadeFlower, vx + sx * 3.5, vy - 1.5, vz + 2, false, false);
        }
      }
    }

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, topY, { minAlpha: 0.44 });
  }

  /**
   * Sculpted Circular Mid-Arc Canopy Tree-Perch (`nw`, `ne`, `sw`, `se`):
   * Cantilevered round pass-under balcony sitting along the smooth elliptical canopy ring!
   * Supported from outside the oval perimeter by a gnarled oak trunk + sweeping timber arch rib,
   * leaving 100% of the meadow underneath completely open for ground cats, with independent
   * camera-occlusion auto-fade!
   */
  private buildCornerCanopyPerch(obs: RectObstacle, corner: 'nw' | 'ne' | 'sw' | 'se'): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const topY = obs.surfaceHeight ?? 158;
    const deckThick = 11;
    const deckR = Math.min(obs.w, obs.h) * 0.5;
    const isWest = corner === 'nw' || corner === 'sw';
    const isSouth = corner === 'sw' || corner === 'se';
    const sx = isWest ? -1 : 1;
    const sz = isSouth ? 1 : -1;

    // 1. Cantilevered Outer Oak Trunk Support planted cleanly outside the elliptical canopy rim!
    const trunkDist = deckR + 20;
    const trunkX = ox + sx * trunkDist * 0.78;
    const trunkZ = oz + sz * trunkDist * 0.78;
    this.oak(g, trunkX, trunkZ, 19, topY - 8);

    // Sweeping cantilevered wooden arch rib curving diagonally inward under the floating round perch
    const ribCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(trunkX, topY * 0.45, trunkZ),
      new THREE.Vector3(ox + sx * (deckR * 0.45), topY * 0.79, oz + sz * (deckR * 0.45)),
      new THREE.Vector3(ox - sx * (deckR * 0.36), topY - deckThick - 2, oz - sz * (deckR * 0.36)),
    ]);
    this.addMesh(g, this.track(new THREE.TubeGeometry(ribCurve, 14, 5.4, 7, false)), this.darkTimberMat, 0, 0, 0);

    // 2. Round Cedar Balcony Deck + Curved Timber Trim Ring + Outer Warm Lantern Post
    const trimMat = this.darkTimberMat;

    this.assets.place(g, 'Perch', ox, topY, oz, deckR / 52, 1, deckR / 52);
    // Curved dark-timber rim torus hugging the circular deck edge
    const rimGeo = this.track(new THREE.TorusGeometry(deckR + 0.6, 2.8, 8, 26));
    rimGeo.rotateX(Math.PI / 2);
    this.addMesh(g, rimGeo, trimMat, ox, topY - 2.2, oz);

    // Outer lantern post tucked cleanly on the outer diagonal rim of the round perch
    const outerX = ox + sx * (deckR * 0.68);
    const outerZ = oz + sz * (deckR * 0.68);
    const postH = isSouth ? 16 : 22;
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(3.6, 4.2, postH, 8)),
      trimMat,
      outerX,
      topY + postH * 0.5,
      outerZ
    );
    this.lantern(g, outerX, topY + postH + 4, outerZ, 0.92);

    // Outer swaying foliage plume tucked outside the elliptical rim
    const plume = new THREE.Group();
    plume.position.set(trunkX + sx * 20, isSouth ? topY - 24 : topY + 24, trunkZ + sz * 18);
    const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
    const blobs: [number, number, number, number, 0 | 1 | 2][] = [
      [0, 6, 0, isSouth ? 28 : 34, 0],
      [sx * 18, -8, -sz * 8, isSouth ? 22 : 28, 1],
      [-sx * 6, -10, sz * 16, isSouth ? 20 : 26, 2],
    ];
    blobs.forEach(([bx, by, bz, br, mi], idx) => {
      this.crown(plume, mats[mi], br, sx * 19 + sz * 7 + idx * 1.6, bx, by, bz);
    });
    g.add(plume);
    this.swayNodes.push({
      obj: plume,
      baseRotX: 0,
      baseRotZ: 0,
      amp: 0.02,
      speed: 1.35,
      phase: (isWest ? 0.8 : 2.6) + (isSouth ? 1.4 : 0),
    });

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, topY, { minAlpha: 0.44 });
  }

  /**
   * Charming Cozy Treehouse Cabin Wall + Pitched Shingled Roof + Billowing Swaying Oak Canopy
   * positioned STRICTLY NORTH of the walkable deck (`z <= obs.y + obs.h`) so it frames every
   * treehouse heroically from our 46.5° camera with ZERO occlusion of walkable decks, bridges, or cats!
   */
  private buildTreehouseCabinAndCanopy(obs: RectObstacle): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w / 2;
    const backZ = obs.y + obs.h * 0.36;
    const canopyZ = this.arena.treehouse?.canopyZ ?? 162;
    this.assets.place(g, 'Oak', ox, 0, backZ - 12, .82, canopyZ / 150, .82);
    const width = obs.w * .84;
    const front = obs.y + obs.h - 24;
    const peak = canopyZ + 104;
    this.assets.place(g, 'Lodge', ox, canopyZ, front, width / 224);

    const bulb = this.track(new THREE.MeshStandardMaterial({
      color: 0xfff2bf, emissive: 0xffa434, roughness: 0.25,
    }));
    this.bulbMats.push(bulb);
    const bulbGeo = this.track(new THREE.SphereGeometry(2.6, 8, 6));
    for (const side of [-1, 1]) {
      const cable = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(ox + side * width * .19, canopyZ + 61, front + 19),
        new THREE.Vector3(ox + side * width * 0.33, canopyZ + 54, front + 16),
        new THREE.Vector3(ox + side * width * 0.5, canopyZ + 69, front + 9)
      );
      this.addMesh(g, this.track(new THREE.TubeGeometry(cable, 12, 0.7, 5)), this.ironMat, 0, 0, 0);
      for (let i = 0; i < 5; i++) {
        const { x, y, z } = cable.getPoint((i + 0.5) / 5);
        this.addMesh(g, bulbGeo, bulb, x, y - 1, z, false, false);
      }
    }

    // Lush Billowing Stylized Oak Foliage Canopy (placed strictly NORTH & outer sides of the cabin!)
    const canopyGroup = new THREE.Group();
    canopyGroup.position.set(ox, peak - 22, backZ - 75);
    const seedBase = 27;
    const wing = width / 2 + 13;
    const clusters: [number, number, number, number, 0 | 1 | 2][] = [
      [-wing, -8, -14, 54, 2],
      [wing, -8, -14, 54, 2],
      [-wing * 0.5, 16, -24, 61, 1],
      [wing * 0.5, 16, -24, 61, 1],
      [0, 30, -32, 65, 0],
      [-wing - 27, -26, 2, 43, 1],
      [wing + 27, -26, 2, 43, 1],
      [0, 12, -52, 50, 2],
    ];

    const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
    clusters.forEach(([lx, ly, lz, rad, matIdx], idx) => {
      this.crown(canopyGroup, mats[matIdx], rad, seedBase + idx * 3.7, lx, ly, lz);
    });

    g.add(canopyGroup);
    this.swayNodes.push({
      obj: canopyGroup,
      baseRotX: 0,
      baseRotZ: 0,
      amp: 0.024,
      speed: 1.55,
      phase: seedBase * 0.5,
    });

    this.root.add(g);
  }

  /** Sculpted fluted woodland tree stump (Tier-1 step or clearing stump) with growth rings & moss. */
  private buildSteppingStump(obs: RectObstacle, elevated: boolean): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const h = obs.surfaceHeight ?? (elevated ? 44 : 36);
    const rx = obs.w * 0.5;
    const rz = obs.h * 0.5;
    this.assets.place(g, 'Stump', ox, 0, oz, rx / 37, h / 36, rz / 37);
    this.assets.place(g, 'Fern', ox + rx, 0, oz + rz * .32, .8, .8, .8);

    // Cute miniature forest mushrooms tucked against one root
    this.addMushroomCluster(g, ox - rx * 0.85, oz + rz * 0.55, 0.95);
    this.root.add(g);
  }

  /**
   * Tier-2 Seesaw Slam Platform (`surfaceHeight = 84..86`):
   * Thick ancient hollow oak stump crowned with a sturdy plank diving platform & subtle carved
   * jump-direction chevron pointing straight toward the adjacent Giant Seesaw's Hammer End!
   */
  private buildTier2SlamPlatform(obs: RectObstacle, arenaCenterX: number): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const h = obs.surfaceHeight ?? 84;
    const isWest = ox < arenaCenterX;
    const towardSeesaw = isWest ? -1 : 1; // West platform points West to West Seesaw; East points East!

    // Chunky sculpted oak trunk base rising up to the plank deck
    const deckThick = 11;
    const trunkR = Math.min(obs.w, obs.h) * 0.44;
    this.oak(g, ox, oz, trunkR, h - deckThick);

    // Diagonal timber support struts under the plank platform corners
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const strut = this.addBox(
          g,
          6,
          36,
          6,
          this.darkTimberMat,
          ox + sx * (obs.w * 0.34),
          h - deckThick - 14,
          oz + sz * (obs.h * 0.34),
          1
        );
        strut.rotation.z = sx * 0.52;
      }
    }

    // Main sturdy cedar diving-board top deck (exact top at Y = h!)
    this.assets.place(g, 'Launch', ox, h, oz, obs.w / 86, 1, obs.h / 92);
    // Warm timber trim rim
    this.addBox(g, obs.w + 3, 5.5, 4.5, this.darkTimberMat, ox, h - 2.2, obs.y + obs.h, 1);
    this.addBox(g, obs.w + 3, 5.5, 4.5, this.darkTimberMat, ox, h - 2.2, obs.y, 1);

    // Painted golden jump-chevron plaque pointing straight toward the Seesaw Hammer End!
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    ctx.strokeStyle = '#fff5cc';
    ctx.fillStyle = '#ffb84d';
    ctx.lineWidth = 8;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    // Two bold chevrons pointing along +X (rotated per side)
    for (const dx of [-18, 14]) {
      ctx.beginPath();
      ctx.moveTo(46 + dx, 30);
      ctx.lineTo(80 + dx, 64);
      ctx.lineTo(46 + dx, 98);
      ctx.stroke();
    }
    const arrowTex = this.track(new THREE.CanvasTexture(c));
    arrowTex.colorSpace = THREE.SRGBColorSpace;
    const arrowMat = this.track(
      new THREE.MeshBasicMaterial({
        map: arrowTex,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
      })
    );
    const arrowMesh = new THREE.Mesh(this.track(new THREE.PlaneGeometry(54, 54).rotateX(-Math.PI / 2)), arrowMat);
    arrowMesh.position.set(ox + towardSeesaw * 8, h + 0.55, oz);
    arrowMesh.rotation.y = towardSeesaw < 0 ? Math.PI : 0;
    g.add(arrowMesh);

    this.addMushroomCluster(g, ox - towardSeesaw * (obs.w * 0.48), oz + obs.h * 0.36, 1.05);
    this.root.add(g);
    this.occlusionFader.addBox(g, obs, h);
  }

  /** Horizontal mossy fallen cedar log with a flat hewn walkable top deck. */
  private buildFallenCedarLog(obs: RectObstacle): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const h = obs.surfaceHeight ?? 38;
    const r = Math.min(h * 0.55, obs.h * 0.5);

    // Main horizontal bark cylinder
    const logGeo = this.track(new THREE.CylinderGeometry(r, r * 1.04, obs.w - 8, 14));
    logGeo.rotateZ(Math.PI / 2);
    this.addMesh(g, logGeo, this.barkMat, ox, r * 0.92, oz);

    // End growth-ring caps
    const capGeo = this.track(new THREE.CircleGeometry(r * 0.97, 14));
    const capL = this.addMesh(g, capGeo, this.stumpTopMat, obs.x + 3.5, r * 0.92, oz, false, true);
    capL.rotation.y = -Math.PI / 2;
    const capR = this.addMesh(g, capGeo, this.stumpTopMat, obs.x + obs.w - 3.5, r * 0.92, oz, false, true);
    capR.rotation.y = Math.PI / 2;

    // Flat hewn wooden top bench plank (exact walkable height = h!)
    this.addBox(g, obs.w - 4, 8.5, obs.h * 0.84, this.cedarDeckMat, ox, h - 4.25, oz, 2.2);

    // Moss pads & tiny mushrooms along the shady sides
    const mossGeo = this.track(new THREE.SphereGeometry(11, 8, 6));
    for (const [mx, mz] of [
      [-obs.w * 0.28, -obs.h * 0.42],
      [obs.w * 0.22, obs.h * 0.44],
    ]) {
      const m = this.addMesh(g, mossGeo, this.mossMat, ox + mx, 5, oz + mz, false, true);
      m.scale.set(1.5, 0.42, 0.9);
    }
    this.addMushroomCluster(g, obs.x + 18, obs.y + obs.h + 4, 0.9);
    this.root.add(g);
  }

  /** Sculpted mossy park boulder + warm glowing wooden forest lantern post (unmistakable hard cover!). */
  private buildParkBoulderLantern(obs: RectObstacle): void {
    const g = new THREE.Group();
    const ox = obs.x + obs.w * 0.5;
    const oz = obs.y + obs.h * 0.5;
    const r = Math.min(obs.w, obs.h) * 0.48;

    // Layered natural granite boulders
    const mainGeo = this.track(new THREE.DodecahedronGeometry(r, 1));
    const main = this.addMesh(g, mainGeo, this.stoneMat, ox, r * 0.68, oz);
    main.scale.set(1.12, 0.85, 1.0);
    main.rotation.set(0.25, 0.6, 0.15);

    const subGeo = this.track(new THREE.DodecahedronGeometry(r * 0.62, 0));
    const sub = this.addMesh(g, subGeo, this.stoneMat, ox + r * 0.52, r * 0.44, oz + r * 0.32);
    sub.scale.set(1.1, 0.78, 0.95);

    // Velvety moss cushion on top of the boulder
    const mossCap = this.addMesh(
      g,
      this.track(new THREE.SphereGeometry(r * 0.68, 10, 8)),
      this.mossMat,
      ox - 3,
      r * 1.12,
      oz - 2,
      false,
      true
    );
    mossCap.scale.set(1.1, 0.34, 0.95);

    // Charming tall carved timber trail-lantern post rising cleanly from the rocks (signals non-jumpable!)
    const postH = 92;
    this.addMesh(
      g,
      this.track(new THREE.CylinderGeometry(4.5, 6.2, postH, 8)),
      this.darkTimberMat,
      ox,
      postH * 0.5 + 8,
      oz
    );
    // Cross-arm & hanging warm amber lantern
    this.addBox(g, 24, 5, 5, this.darkTimberMat, ox + 7, postH + 4, oz, 1);
    this.lantern(g, ox + 15, postH - 11, oz, 1.55);

    this.root.add(g);
    this.occlusionFader.addBox(g, obs, postH + 14);
  }

  /** Rustic split-rail woodland timber fencing along the North & upper side perimeters. */
  private buildParkFences(w: number, h: number): void {
    const g = new THREE.Group();
    const openY = h * TREEHOUSE_WALL_FRACTION;
    const postGeo = this.track(new THREE.CylinderGeometry(4.6, 5.6, 46, 8));

    // North rustic timber rail fence (behind the arena wall line)
    const northPosts = Math.ceil(w / 110);
    for (let i = 0; i <= northPosts; i++) {
      const px = 22 + (i / northPosts) * (w - 44);
      this.addMesh(g, postGeo, this.darkTimberMat, px, 23, 18);
    }
    this.addBox(g, w - 36, 5.5, 6, this.cedarDeckMat, w * 0.5, 34, 18, 1.5);
    this.addBox(g, w - 36, 5.5, 6, this.cedarDeckMat, w * 0.5, 19, 18, 1.5);

    // Upper left & right side timber rail fences terminating cleanly at the dashed park boundary
    for (const sideX of [18, w - 18]) {
      const sidePosts = Math.max(3, Math.round(openY / 92));
      for (let i = 0; i <= sidePosts; i++) {
        const pz = 22 + (i / sidePosts) * (openY - 22);
        this.addMesh(g, postGeo, this.darkTimberMat, sideX, 23, pz);
      }
      const railLen = openY - 20;
      this.addBox(g, 6, 5.5, railLen, this.cedarDeckMat, sideX, 34, 20 + railLen * 0.5, 1.5);
      this.addBox(g, 6, 5.5, railLen, this.cedarDeckMat, sideX, 19, 20 + railLen * 0.5, 1.5);

      // Cute wooden park trailhead end-post cap where the dashed boundary begins!
      this.addBox(g, 16, 14, 16, this.warmCabinMat, sideX, 49, openY, 2);
      this.addBox(g, 19, 4.5, 19, this.darkTimberMat, sideX, 57, openY, 1);
    }

    this.root.add(g);
  }

  /** Layered stylized pine & oak forest ring outside the park boundary for rich widescreen depth. */
  private buildSurroundingForest(w: number, h: number, shadow: THREE.Texture): void {
    const g = new THREE.Group();
    const rand = mulberry32(5519);

    // The distant canopy meshes don't cast real-time shadows. Draw their
    // broad shade and the tighter shadow at the roots in one instanced pass.
    const pads: THREE.Matrix4[] = [];
    const shade = (x: number, z: number, scale: number) => {
      pads.push(new THREE.Matrix4().makeScale(92 * scale, 1, 80 * scale).setPosition(x, .1, z));
      pads.push(new THREE.Matrix4().makeScale(215 * scale, 1, 154 * scale)
        .setPosition(x + 41 * scale, .1, z - 14 * scale));
    };
    const addPineTree = (x: number, z: number, scale: number) => {
      shade(x, z, scale);
      const tree = this.assets.place(g, 'Pine', x, 0, z, scale, scale, scale);
      tree.rotation.y = x * .4;
      this.swayNodes.push({
        obj: tree,
        baseRotX: 0,
        baseRotZ: 0,
        amp: 0.018,
        speed: 1.1 + rand() * 0.5,
        phase: rand() * Math.PI * 2,
      });
    };

    const addOakTree = (x: number, z: number, scale: number) => {
      shade(x, z, scale);
      const tree = new THREE.Group();
      tree.position.set(x, 0, z);
      const trunkH = 62 * scale;
      this.addMesh(
        tree,
        this.track(new THREE.CylinderGeometry(8 * scale, 13 * scale, trunkH, 8)),
        this.barkMat,
        0,
        trunkH * 0.5,
        0
      );
      const mats = [this.foliageBrightMat, this.foliageMidMat, this.foliageDeepMat];
      const blobs: [number, number, number, number][] = [
        [0, trunkH + 28 * scale, 0, 42 * scale],
        [-24 * scale, trunkH + 14 * scale, 8 * scale, 30 * scale],
        [26 * scale, trunkH + 16 * scale, -6 * scale, 32 * scale],
        [4 * scale, trunkH + 44 * scale, -8 * scale, 28 * scale],
      ];
      blobs.forEach(([bx, by, bz, br], idx) => {
        this.crown(tree, mats[idx % mats.length], br, x * .03 + idx * 5, bx, by, bz, true);
      });
      g.add(tree);
      this.swayNodes.push({
        obj: tree,
        baseRotX: 0,
        baseRotZ: 0,
        amp: 0.02,
        speed: 1.2 + rand() * 0.45,
        phase: rand() * Math.PI * 2,
      });
    };

    // North woodland backdrop ridge (well behind y = -110 so zero interference with treehouses!)
    const northCols = Math.ceil((w + 700) / 116);
    for (let i = 0; i <= northCols; i++) {
      const tx = -350 + (i / northCols) * (w + 700) + (rand() - 0.5) * 40;
      const tz = -125 - rand() * 115;
      const sc = 0.92 + rand() * 0.72;
      if (rand() < .48) addPineTree(tx, tz, sc);
      else addOakTree(tx, tz, sc);
    }

    // West & East forest wings (clear outside the runoff strip x < -145 and x > w + 145)
    const sideRows = Math.ceil((h + 240) / 185);
    for (let r = 0; r <= sideRows; r++) {
      const tz = -40 + (r / sideRows) * (h + 140) + (rand() - 0.5) * 34;
      for (const side of [-1, 1]) {
        const tx = side < 0 ? -168 - rand() * 140 : w + 168 + rand() * 140;
        const sc = 0.85 + rand() * 0.4;
        if ((r + (side > 0 ? 1 : 0)) % 2 === 0) addOakTree(tx, tz, sc);
        else addPineTree(tx, tz, sc);
      }
    }

    // Low flowering forest bushes hugging the outer fence wings
    for (const side of [-1, 1]) {
      for (let b = 0; b < 4; b++) {
        const bx = side < 0 ? -96 - (b % 2) * 34 : w + 96 + (b % 2) * 34;
        const bz = 140 + b * (h * 0.22);
        const mat = b % 2 === 0 ? this.foliageMidMat : this.foliageBrightMat;
        const bush = this.crown(g, mat, 26 + (b % 2) * 8, bx + bz, bx, 16, bz, true);
        bush.scale.multiply(new THREE.Vector3(1.2, .78, 1.1));
        shade(bx, bz, .78);
      }
    }

    const shadeMesh = this.track(new THREE.InstancedMesh(
      this.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)),
      this.track(new THREE.MeshBasicMaterial({ map: shadow, transparent: true, depthWrite: false, opacity: .8 })),
      pads.length,
    ));
    pads.forEach((matrix, i) => shadeMesh.setMatrixAt(i, matrix));
    g.add(shadeMesh);
    this.root.add(g);
  }

  /** Cute little spotted red-cap & cream woodland mushroom clusters. */
  private addMushroomCluster(parent: THREE.Object3D, x: number, z: number, scale = 1): void {
    const stemMat = this.track(new THREE.MeshStandardMaterial({ color: 0xf7eed6, roughness: 0.75 }));
    const capRed = this.track(new THREE.MeshStandardMaterial({ color: 0xd9563c, roughness: 0.55 }));
    const capCream = this.track(new THREE.MeshStandardMaterial({ color: 0xe6ad66, roughness: 0.6 }));

    const specs: [number, number, number, boolean][] = [
      [0, 0, 5.2 * scale, true],
      [6.5 * scale, 3.2 * scale, 3.6 * scale, false],
      [-5.2 * scale, 4.4 * scale, 3.1 * scale, true],
    ];
    for (const [dx, dz, rad, isRed] of specs) {
      this.addMesh(
        parent,
        this.track(new THREE.CylinderGeometry(rad * 0.34, rad * 0.44, rad * 1.15, 7)),
        stemMat,
        x + dx,
        rad * 0.55,
        z + dz,
        false,
        true
      );
      const cap = this.addMesh(
        parent,
        this.track(new THREE.SphereGeometry(rad, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.58)),
        isRed ? capRed : capCream,
        x + dx,
        rad * 1.05,
        z + dz,
        false,
        true
      );
      cap.scale.set(1.05, 0.75, 1.05);
    }
  }

  /** Subtle meadow corner mushrooms & ferns tucked cleanly near the outer edges. */
  private buildParkGroundAccents(w: number, h: number): void {
    const g = new THREE.Group();
    const spots: [number, number][] = [
      [62, 92],
      [w - 62, 92],
      [58, h * 0.34],
      [w - 58, h * 0.34],
      [56, h - 56],
      [w - 56, h - 56],
    ];
    for (const [sx, sz] of spots) {
      this.addMushroomCluster(g, sx, sz, 1.05);
    }
    this.root.add(g);
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    this.sunLight.castShadow = enabled;
    this.sunLight.shadow.mapSize.set(mapSize, mapSize);
  }

  public update(time: number, engine?: GameEngine): void {
    for (const s of this.swayNodes) {
      s.obj.rotation.z = s.baseRotZ + Math.sin(time * s.speed + s.phase) * s.amp;
      s.obj.rotation.x = s.baseRotX + Math.cos(time * s.speed * 0.78 + s.phase) * s.amp * 0.6;
    }
    const glow = 1.15 + 0.25 * Math.sin(time * 2.4);
    for (const bm of this.bulbMats) {
      bm.emissiveIntensity = glow;
    }

    if (engine) this.effects?.update(engine, time);
    this.occlusionFader.update(engine);
  }

  public dispose(): void {
    this.disposed = true;
    this.effects?.dispose();
    this.occlusionFader.dispose();
    this.assets.dispose();
    this.root.removeFromParent();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }
}
