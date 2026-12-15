import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { GameEngine } from '../engine';
import {
  TREEHOUSE,
  seesawMaxTiltRad,
  type SeesawEntity,
  type TreehouseBridgeConfig,
} from '../treehouse';
import type { TreatStickEntity } from '../types';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

interface SeesawRig {
  id: string;
  root: THREE.Group;
  plankPivot: THREE.Group;
  launchGroundRing: THREE.Mesh;
  launchGroundRingMat: THREE.MeshBasicMaterial;
  hammerBeaconGroup: THREE.Group;
  hammerBeaconMat: THREE.MeshBasicMaterial;
  hammerUpperRing: THREE.Mesh;
  hammerUpperRingMat: THREE.MeshBasicMaterial;
  hammerDropShadow: THREE.Mesh;
  hammerDropShadowMat: THREE.MeshBasicMaterial;
  launchDropShadow: THREE.Mesh;
  launchDropShadowMat: THREE.MeshBasicMaterial;
  slamWaveLaunch: THREE.Mesh;
  slamWaveLaunchMat: THREE.MeshBasicMaterial;
  slamWaveHammer: THREE.Mesh;
  slamWaveHammerMat: THREE.MeshBasicMaterial;
}

interface BridgePlankSlot {
  mesh: THREE.Mesh;
  u: number;
  baseY: number;
  baseRotZ: number;
  curDip: number;
  curRoll: number;
}

interface BridgeRig {
  cfg: TreehouseBridgeConfig;
  root: THREE.Group;
  planks: BridgePlankSlot[];
  farRail: THREE.Mesh;
  nearRail: THREE.Mesh;
  bulbs: Array<{ mesh: THREE.Mesh; u: number; baseY: number }>;
  bulbMat: THREE.MeshStandardMaterial;
  vineStrands: Array<{ mesh: THREE.Object3D; baseRotZ: number; phase: number }>;
  fadeMats: THREE.Material[];
  fadeAlpha: number;
}

interface CatGrassRig {
  root: THREE.Group;
  clump: THREE.Group;
  blades: Array<{
    mesh: THREE.Mesh;
    baseTilt: number;
    phase: number;
    heightScale: number;
  }>;
  glowRingMat: THREE.MeshBasicMaterial;
  shadow: THREE.Mesh;
}

interface DriftingLeaf {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  phase: number;
  fallSpeed: number;
  swayAmp: number;
  spinSpeed: number;
  yOffset: number;
}

function makeSeesawPlankTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 192;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  // Rich warm oiled-oak plank base
  g.fillStyle = '#cf8f4e';
  g.fillRect(0, 0, W, H);

  // Flowing wood grain & subtle board seams
  for (let i = 0; i < 36; i++) {
    const y = (i / 36) * H;
    g.strokeStyle = i % 3 === 0 ? '#f4d39c' : '#804c21';
    g.globalAlpha = 0.14;
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(W * 0.35, y + Math.sin(i) * 5, W * 0.65, y - Math.cos(i) * 5, W, y);
    g.stroke();
  }
  g.globalAlpha = 1;

  // Dark bevel borders along top & bottom edges of the plank
  g.fillStyle = '#6f3e19';
  g.fillRect(0, 0, W, 11);
  g.fillRect(0, H - 11, W, 11);

  // Center iron fulcrum collar stripe
  g.fillStyle = '#3c4047';
  g.fillRect(W * 0.5 - 16, 0, 32, H);
  g.fillStyle = '#9aa3ad';
  for (const by of [28, H - 28]) {
    g.beginPath();
    g.arc(W * 0.5, by, 5.5, 0, Math.PI * 2);
    g.fill();
  }

  // LEFT SIDE (local -X = Hammer End / 重锤端): bold amber-coral concentric target bullseye!
  const hx = W * 0.16;
  const cy = H * 0.5;
  g.fillStyle = 'rgba(255, 112, 67, 0.25)';
  g.beginPath();
  g.arc(hx, cy, 62, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = '#ff6d43';
  g.lineWidth = 10;
  g.beginPath();
  g.arc(hx, cy, 52, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = '#fff3c4';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(hx, cy, 31, 0, Math.PI * 2);
  g.stroke();

  g.fillStyle = '#ff6d43';
  g.beginPath();
  g.arc(hx, cy, 13, 0, Math.PI * 2);
  g.fill();

  // RIGHT SIDE (local +X = Launch End / 起飞端): bright mint-gold launch pad + paw + upward chevrons!
  const lx = W * 0.84;
  g.fillStyle = 'rgba(126, 245, 168, 0.26)';
  g.beginPath();
  g.arc(lx, cy, 62, 0, Math.PI * 2);
  g.fill();

  g.strokeStyle = '#79f0a4';
  g.lineWidth = 9;
  g.beginPath();
  g.arc(lx, cy, 52, 0, Math.PI * 2);
  g.stroke();

  // Cute glowing cat paw print in the center of the launch pad
  g.fillStyle = '#fff9d6';
  g.beginPath();
  g.ellipse(lx - 4, cy + 6, 17, 14, 0, 0, Math.PI * 2);
  g.fill();
  for (const [tx, ty] of [
    [-20, -14],
    [-8, -22],
    [6, -22],
    [18, -14],
  ]) {
    g.beginPath();
    g.arc(lx + tx, cy + ty, 6.2, 0, Math.PI * 2);
    g.fill();
  }

  // Forward launch chevron arrows near the outer launch tip
  g.strokeStyle = '#ffe878';
  g.lineWidth = 6.5;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const cxOff of [-12, 6]) {
    g.beginPath();
    g.moveTo(lx + 24 + cxOff, cy - 22);
    g.lineTo(lx + 38 + cxOff, cy);
    g.lineTo(lx + 24 + cxOff, cy + 22);
    g.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeFoldedGrassBladeGeometry(): THREE.BufferGeometry {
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

/**
 * Dynamic 3D VFX & Interactive Mechanisms for Treehouse Park:
 * - Twin Giant Seesaws with realistic spring-damper tilt, painted end markings, waiting-rider beacons & slam rings
 * - Suspended Tree-to-Tree Rope/Plank Bridges with live plank-sag sway when cats run across
 * - 20-blade V-folded swaying 3D Cat Grass tufts replacing treat sticks
 * - Gently drifting sunlit forest leaves
 */
export class TreehouseEffects3D {
  public readonly root = new THREE.Group();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly shadowTex: THREE.Texture;

  private readonly seesawRigs: SeesawRig[] = [];
  private readonly bridgeRigs: BridgeRig[] = [];
  private readonly grassRigs: CatGrassRig[] = [];
  private readonly leaves: DriftingLeaf[] = [];

  private builtArenaKey = '';

  // Shared materials & geometries
  private readonly barkMat: THREE.MeshStandardMaterial;
  private readonly timberDarkMat: THREE.MeshStandardMaterial;
  private readonly ironMat: THREE.MeshStandardMaterial;
  private readonly ropeMat: THREE.MeshStandardMaterial;
  private readonly plankTexMat: THREE.MeshStandardMaterial;
  private readonly bridgePlankMats: THREE.MeshStandardMaterial[];

  // Cat Grass shared assets
  private readonly bladeGeo: THREE.BufferGeometry;
  private readonly bladeMats: THREE.MeshStandardMaterial[];
  private readonly soilGeo: THREE.BufferGeometry;
  private readonly soilMat: THREE.MeshStandardMaterial;
  private readonly cloverGeo: THREE.BufferGeometry;
  private readonly cloverMat: THREE.MeshStandardMaterial;
  private readonly grassRingGeo: THREE.RingGeometry;
  private readonly shadowGeo: THREE.PlaneGeometry;

  constructor(shadowTex: THREE.Texture) {
    this.shadowTex = shadowTex;

    this.barkMat = this.track(new THREE.MeshStandardMaterial({ color: 0x5d3d26, roughness: 0.92 }));
    this.timberDarkMat = this.track(new THREE.MeshStandardMaterial({ color: 0x764725, roughness: 0.78 }));
    this.ironMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x353941, roughness: 0.42, metalness: 0.68 })
    );
    this.ropeMat = this.track(new THREE.MeshStandardMaterial({ color: 0xcfa96e, roughness: 0.92 }));

    const plankTex = this.track(makeSeesawPlankTexture());
    this.plankTexMat = this.track(new THREE.MeshStandardMaterial({ map: plankTex, roughness: 0.64 }));

    this.bridgePlankMats = [0xc98b4e, 0xbc7d42, 0xd49759, 0xb2733a].map((col) =>
      this.track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.76 }))
    );

    // Cat Grass shared botanical assets
    this.bladeGeo = this.track(makeFoldedGrassBladeGeometry());
    this.bladeMats = [0x47ab3e, 0x61c44b, 0x79d959].map((col) =>
      this.track(
        new THREE.MeshStandardMaterial({
          color: col,
          roughness: 0.68,
          side: THREE.DoubleSide,
        })
      )
    );
    this.soilGeo = this.track(new THREE.SphereGeometry(14.5, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52));
    this.soilMat = this.track(new THREE.MeshStandardMaterial({ color: 0x62432b, roughness: 0.96 }));
    this.cloverGeo = this.track(new THREE.CircleGeometry(2.8, 7).rotateX(-Math.PI / 2));
    this.cloverMat = this.track(new THREE.MeshStandardMaterial({ color: 0x4b943a, roughness: 0.85 }));
    this.grassRingGeo = this.track(new THREE.RingGeometry(16, 20.5, 32).rotateX(-Math.PI / 2));
    this.shadowGeo = this.track(new THREE.PlaneGeometry(36, 36).rotateX(-Math.PI / 2));
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private rebuildForArena(engine: GameEngine): void {
    const key = `${engine.arena.id}:${engine.arena.size}`;
    if (this.builtArenaKey === key) return;
    this.builtArenaKey = key;

    // Clear previous arena rigs
    for (const r of this.seesawRigs) this.root.remove(r.root);
    this.seesawRigs.length = 0;
    for (const b of this.bridgeRigs) this.root.remove(b.root);
    this.bridgeRigs.length = 0;
    for (const l of this.leaves) this.root.remove(l.mesh);
    this.leaves.length = 0;

    const th = engine.arena.treehouse;
    if (!th) return;

    // 1. Build Giant Seesaw 3D Rigs
    for (const s of engine.seesaws) {
      this.seesawRigs.push(this.buildSeesawRig(s));
    }

    // 2. Build Perimeter Tree-to-Tree Sky Bridges
    const arenaCx = engine.arena.width * 0.5;
    for (const br of th.bridges) {
      this.bridgeRigs.push(this.buildBridgeRig(br, arenaCx));
    }

    // 3. Build 34 Gently Drifting Sunlit Forest Leaves
    const leafGeo = this.track(new THREE.OctahedronGeometry(4.2, 0));
    leafGeo.scale(1.35, 0.25, 0.8);
    const leafColors = [0x9be062, 0xc9e864, 0xf2cd5c, 0x73c44b];
    const leafMats = leafColors.map((col) =>
      this.track(
        new THREE.MeshStandardMaterial({
          color: col,
          roughness: 0.65,
          transparent: true,
          opacity: 0.86,
        })
      )
    );
    const count = engine.arena.size === 'medium' ? 42 : 30;
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(leafGeo, leafMats[i % leafMats.length]);
      m.castShadow = false;
      this.root.add(m);
      this.leaves.push({
        mesh: m,
        baseX: 60 + ((i * 197.3) % Math.max(200, engine.arena.width - 120)),
        baseZ: 70 + ((i * 139.7) % Math.max(200, engine.arena.height - 140)),
        phase: i * 1.43,
        fallSpeed: 18 + (i % 5) * 4.5,
        swayAmp: 18 + (i % 4) * 7,
        spinSpeed: 1.4 + (i % 3) * 0.7,
        yOffset: (i * 47) % 210,
      });
    }
  }

  private buildSeesawRig(s: SeesawEntity): SeesawRig {
    const sc = s.config;
    const root = new THREE.Group();
    root.position.set(sc.pivot.x, 0, sc.pivot.y);
    // Align local +X along sc.angle (from Hammer End -> Launch End)
    root.rotation.y = -sc.angle;

    // Ground soft shadow beneath fulcrum & plank
    const shadow = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(sc.armLength * 2 + 84, sc.plankHalfWidth * 3.4).rotateX(-Math.PI / 2)),
      this.track(
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.34, depthWrite: false })
      )
    );
    shadow.position.y = 0.55;
    root.add(shadow);

    // 1. Sturdy Fulcrum Log & Carved Timber Cradle A-Frame (matches TREEHOUSE.seesawPivotY exactly!)
    const pivotY = TREEHOUSE.seesawPivotY;
    const logGeo = this.track(new THREE.CylinderGeometry(15, 16.5, sc.plankHalfWidth * 2 + 24, 14));
    logGeo.rotateX(Math.PI / 2);
    const fulcrumLog = new THREE.Mesh(logGeo, this.barkMat);
    fulcrumLog.position.set(0, 15.5, 0);
    fulcrumLog.castShadow = fulcrumLog.receiveShadow = true;
    root.add(fulcrumLog);

    // Twin notched timber upright cheeks + iron axle pin
    for (const sz of [-1, 1]) {
      const zOff = sz * (sc.plankHalfWidth + 6.5);
      const cheek = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(22, pivotY + 2, 9, 2, 2)),
        this.timberDarkMat
      );
      cheek.position.set(0, (pivotY + 2) * 0.5, zOff);
      cheek.castShadow = cheek.receiveShadow = true;
      root.add(cheek);

      const bracket = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(5.5, 5.5, 11.5, 10).rotateX(Math.PI / 2)),
        this.ironMat
      );
      bracket.position.set(0, pivotY, zOff);
      root.add(bracket);
    }

    // Low wooden log stop-cushion resting on the ground under the Launch End (cleanly below plank underside!)
    const restBlock = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(24, 4.4, sc.plankHalfWidth * 1.7, 2, 1.8)),
      this.barkMat
    );
    restBlock.position.set(sc.armLength, 2.2, 0);
    restBlock.receiveShadow = true;
    root.add(restBlock);

    // Dynamic end-pad shadows that scale & tighten smoothly as each end rises/falls!
    const endShadowGeo = this.track(new THREE.PlaneGeometry(76, 58).rotateX(-Math.PI / 2));
    const hammerDropShadowMat = this.track(
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.42, depthWrite: false })
    );
    const hammerDropShadow = new THREE.Mesh(endShadowGeo, hammerDropShadowMat);
    hammerDropShadow.position.set(-sc.armLength, 0.75, 0);
    root.add(hammerDropShadow);

    const launchDropShadowMat = this.track(
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.48, depthWrite: false })
    );
    const launchDropShadow = new THREE.Mesh(endShadowGeo, launchDropShadowMat);
    launchDropShadow.position.set(sc.armLength, 0.75, 0);
    root.add(launchDropShadow);

    // 2. Pivoting Chunky Oak Seesaw Plank (exact length & thickness synced with TREEHOUSE physics constants!)
    const plankPivot = new THREE.Group();
    plankPivot.position.set(0, pivotY, 0);

    const plankLen = sc.armLength * 2 + 48;
    const plankW = sc.plankHalfWidth * 2;
    const plankThick = TREEHOUSE.seesawPlankHalfThick * 2;
    const plankMesh = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(plankLen, plankThick, plankW, 2, 1.8)),
      this.plankTexMat
    );
    plankMesh.castShadow = plankMesh.receiveShadow = true;
    plankPivot.add(plankMesh);

    // Forged iron center saddle bracket clamping the plank onto the axle
    const saddle = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(22, plankThick + 3.5, plankW + 5, 2, 1.4)),
      this.ironMat
    );
    saddle.position.y = -0.8;
    plankPivot.add(saddle);

    // Cute low wooden safety end-bumper lips on Launch & Hammer tips (gives crisp silhouette)
    const tipLipGeo = this.track(new RoundedBoxGeometry(5.5, 3.6, plankW - 4, 2, 1.0));
    const lipLaunch = new THREE.Mesh(tipLipGeo, this.timberDarkMat);
    lipLaunch.position.set(plankLen * 0.5 - 2.75, plankThick * 0.5 + 0.8, 0);
    plankPivot.add(lipLaunch);

    const lipHammer = new THREE.Mesh(tipLipGeo, this.timberDarkMat);
    lipHammer.position.set(-plankLen * 0.5 + 2.75, plankThick * 0.5 + 0.8, 0);
    plankPivot.add(lipHammer);

    root.add(plankPivot);

    // 3. Interactive Ground Halo under Launch End (+armLength)
    const launchGroundRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0x7ef5a8,
        transparent: true,
        opacity: 0.44,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const launchGroundRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(sc.padRadius - 6, sc.padRadius + 1, 32).rotateX(-Math.PI / 2)),
      launchGroundRingMat
    );
    launchGroundRing.position.set(sc.armLength, 1.1, 0);
    root.add(launchGroundRing);

    // 4. Waiting-Rider Beacon over Hammer End (-armLength): lights up when a teammate waits on Launch End!
    const hammerBeaconGroup = new THREE.Group();
    hammerBeaconGroup.position.set(-sc.armLength, 1.2, 0);

    const hammerBeaconMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xff9f43,
        transparent: true,
        opacity: 0.3,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const hammerBaseRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(sc.padRadius - 6, sc.padRadius + 2, 32).rotateX(-Math.PI / 2)),
      hammerBeaconMat
    );
    hammerBeaconGroup.add(hammerBaseRing);

    const hammerUpperRingMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe46b,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const hammerUpperRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(sc.padRadius * 0.52, sc.padRadius * 0.72, 28).rotateX(-Math.PI / 2)),
      hammerUpperRingMat
    );
    hammerUpperRing.position.y = 48;
    hammerBeaconGroup.add(hammerUpperRing);

    root.add(hammerBeaconGroup);

    // 5. Expanding Slam Shockwave Rings at both ends
    const waveGeo = this.track(new THREE.RingGeometry(18, 28, 32).rotateX(-Math.PI / 2));
    const slamWaveLaunchMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe878,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const slamWaveLaunch = new THREE.Mesh(waveGeo, slamWaveLaunchMat);
    slamWaveLaunch.position.set(sc.armLength, 3, 0);
    slamWaveLaunch.visible = false;
    root.add(slamWaveLaunch);

    const slamWaveHammerMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffa654,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
      })
    );
    const slamWaveHammer = new THREE.Mesh(waveGeo, slamWaveHammerMat);
    slamWaveHammer.position.set(-sc.armLength, 3, 0);
    slamWaveHammer.visible = false;
    root.add(slamWaveHammer);

    this.root.add(root);
    return {
      id: s.id,
      root,
      plankPivot,
      launchGroundRing,
      launchGroundRingMat,
      hammerBeaconGroup,
      hammerBeaconMat,
      hammerUpperRing,
      hammerUpperRingMat,
      hammerDropShadow,
      hammerDropShadowMat,
      launchDropShadow,
      launchDropShadowMat,
      slamWaveLaunch,
      slamWaveLaunchMat,
      slamWaveHammer,
      slamWaveHammerMat,
    };
  }

  /**
   * Builds a diagonal suspended Tree-to-Tree Sky Bridge in its own rotated local frame!
   * Supports TWO rich architectural styles:
   *  - 'rope' (NW & NE): Classic catenary hemp-rope suspension bridge with festive pennants & amber fairy bulbs!
   *  - 'vine' (SW & SE): Graceful arched dark-timber truss skywalk draped with swaying emerald ivy & wildflower buds!
   * Both feature individual live-sagging cedar slats, sleek low near-side handrails, AND smooth
   * camera-occlusion auto-fade whenever a ground cat walks underneath or behind the bridge!
   */
  private buildBridgeRig(cfg: TreehouseBridgeConfig, arenaCx: number): BridgeRig {
    const root = new THREE.Group();
    root.position.set(cfg.cx, cfg.z, cfg.cy);
    root.rotation.y = -cfg.angle;

    const halfW = cfg.width * 0.5;
    // Pick which local Z edge is the OUTER/NORTH ornamental side (taller rails, lanterns, fairy lights)
    // vs INNER/SOUTH sightline side (sleek low rail facing the central meadow or camera)!
    let southSign: number;
    if (Math.abs(Math.cos(cfg.angle)) >= 0.25) {
      // Horizontal / diagonal bridge: local edge facing +Y_world (South) gets the sleek low rail
      southSign = Math.cos(cfg.angle) >= 0 ? 1 : -1;
    } else {
      // Vertical perimeter bridge (angle ~ ±PI/2): local edge facing INWARD toward arena center gets the sleek low rail!
      // With angle = +PI/2 (rotation.y = -PI/2), local +Z points -X_world (West).
      const localPlusZPointsWest = Math.sin(cfg.angle) >= 0;
      const isWestEdge = cfg.cx < arenaCx;
      const outerIsPlusZ = isWestEdge ? localPlusZPointsWest : !localPlusZPointsWest;
      southSign = outerIsPlusZ ? -1 : 1;
    }
    const farZ = -southSign * (halfW - 3);
    const nearZ = southSign * (halfW - 3);

    // Dedicated fadeable material clones for this bridge so each span fades independently when a ground cat walks behind it!
    const fadeMats: THREE.Material[] = [];
    const makeFade = <T extends THREE.Material>(src: T): T => {
      const m = src.clone();
      m.transparent = true;
      m.opacity = 1;
      this.track(m);
      fadeMats.push(m);
      return m;
    };

    const plankMats = this.bridgePlankMats.map((m) => makeFade(m));
    const timberMat = makeFade(this.timberDarkMat);
    const ropeMat = makeFade(this.ropeMat);
    const ironMat = makeFade(this.ironMat);
    const bulbMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xfff2bd,
        emissive: 0xffb94a,
        emissiveIntensity: 1.25,
        roughness: 0.2,
        transparent: true,
        opacity: 1,
      })
    );
    fadeMats.push(bulbMat);

    // 1. Individual weathered cedar bridge tread planks (inset cleanly so posts kiss deck rims with zero Z-fighting!)
    const visualLen = Math.max(36, cfg.length - 12);
    const visHalfLen = visualLen * 0.5;
    const plankCount = Math.max(12, Math.round(visualLen / 14.5));
    const stepX = visualLen / plankCount;
    const plankW = stepX - 2.4;
    const plankGeo = this.track(new RoundedBoxGeometry(plankW, 4.8, cfg.width - 4, 2, 1.2));

    const planks: BridgePlankSlot[] = [];
    for (let i = 0; i < plankCount; i++) {
      const u = (i + 0.5) / plankCount;
      const lx = -visHalfLen + u * visualLen;
      const bow = cfg.style === 'rope' ? -Math.sin(u * Math.PI) * 2.4 : Math.sin(u * Math.PI) * 1.6;
      const baseY = -2.85 + bow;
      const mesh = new THREE.Mesh(plankGeo, plankMats[i % plankMats.length]);
      mesh.position.set(lx, baseY, 0);
      const baseRotZ = ((i % 3) - 1) * 0.013;
      mesh.rotation.z = baseRotZ;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      planks.push({ mesh, u, baseY, baseRotZ, curDip: 0, curRoll: 0 });
    }

    // 2. Bridgehead Anchor Posts + Warm Lantern Caps positioned cleanly at each deck entrance!
    const postGeo = this.track(new THREE.CylinderGeometry(4.0, 4.6, 30, 8));
    const ropeRingGeo = this.track(new THREE.TorusGeometry(5.0, 1.35, 6, 14).rotateX(Math.PI / 2));
    const capLanternGeo = this.track(new THREE.BoxGeometry(7.2, 8.2, 7.2));
    const capHatGeo = this.track(new THREE.ConeGeometry(6.6, 5.2, 4));
    for (const endX of [-visHalfLen + 2, visHalfLen - 2]) {
      for (const [pz, postH, hasLantern] of [
        [farZ, cfg.style === 'rope' ? 28 : 24, true],
        [nearZ, cfg.style === 'rope' ? 16 : 14, false],
      ] as const) {
        const post = new THREE.Mesh(postGeo, timberMat);
        post.scale.y = postH / 30;
        post.position.set(endX, postH * 0.5 - 3, pz);
        post.castShadow = true;
        root.add(post);

        if (cfg.style === 'rope') {
          const knot = new THREE.Mesh(ropeRingGeo, ropeMat);
          knot.position.set(endX, postH - 7, pz);
          root.add(knot);
        }
        if (hasLantern) {
          const lnt = new THREE.Mesh(capLanternGeo, bulbMat);
          lnt.position.set(endX, postH + 1.5, pz);
          root.add(lnt);
          const hat = new THREE.Mesh(capHatGeo, ironMat);
          hat.position.set(endX, postH + 7.5, pz);
          root.add(hat);
        }
      }
    }

    const makeSpanTube = (
      zPos: number,
      endY: number,
      midOffset: number,
      rad: number,
      mat: THREE.Material
    ): THREE.Mesh => {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 16; k++) {
        const u = k / 16;
        const x = -visHalfLen + u * visualLen;
        const y = endY + Math.sin(u * Math.PI) * midOffset;
        pts.push(new THREE.Vector3(x, y, zPos));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const geo = this.track(new THREE.TubeGeometry(curve, 22, rad, 7, false));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      root.add(mesh);
      return mesh;
    };

    const bulbs: BridgeRig['bulbs'] = [];
    const vineStrands: BridgeRig['vineStrands'] = [];
    const bulbGeo = this.track(new THREE.SphereGeometry(2.7, 8, 6));
    let farRail: THREE.Mesh;
    let nearRail: THREE.Mesh;

    if (cfg.style === 'rope') {
      // --- STYLE A: Classic Woodland Catenary Hemp Suspension Bridge (NW & NE Spans) ---
      makeSpanTube(farZ + southSign * 4, -5.0, -5.2, 2.3, ropeMat);
      makeSpanTube(nearZ - southSign * 4, -5.0, -5.2, 2.3, ropeMat);

      farRail = makeSpanTube(farZ, 22, -9.8, 2.2, ropeMat);
      nearRail = makeSpanTube(nearZ, 11, -5.0, 1.5, ropeMat);

      // Vertical hemp rope lashings on both sides
      const lashCount = Math.max(6, Math.round(visualLen / 36));
      for (let i = 1; i < lashCount; i++) {
        const u = i / lashCount;
        const lx = -visHalfLen + u * visualLen;
        const botY = -2.2 - Math.sin(u * Math.PI) * 2.4;

        const topFar = 22 - Math.sin(u * Math.PI) * 9.8;
        const hF = Math.max(6, topFar - botY);
        const lashF = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.1, 1.1, hF, 6)), ropeMat);
        lashF.position.set(lx, botY + hF * 0.5, farZ);
        root.add(lashF);

        const topNear = 11 - Math.sin(u * Math.PI) * 5.0;
        const hN = Math.max(4, topNear - botY);
        const lashN = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.85, 0.85, hN, 5)), ropeMat);
        lashN.position.set(lx, botY + hN * 0.5, nearZ);
        root.add(lashN);
      }

      // Warm amber fairy bulbs + festive colorful pennants strung along the far suspension cable!
      const pennantColors = [0xf26b5b, 0xffd166, 0x67c9a8, 0xff9f5a, 0x8cc9f5];
      const flagGeo = this.track(new THREE.ConeGeometry(4.0, 8.2, 3));
      flagGeo.rotateX(Math.PI);
      const count = 6;
      for (let i = 1; i <= count; i++) {
        const u = i / (count + 1);
        const bx = -visHalfLen + u * visualLen;
        const cableY = 22 - Math.sin(u * Math.PI) * 9.8;
        const by = cableY - 3.0;
        const b = new THREE.Mesh(bulbGeo, bulbMat);
        b.position.set(bx, by, farZ + southSign * 1.4);
        root.add(b);
        bulbs.push({ mesh: b, u, baseY: by });

        const fMat = makeFade(
          new THREE.MeshStandardMaterial({ color: pennantColors[i % pennantColors.length], roughness: 0.72 })
        );
        const flag = new THREE.Mesh(flagGeo, fMat);
        flag.position.set(bx + stepX * 0.55, cableY - 5.2, farZ + southSign * 0.8);
        root.add(flag);
      }
    } else {
      // --- STYLE B: Graceful Arched Timber-Truss & Hanging-Vine Skywalk (SW & SE Spans) ---
      // Sweeping under-deck wooden arch beams (distinct storybook footbridge architecture!)
      makeSpanTube(farZ + southSign * 3, -19, 14.5, 3.3, timberMat);
      makeSpanTube(nearZ - southSign * 3, -19, 14.5, 3.0, timberMat);

      // Gentle upward-arched sleek timber handrails
      farRail = makeSpanTube(farZ, 17.5, 3.2, 2.0, timberMat);
      nearRail = makeSpanTube(nearZ, 9.5, 1.8, 1.5, timberMat);

      // Carved wooden balustrade pickets & subtle diagonal strut accents
      const picketCount = Math.max(7, Math.round(visualLen / 40));
      for (let i = 1; i < picketCount; i++) {
        const u = i / picketCount;
        const lx = -visHalfLen + u * visualLen;
        const deckY = -2.2 + Math.sin(u * Math.PI) * 1.4;
        const archY = -19 + Math.sin(u * Math.PI) * 14.5;

        // Vertical timber strut from under-arch up to far handrail
        const topFar = 17.5 + Math.sin(u * Math.PI) * 3.2;
        const hF = Math.max(8, topFar - archY);
        const strutF = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.6, hF, 2.6)), timberMat);
        strutF.position.set(lx, archY + hF * 0.5, farZ);
        root.add(strutF);

        const topNear = 9.5 + Math.sin(u * Math.PI) * 1.8;
        const hN = Math.max(6, topNear - deckY);
        const strutN = new THREE.Mesh(this.track(new THREE.BoxGeometry(2.0, hN, 2.0)), timberMat);
        strutN.position.set(lx, deckY + hN * 0.5, nearZ);
        root.add(strutN);
      }

      // Warm miniature glow orbs nestled along the far arched handrail
      for (let i = 1; i <= 5; i++) {
        const u = i / 6;
        const bx = -visHalfLen + u * visualLen;
        const by = 17.5 + Math.sin(u * Math.PI) * 3.2 + 2.4;
        const b = new THREE.Mesh(bulbGeo, bulbMat);
        b.position.set(bx, by, farZ);
        root.add(b);
        bulbs.push({ mesh: b, u, baseY: by });
      }

      // Lush cascading emerald ivy garlands & vibrant woodland blossom buds draped along the arched skywalk!
      const vineMat = makeFade(new THREE.MeshStandardMaterial({ color: 0x4ca638, roughness: 0.76 }));
      const vineLightMat = makeFade(new THREE.MeshStandardMaterial({ color: 0x82d654, roughness: 0.68 }));
      const goldBlossomMat = makeFade(new THREE.MeshStandardMaterial({ color: 0xffe478, roughness: 0.45 }));
      const pinkBlossomMat = makeFade(new THREE.MeshStandardMaterial({ color: 0xff94ae, roughness: 0.5 }));
      const leafGeo = this.track(new THREE.OctahedronGeometry(4.6, 0));
      const budGeo = this.track(new THREE.SphereGeometry(2.8, 7, 5));

      // Leafy ivy cluster nodes hugging the top of the far handrail + trailing curtains below the arch!
      const strandCount = 8;
      for (let i = 1; i <= strandCount; i++) {
        const u = i / (strandCount + 1);
        const lx = -visHalfLen + u * visualLen;
        const archY = -17 + Math.sin(u * Math.PI) * 13.5;
        const railY = 17.5 + Math.sin(u * Math.PI) * 3.2;
        const sideZ = i % 2 === 0 ? farZ : nearZ;

        // Cozy ivy & flower tuft twined along the far wooden handrail
        const railTuft = new THREE.Mesh(leafGeo, i % 2 === 0 ? vineMat : vineLightMat);
        railTuft.position.set(lx, railY + 1.5, farZ);
        railTuft.scale.set(1.4, 0.72, 1.1);
        railTuft.rotation.set(0.2, i * 1.1, 0.3);
        root.add(railTuft);
        if (i % 2 === 1) {
          const fl = new THREE.Mesh(budGeo, i % 4 === 1 ? pinkBlossomMat : goldBlossomMat);
          fl.position.set(lx + 2, railY + 4.2, farZ);
          root.add(fl);
        }

        // Trailing ivy vine curtain dangling gracefully beneath the arch
        const strand = new THREE.Group();
        strand.position.set(lx, archY, sideZ);
        const drops = 3 + (i % 2);
        for (let k = 0; k < drops; k++) {
          const lf = new THREE.Mesh(leafGeo, k % 2 === 0 ? vineMat : vineLightMat);
          lf.position.set(Math.sin(k * 1.4) * 3.6, -5.8 - k * 8.4, Math.cos(k * 1.2) * 2.4);
          lf.scale.set(1.3, 0.56, 0.95);
          lf.rotation.set(0.25, k * 0.8, 0.35);
          strand.add(lf);
          if (k === drops - 1) {
            const bud = new THREE.Mesh(budGeo, i % 2 === 0 ? goldBlossomMat : pinkBlossomMat);
            bud.position.set(0, -7.0 - k * 8.4, 1.5);
            strand.add(bud);
          }
        }
        root.add(strand);
        vineStrands.push({ mesh: strand, baseRotZ: 0, phase: i * 1.37 + cfg.cx * 0.01 });
      }
    }

    this.root.add(root);
    return { cfg, root, planks, farRail, nearRail, bulbs, bulbMat, vineStrands, fadeMats, fadeAlpha: 1 };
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

    for (let i = 0; i < 20; i++) {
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
      blades.push({ mesh, baseTilt, phase: i * 0.73, heightScale });
    }
    root.add(clump);
    this.root.add(root);

    const rig: CatGrassRig = { root, clump, blades, glowRingMat, shadow };
    this.grassRigs[idx] = rig;
    return rig;
  }

  public update(engine: GameEngine, time: number): void {
    this.rebuildForArena(engine);

    // 1. Update Twin Giant Seesaws
    for (let i = 0; i < this.seesawRigs.length; i++) {
      const rig = this.seesawRigs[i];
      const s = engine.seesaws[i];
      if (!s) continue;

      // Positive tilt (+1) = Launch End (+X) DOWN, Hammer End (-X) UP -> negative rotZ!
      const maxRad = seesawMaxTiltRad(s.config.armLength);
      rig.plankPivot.rotation.z = -s.tilt * maxRad;

      // Dynamically tighten/soften each end's ground shadow with its live height above the meadow!
      const hammerHighFrac = clamp01((s.tilt + 1) * 0.5);
      const launchHighFrac = 1 - hammerHighFrac;
      rig.hammerDropShadow.scale.setScalar(0.84 + hammerHighFrac * 0.24);
      rig.hammerDropShadowMat.opacity = 0.52 - hammerHighFrac * 0.16;
      rig.launchDropShadow.scale.setScalar(0.84 + launchHighFrac * 0.24);
      rig.launchDropShadowMat.opacity = 0.52 - launchHighFrac * 0.16;

      const hasRider = s.waitingRiderIds.length > 0;
      const pulse = 0.5 + 0.5 * Math.sin(time * (hasRider ? 7.5 : 3.2));

      rig.launchGroundRingMat.color.setHex(hasRider ? 0xffe878 : 0x7ef5a8);
      rig.launchGroundRingMat.opacity = hasRider ? 0.64 + 0.28 * pulse : 0.32 + 0.14 * pulse;
      rig.launchGroundRing.scale.setScalar(hasRider ? 1.04 + 0.08 * pulse : 1.0);

      // Hammer End target beacon pulses warmly when a rider is waiting for a slam!
      rig.hammerBeaconMat.color.setHex(hasRider ? 0xff7847 : 0xffb357);
      rig.hammerBeaconMat.opacity = hasRider ? 0.58 + 0.32 * pulse : 0.2 + 0.08 * pulse;
      rig.hammerBeaconGroup.scale.setScalar(hasRider ? 1.0 + 0.08 * pulse : 0.96);

      if (hasRider && s.tilt > 0.3) {
        rig.hammerUpperRing.visible = true;
        const dropCycle = (time * 1.65) % 1;
        rig.hammerUpperRing.position.y = 74 - dropCycle * 34;
        rig.hammerUpperRing.scale.setScalar(0.72 + dropCycle * 0.45);
        rig.hammerUpperRingMat.opacity = Math.sin(dropCycle * Math.PI) * 0.78;
      } else {
        rig.hammerUpperRing.visible = false;
      }

      // Slam shockwave rings
      if (s.lastSlamAge < 0.42 && s.lastSlamKind !== 'none') {
        const u = s.lastSlamAge / 0.42;
        const maxScale = s.lastSlamKind === 'high' ? 2.55 : 1.55;
        rig.slamWaveHammer.visible = true;
        rig.slamWaveHammer.scale.setScalar(0.55 + u * maxScale);
        rig.slamWaveHammerMat.opacity = (1 - u) * (s.lastSlamKind === 'high' ? 0.85 : 0.5);

        rig.slamWaveLaunch.visible = true;
        rig.slamWaveLaunch.scale.setScalar(0.65 + u * (maxScale + 0.35));
        rig.slamWaveLaunchMat.opacity = (1 - u) * (s.lastSlamKind === 'high' ? 0.9 : 0.45);
      } else {
        rig.slamWaveHammer.visible = false;
        rig.slamWaveLaunch.visible = false;
      }
    }

    // 2. Update All 4 Diagonal Sky Bridges (live plank sag under walking cats + gentle vine sway + anti-occlusion fade!)
    for (const br of this.bridgeRigs) {
      const cfg = br.cfg;
      const ca = Math.cos(cfg.angle);
      const sa = Math.sin(cfg.angle);
      const halfLen = cfg.length * 0.5;
      const halfW = cfg.width * 0.5;
      const occOffset = cfg.z * 0.96;

      const walkers: Array<{ u: number; zNorm: number; weight: number }> = [];
      let groundCatOccluded = false;

      for (const p of engine.players) {
        if (p.hp <= 0) continue;
        // 2a. Elevated cat crossing ON TOP of this diagonal bridge
        if (Math.abs(p.z - cfg.z) <= 22) {
          const dx = p.pos.x - cfg.cx;
          const dy = p.pos.y - cfg.cy;
          const lx = dx * ca + dy * sa;
          const ly = -dx * sa + dy * ca;
          if (Math.abs(lx) <= halfLen + 12 && Math.abs(ly) <= halfW + 12) {
            walkers.push({
              u: clamp01((lx + halfLen) / cfg.length),
              zNorm: clamp01((ly + halfW) / cfg.width) * 2 - 1,
              weight: p.jumpPhase === 'land' ? 1.45 : 1.0,
            });
          }
        } else if (p.z < 75) {
          // 2b. Check ONLY the true 46.5° screen-projection behind this bridge (never trigger when a cat stands cleanly in front of it!)
          for (const shiftY of [occOffset * 0.75, occOffset]) {
            const dx = p.pos.x - cfg.cx;
            const dy = p.pos.y + shiftY - cfg.cy;
            const lx = dx * ca + dy * sa;
            const ly = -dx * sa + dy * ca;
            if (Math.abs(lx) <= halfLen + 10 && Math.abs(ly) <= halfW + 18) {
              groundCatOccluded = true;
              break;
            }
          }
        }
      }

      const windSway = Math.sin(time * 1.9 + cfg.cx * 0.01) * 0.55;
      let maxDip = 0;
      for (const pl of br.planks) {
        let targetDip = windSway * Math.sin(pl.u * Math.PI);
        let targetRoll = 0;
        for (const w of walkers) {
          const du = Math.abs(pl.u - w.u);
          if (du < 0.28) {
            const influence = Math.cos((du / 0.28) * Math.PI * 0.5);
            const dip = influence * influence * 4.2 * w.weight * Math.sin(pl.u * Math.PI * 0.88 + 0.18);
            targetDip += dip;
            targetRoll += influence * w.zNorm * 0.065;
          }
        }
        pl.curDip += (targetDip - pl.curDip) * 0.22;
        pl.curRoll += (targetRoll - pl.curRoll) * 0.22;
        pl.mesh.position.y = pl.baseY - pl.curDip;
        pl.mesh.rotation.x = pl.curRoll;
        pl.mesh.rotation.z = pl.baseRotZ + Math.sin(time * 2.4 + pl.u * 6) * 0.008;
        if (pl.curDip > maxDip) maxDip = pl.curDip;
      }

      br.farRail.position.y = -maxDip * 0.32;
      br.nearRail.position.y = -maxDip * 0.32;
      br.bulbMat.emissiveIntensity = 1.1 + 0.28 * Math.sin(time * 2.8);
      for (const b of br.bulbs) {
        b.mesh.position.y = b.baseY - maxDip * 0.32 * Math.sin(b.u * Math.PI);
      }
      for (const vs of br.vineStrands) {
        vs.mesh.rotation.z = vs.baseRotZ + Math.sin(time * 2.1 + vs.phase) * 0.12;
      }

      // Smoothly ease overhead bridge opacity when a ground cat passes behind/underneath it
      const targetAlpha = groundCatOccluded ? 0.38 : 1.0;
      br.fadeAlpha += (targetAlpha - br.fadeAlpha) * 0.16;
      for (const m of br.fadeMats) {
        m.opacity = br.fadeAlpha;
        m.depthWrite = br.fadeAlpha > 0.85;
      }
    }

    // 3. Update Swaying 3D Cat Grass Clumps
    this.updateCatGrass(engine.treats, time);

    // 4. Update Gently Drifting Forest Leaves
    for (const lf of this.leaves) {
      const cycle = ((time * lf.fallSpeed + lf.yOffset) % 210) / 210;
      const y = 215 * (1 - cycle) + 4;
      lf.mesh.position.set(
        lf.baseX + Math.sin(time * 1.15 + lf.phase) * lf.swayAmp + cycle * 26,
        y,
        lf.baseZ + Math.cos(time * 0.9 + lf.phase * 1.3) * (lf.swayAmp * 0.7)
      );
      lf.mesh.rotation.set(
        time * lf.spinSpeed + lf.phase,
        time * lf.spinSpeed * 0.8,
        Math.sin(time * 2.1 + lf.phase) * 0.7
      );
      const fadeScale = Math.sin(cycle * Math.PI);
      lf.mesh.scale.setScalar(0.65 + 0.55 * fadeScale);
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
