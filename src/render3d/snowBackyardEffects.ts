import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { effectiveSnowGrillRadius, snowBlizzardProgress } from '../snowBackyard';
import type { GameEngine } from '../engine';
import type { AutomaticFeederEntity } from '../types';
import { OcclusionFader, type BoxOccluderHandle } from './occlusionFade';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

interface GrilledItemSpec {
  mesh: THREE.Group;
  threshold: number;
  restPos: THREE.Vector3;
  restRotY: number;
}

interface SnowPawPrint {
  active: boolean;
  x: number;
  z: number;
  rotY: number;
  age: number;
  maxAge: number;
  scale: number;
}

const MAX_PAW_PRINTS = 160;

/** Crisp indented winter-blue cat paw print sprite (main pad + 4 toe beans + sunlit snow lip). */
function makeSnowPawPrintTexture(): THREE.CanvasTexture {
  const S = 128;
  const cx = S / 2;
  const cy = S / 2;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);

  // Faint sunlit snow rim pushed up on the bottom-right lip of the print
  g.fillStyle = 'rgba(255, 255, 255, 0.75)';
  g.beginPath();
  g.ellipse(cx + 3, cy + 14, 21, 16, 0, 0, Math.PI * 2);
  g.fill();

  // Soft recessed cool-blue paw pad hollow
  g.fillStyle = 'rgba(116, 152, 194, 0.72)';
  g.beginPath();
  g.ellipse(cx, cy + 11, 19, 14.5, 0, 0, Math.PI * 2);
  g.fill();

  // Four crisp toe-bean hollows pointing toward -Y (forward along local -Z / heading)
  const toes: Array<[number, number, number]> = [
    [-21, -8, -0.36],
    [-8, -21, -0.12],
    [8, -21, 0.12],
    [21, -8, 0.36],
  ];
  for (const [tx, ty, rot] of toes) {
    g.save();
    g.translate(cx + tx, cy + ty);
    g.rotate(rot);
    g.fillStyle = 'rgba(255, 255, 255, 0.7)';
    g.beginPath();
    g.ellipse(1.5, 2.2, 8.6, 11.4, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(116, 152, 194, 0.76)';
    g.beginPath();
    g.ellipse(0, 0, 8.0, 10.6, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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

/**
 * Renders animated Snowy Backyard 3D gameplay elements:
 *  - Outdoor Cherry-Red Kettle BBQ Grill + Glowing Embers + Butcher-Block Grilled Platter
 *    (replaces Auto Feeder in the heart of the snowy yard)
 *  - Animated Warm Heat-Aura Ring & Rising Cozy Heat/Smoke Wisps matching `heatRadius`
 *  - Live 3D Growing Snowball forming between a cat's paws while packing snowballs!
 */
export class SnowBackyardEffects3D {
  public readonly root = new THREE.Group();

  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly occlusionFader = new OcclusionFader();
  private grillFadeHandle: BoxOccluderHandle | null = null;
  private readonly grillRoot = new THREE.Group();
  private readonly grillLidPivot = new THREE.Group();
  private readonly emberMat: THREE.MeshStandardMaterial;
  private readonly grillAuraRing: THREE.Mesh;
  private readonly grillAuraMat: THREE.MeshBasicMaterial;
  private readonly grillWarmDisc: THREE.Mesh;
  private readonly grillWarmDiscMat: THREE.MeshBasicMaterial;
  private readonly blizzardFrostMat: THREE.MeshBasicMaterial;
  private readonly northFrostMesh: THREE.Mesh;
  private readonly westFrostMesh: THREE.Mesh;
  private readonly eastFrostMesh: THREE.Mesh;
  private readonly grillProgressMat: THREE.MeshBasicMaterial;
  private readonly grillProgressRing: THREE.Mesh;
  private readonly grillFoodItems: GrilledItemSpec[] = [];
  private readonly platterGroup = new THREE.Group();
  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly emberSparkMesh: THREE.InstancedMesh;
  private readonly pawPrintMesh: THREE.InstancedMesh;
  private readonly pawPrints: SnowPawPrint[] = [];
  private nextPawPrintIdx = 0;
  private readonly lastPawPos: Array<{ x: number; y: number; side: number; init: boolean }> = [];
  private lastSimTime = 0;
  private readonly packBalls: THREE.Mesh[] = [];
  private readonly partObj = new THREE.Object3D();
  private readonly shadowTex: THREE.Texture;

  constructor(shadowTex: THREE.Texture) {
    this.shadowTex = shadowTex;

    // 1. Soft rising cozy BBQ smoke / steam puffs
    const smokeGeo = this.track(new THREE.IcosahedronGeometry(1, 1));
    const smokeMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xfff5e4,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      })
    );
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, 24);
    this.smokeMesh.frustumCulled = false;
    this.root.add(this.smokeMesh);

    // 2. Tiny rising glowing ember sparks above the winter BBQ kettle
    const sparkGeo = this.track(new THREE.SphereGeometry(1, 6, 4));
    const sparkMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffa63d,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.emberSparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, 14);
    this.emberSparkMesh.frustumCulled = false;
    this.root.add(this.emberSparkMesh);

    // 2b. Pooled live cat paw prints stamped into the snow as cats walk & dash!
    const pawTex = this.track(makeSnowPawPrintTexture());
    const pawGeo = this.track(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2));
    const pawMat = this.track(
      new THREE.MeshBasicMaterial({
        map: pawTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    this.pawPrintMesh = new THREE.InstancedMesh(pawGeo, pawMat, MAX_PAW_PRINTS);
    this.pawPrintMesh.frustumCulled = false;
    this.partObj.scale.setScalar(0);
    this.partObj.updateMatrix();
    for (let i = 0; i < MAX_PAW_PRINTS; i++) {
      this.pawPrints.push({ active: false, x: 0, z: 0, rotY: 0, age: 0, maxAge: 7.5, scale: 1 });
      this.pawPrintMesh.setMatrixAt(i, this.partObj.matrix);
    }
    this.pawPrintMesh.instanceMatrix.needsUpdate = true;
    this.root.add(this.pawPrintMesh);
    for (let i = 0; i < 10; i++) {
      this.lastPawPos.push({ x: 0, y: 0, side: 1, init: false });
    }

    // 3. BBQ Grill warm hearth aura ring + radiant disc (unit radius, scaled to exact heatRadius!)
    this.emberMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xff5a1f,
        emissive: 0xff6b1a,
        emissiveIntensity: 1.9,
        roughness: 0.55,
      })
    );

    this.grillAuraMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffbe63,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.grillAuraRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(0.975, 1.0, 64).rotateX(-Math.PI / 2)),
      this.grillAuraMat
    );
    this.grillAuraRing.position.y = 1.4;
    this.root.add(this.grillAuraRing);

    this.grillWarmDiscMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xff9d42,
        transparent: true,
        opacity: 0.1,
        depthWrite: false,
      })
    );
    this.grillWarmDisc = new THREE.Mesh(
      this.track(new THREE.CircleGeometry(1.0, 48).rotateX(-Math.PI / 2)),
      this.grillWarmDiscMat
    );
    this.grillWarmDisc.position.y = 0.9;
    this.root.add(this.grillWarmDisc);

    // 3b. Advancing blizzard snow-blanket strips creeping across the dry north porch & side terraces (30s -> 90s)
    this.blizzardFrostMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xe6f2ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const unitPlane = this.track(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
    this.northFrostMesh = new THREE.Mesh(unitPlane, this.blizzardFrostMat);
    this.westFrostMesh = new THREE.Mesh(unitPlane, this.blizzardFrostMat);
    this.eastFrostMesh = new THREE.Mesh(unitPlane, this.blizzardFrostMat);
    this.northFrostMesh.visible = false;
    this.westFrostMesh.visible = false;
    this.eastFrostMesh.visible = false;
    this.root.add(this.northFrostMesh, this.westFrostMesh, this.eastFrostMesh);

    this.grillProgressMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffe066,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        toneMapped: false,
      })
    );
    this.grillProgressRing = new THREE.Mesh(
      this.track(new THREE.RingGeometry(23, 26.2, 36).rotateX(-Math.PI / 2)),
      this.grillProgressMat
    );
    this.grillProgressRing.position.y = 1.2;

    this.emberMat.userData.fadeOwned = true;
    this.buildBbqGrill();
    this.root.add(this.grillRoot);
    this.grillFadeHandle = this.occlusionFader.addBox(
      this.grillRoot,
      { x: -32, y: -32, w: 64, h: 64 },
      78
    );

    // 4. Live in-paw 3D snowballs shown while cats crouch and pack snowballs!
    const packGeo = this.track(new THREE.IcosahedronGeometry(7.2, 1));
    const packMat = this.track(
      new THREE.MeshStandardMaterial({
        color: 0xf4faff,
        emissive: 0xbae6fd,
        emissiveIntensity: 0.14,
        roughness: 0.78,
      })
    );
    for (let i = 0; i < 10; i++) {
      const ball = new THREE.Mesh(packGeo, packMat);
      ball.castShadow = true;
      ball.visible = false;
      this.root.add(ball);
      this.packBalls.push(ball);
    }
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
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
      this.track(new THREE.PlaneGeometry(84, 84).rotateX(-Math.PI / 2)),
      this.track(
        new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, opacity: 0.42, depthWrite: false })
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

    // Glowing winter charcoal briquette bed
    const coalBase = new THREE.Mesh(this.track(new THREE.CylinderGeometry(22, 16, 3.5, 20)), darkMetal);
    coalBase.position.y = 35.5;
    this.grillRoot.add(coalBase);
    const briqGeo = this.track(new THREE.DodecahedronGeometry(3.5, 0));
    const darkCoalMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0x2b2422, emissive: 0xb83000, emissiveIntensity: 0.72, roughness: 0.88 })
    );
    for (let i = 0; i < 18; i++) {
      const a = i * 2.39996;
      const r = Math.sqrt(i / 18) * 18.8;
      const coal = new THREE.Mesh(briqGeo, i % 3 === 0 ? darkCoalMat : this.emberMat);
      coal.position.set(Math.cos(a) * r, 38.2 + (i % 2) * 1.4, Math.sin(a) * r);
      coal.rotation.set(i * 0.7, i * 1.1, i * 0.4);
      coal.scale.set(1.15, 0.72, 0.95);
      this.grillRoot.add(coal);
    }

    // Chrome cooking grate + sizzling sausages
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

    // Hinged kettle lid propped open to radiate warm embers across the winter yard!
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

    const handleBar = new THREE.Mesh(this.track(new RoundedBoxGeometry(16, 3.6, 4.2, 2, 1.2)), woodMat);
    handleBar.position.set(0, 27.6, 26);
    this.grillLidPivot.add(handleBar);
    for (const hx of [-6, 6]) {
      const post = new THREE.Mesh(this.track(new THREE.CylinderGeometry(1.0, 1.0, 4.5, 8)), chromeMat);
      post.position.set(hx, 25.2, 26);
      this.grillLidPivot.add(post);
    }
    this.grillLidPivot.rotation.x = -0.96;
    this.grillRoot.add(this.grillLidPivot);

    // Butcher-block grilled-food serving platter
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

  public update(engine: GameEngine, time: number): void {
    const sb = engine.arena.snowBackyard;
    if (!sb) return;

    const simDt = Math.max(0, Math.min(0.1, engine.simTime - this.lastSimTime));
    if (engine.simTime < this.lastSimTime - 0.1) {
      // Round reset: clear old paw prints cleanly
      for (const pp of this.pawPrints) pp.active = false;
      for (const lp of this.lastPawPos) lp.init = false;
    }
    this.lastSimTime = engine.simTime;

    const effRadius = effectiveSnowGrillRadius(engine.arena, engine.simTime);
    const blizzardU = snowBlizzardProgress(engine.simTime);
    this.updateBbqGrill(engine.feeder, sb.grillHeatPos, effRadius, blizzardU, engine, time);
    this.updateBlizzardDeckCover(engine, blizzardU);
    this.updatePackingSnowballs(engine, time);
    this.updateSnowPawPrints(engine, simDt);
  }

  private updateBlizzardDeckCover(engine: GameEngine, blizzardU: number): void {
    const sb = engine.arena.snowBackyard;
    if (!sb || blizzardU <= 0.005) {
      this.northFrostMesh.visible = false;
      this.westFrostMesh.visible = false;
      this.eastFrostMesh.visible = false;
      return;
    }
    const w = engine.arena.width;
    const dryScale = 1 - blizzardU;
    this.blizzardFrostMat.opacity = Math.min(0.76, 0.22 + blizzardU * 0.56);

    // North porch: snow creeps north from `deckDepth` toward the house wall (`y = 0`)
    const northCovered = sb.deckDepth * blizzardU;
    this.northFrostMesh.visible = northCovered > 1;
    this.northFrostMesh.position.set(w * 0.5, 2.8, sb.deckDepth - northCovered * 0.5);
    this.northFrostMesh.scale.set(w - 56, 1, northCovered);

    // West & East side terraces: snow creeps outward toward the side fences & north toward the porch
    const sideCoveredW = sb.sideDeckWidth * blizzardU;
    const sideStartY = sb.deckDepth;
    const sideLenY = Math.max(0, sb.sideDeckBottom - sideStartY);
    const showSide = sideCoveredW > 1 && sideLenY > 1;
    this.westFrostMesh.visible = showSide;
    this.eastFrostMesh.visible = showSide;
    if (showSide) {
      const leftDryEdge = 28 + sb.sideDeckWidth * dryScale;
      const rightDryEdge = w - 28 - sb.sideDeckWidth * dryScale;
      this.westFrostMesh.position.set(leftDryEdge + sideCoveredW * 0.5, 2.8, sideStartY + sideLenY * 0.5);
      this.westFrostMesh.scale.set(sideCoveredW, 1, sideLenY);
      this.eastFrostMesh.position.set(rightDryEdge - sideCoveredW * 0.5, 2.8, sideStartY + sideLenY * 0.5);
      this.eastFrostMesh.scale.set(sideCoveredW, 1, sideLenY);
    }
  }

  private updateBbqGrill(
    feeder: AutomaticFeederEntity | null,
    heatPos: { x: number; y: number },
    heatRadius: number,
    blizzardU: number,
    engine: GameEngine,
    time: number
  ): void {
    const anyNear = engine.players.some((p) => p.hp > 0 && p.snowBackyard?.nearGrill);

    const hasWarmZone = heatRadius > 1.5;
    this.grillAuraRing.visible = hasWarmZone;
    this.grillWarmDisc.visible = hasWarmZone;
    if (hasWarmZone) {
      this.grillAuraRing.position.set(heatPos.x, 1.4, heatPos.y);
      this.grillWarmDisc.position.set(heatPos.x, 0.9, heatPos.y);
      const pulse = 0.5 + 0.5 * Math.sin(time * (anyNear ? 4.4 : 2.3));
      const ringScale = heatRadius * (1 + Math.sin(time * 2.2) * 0.008);
      this.grillAuraRing.scale.set(ringScale, 1, ringScale);
      this.grillWarmDisc.scale.set(heatRadius, 1, heatRadius);
      const fade = Math.max(0.25, 1 - blizzardU * 0.65);
      this.grillAuraMat.opacity = (anyNear ? 0.54 + pulse * 0.2 : 0.34 + pulse * 0.14) * fade;
      this.grillWarmDiscMat.opacity = (anyNear ? 0.13 + pulse * 0.05 : 0.08 + pulse * 0.03) * fade;
    }

    if (!feeder) {
      this.grillRoot.visible = false;
      this.platterGroup.visible = false;
      return;
    }
    this.grillRoot.visible = true;
    this.platterGroup.visible = true;
    this.grillRoot.position.set(feeder.pos.x, 0, feeder.pos.y);
    this.platterGroup.position.set(feeder.bowlPos.x, 0, feeder.bowlPos.y);
    this.grillFadeHandle?.setBounds({
      x: feeder.pos.x - 32,
      y: feeder.pos.y - 32,
      w: 64,
      h: 64,
    });
    this.occlusionFader.update(engine);

    const dispensing = feeder.dispenseTimer > 0;
    const dispFrac = dispensing
      ? clamp01(1 - feeder.dispenseTimer / Math.max(0.1, feeder.dispenseDuration))
      : 0;
    const lidLift = dispensing ? Math.sin(dispFrac * Math.PI) * 0.44 : 0;
    this.grillLidPivot.rotation.x = -0.96 - lidLift;
    const emberFade = Math.max(0.25, 1 - blizzardU * 0.7);
    this.emberMat.emissiveIntensity =
      (1.85 + Math.sin(time * 8.2) * 0.35 + (dispensing ? 0.65 : 0) + (anyNear ? 0.25 : 0)) * emberFade;

    const foodFrac = clamp01(feeder.amount / Math.max(1, feeder.maxAmount));
    for (let i = 0; i < this.grillFoodItems.length; i++) {
      const it = this.grillFoodItems[i];
      const vis = foodFrac >= it.threshold;
      it.mesh.visible = vis;
      if (vis) {
        const pop = clamp01((foodFrac - it.threshold) / 0.14);
        const s = 0.25 + 0.75 * (1 - Math.pow(1 - pop, 3));
        const chew = feeder.activeEaters > 0 ? Math.sin(time * 24 + i * 1.9) * 0.6 : 0;
        it.mesh.position.set(it.restPos.x, it.restPos.y + chew, it.restPos.z);
        it.mesh.scale.setScalar(s);
        it.mesh.rotation.y = it.restRotY + (dispensing ? Math.sin(time * 12 + i) * 0.08 : 0);
      }
    }

    this.grillProgressMat.color.set(
      feeder.activeEaters > 0 ? '#7ef287' : foodFrac > 0.01 ? '#ffe066' : '#ff9b54'
    );
    this.grillProgressMat.opacity =
      feeder.activeEaters > 0
        ? 0.56 + Math.sin(time * 10) * 0.16
        : foodFrac > 0.01
          ? 0.38 + Math.sin(time * 3.5) * 0.1
          : 0.22;

    // Rising cozy BBQ smoke wisps
    for (let i = 0; i < this.smokeMesh.count; i++) {
      const phase = (time * 0.42 + i / this.smokeMesh.count) % 1;
      const a = i * 2.1 + time * 0.65;
      const spread = 4 + phase * 18;
      this.partObj.position.set(
        feeder.pos.x + Math.cos(a) * spread,
        46 + phase * 62,
        feeder.pos.y + Math.sin(a) * spread * 0.75
      );
      const sz = (3.4 + phase * 9.5) * Math.sin(phase * Math.PI);
      this.partObj.scale.setScalar(Math.max(0.01, sz));
      this.partObj.rotation.set(time * 0.5 + i, time * 0.4 + i, 0);
      this.partObj.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.partObj.matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;

    // Gentle glowing charcoal sparks rising over the winter fire
    for (let i = 0; i < this.emberSparkMesh.count; i++) {
      const phase = (time * 0.72 + i / this.emberSparkMesh.count) % 1;
      const a = i * 2.7 + time * 1.4;
      const spread = 3 + phase * 16;
      this.partObj.position.set(
        feeder.pos.x + Math.cos(a) * spread,
        42 + phase * 42,
        feeder.pos.y + Math.sin(a) * spread
      );
      const sz = (1.6 + (i % 3) * 0.45) * (1 - phase);
      this.partObj.scale.setScalar(Math.max(0.01, sz));
      this.partObj.rotation.set(0, 0, 0);
      this.partObj.updateMatrix();
      this.emberSparkMesh.setMatrixAt(i, this.partObj.matrix);
    }
    this.emberSparkMesh.instanceMatrix.needsUpdate = true;
  }

  /** Renders a growing hand-packed 3D snowball right between a packing cat's front paws! */
  private updatePackingSnowballs(engine: GameEngine, time: number): void {
    for (let i = 0; i < this.packBalls.length; i++) {
      const ball = this.packBalls[i];
      const p = engine.players[i];
      if (!p || p.hp <= 0 || !p.snowBackyard?.packing) {
        ball.visible = false;
        continue;
      }
      const prog = clamp01(p.snowBackyard.packProgress);
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      const wobble = Math.sin(p.snowBackyard.packPhase * 1.6) * 2.2;
      const s = 0.35 + prog * 0.72;
      ball.visible = true;
      ball.position.set(
        p.pos.x + fx * 17 - fy * wobble * 0.45,
        p.z + 6.5 + Math.abs(Math.sin(p.snowBackyard.packPhase)) * 2.6,
        p.pos.y + fy * 17 + fx * wobble * 0.45
      );
      ball.scale.setScalar(s);
      ball.rotation.set(time * 5 + i, time * 7, prog * Math.PI);
    }
  }

  /** Stamps & gently fades alternating cat paw prints in the snow as cats walk or dash across it! */
  private updateSnowPawPrints(engine: GameEngine, dt: number): void {
    for (let i = 0; i < engine.players.length && i < this.lastPawPos.length; i++) {
      const p = engine.players[i];
      const tracker = this.lastPawPos[i];
      if (!p || p.hp <= 0 || !p.snowBackyard?.onSnow || p.jumpPhase === 'airborne') {
        tracker.init = false;
        continue;
      }
      if (!tracker.init) {
        tracker.x = p.pos.x;
        tracker.y = p.pos.y;
        tracker.init = true;
        continue;
      }
      const dx = p.pos.x - tracker.x;
      const dy = p.pos.y - tracker.y;
      const moved = Math.hypot(dx, dy);
      if (moved >= 22) {
        const heading = Math.atan2(dy, dx);
        const perpX = -Math.sin(heading);
        const perpY = Math.cos(heading);
        const lateral = tracker.side * 6.5;
        tracker.side = -tracker.side;
        tracker.x = p.pos.x;
        tracker.y = p.pos.y;

        const slot = this.pawPrints[this.nextPawPrintIdx % MAX_PAW_PRINTS];
        this.nextPawPrintIdx++;
        slot.active = true;
        slot.x = p.pos.x - Math.cos(heading) * 6 + perpX * lateral;
        slot.z = p.pos.y - Math.sin(heading) * 6 + perpY * lateral;
        // Plane texture points toes toward -Z; align with travel direction `(cos, sin)`
        slot.rotY = -heading - Math.PI / 2;
        slot.age = 0;
        slot.maxAge = 7.5;
        slot.scale = 0.85 + Math.random() * 0.16;
      }
    }

    for (let i = 0; i < MAX_PAW_PRINTS; i++) {
      const pp = this.pawPrints[i];
      if (!pp.active) {
        this.partObj.scale.setScalar(0);
        this.partObj.updateMatrix();
        this.pawPrintMesh.setMatrixAt(i, this.partObj.matrix);
        continue;
      }
      pp.age += dt;
      if (pp.age >= pp.maxAge) {
        pp.active = false;
        this.partObj.scale.setScalar(0);
        this.partObj.updateMatrix();
        this.pawPrintMesh.setMatrixAt(i, this.partObj.matrix);
        continue;
      }
      const fade = pp.age > pp.maxAge * 0.55
        ? 1 - (pp.age - pp.maxAge * 0.55) / (pp.maxAge * 0.45)
        : 1;
      this.partObj.position.set(pp.x, 0.45, pp.z);
      this.partObj.rotation.set(0, pp.rotY, 0);
      this.partObj.scale.setScalar(pp.scale * (0.4 + 0.6 * fade));
      this.partObj.updateMatrix();
      this.pawPrintMesh.setMatrixAt(i, this.partObj.matrix);
    }
    this.pawPrintMesh.instanceMatrix.needsUpdate = true;
  }

  public clearTransient(): void {
    this.lastSimTime = 0;
    this.nextPawPrintIdx = 0;
    this.partObj.scale.setScalar(0);
    this.partObj.updateMatrix();
    for (let i = 0; i < MAX_PAW_PRINTS; i++) {
      this.pawPrints[i].active = false;
      this.pawPrints[i].age = 0;
      this.pawPrintMesh.setMatrixAt(i, this.partObj.matrix);
    }
    this.pawPrintMesh.instanceMatrix.needsUpdate = true;
    for (const tr of this.lastPawPos) {
      tr.init = false;
    }
    for (const ball of this.packBalls) {
      ball.visible = false;
    }
  }

  public dispose(): void {
    this.occlusionFader.dispose();
    this.root.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
