import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { GameEngine } from '../engine';
import { getWaterElevation, isSoloKayak, WATERPARK, type KayakEntity } from '../waterpark';
import { buildWaterGun } from './waterGun';

// -----------------------------------------------------------------------------
// Shared Procedural Geometries & Builders for Water Park Dynamic Entities
// -----------------------------------------------------------------------------

function createKayakHullGeometry(): THREE.BufferGeometry {
  // Sleek elongated 2-person kayak silhouette in XY (+20% length: ~170px matching 2*(spineHalf+hullRadius)!)
  const s = new THREE.Shape();
  s.moveTo(85, 0);
  s.bezierCurveTo(67, 12.5, 35, 20.5, 0, 20.8);
  s.bezierCurveTo(-35, 20.5, -67, 12.5, -85, 0);
  s.bezierCurveTo(-67, -12.5, -35, -20.5, 0, -20.8);
  s.bezierCurveTo(35, -20.5, 67, -12.5, 85, 0);

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 11,
    bevelEnabled: true,
    bevelThickness: 3.2,
    bevelSize: 2.2,
    bevelSegments: 3,
    curveSegments: 24,
  });
  // Rotate so shape XY lies on XZ (+X = bow, +Z = starboard) and extrusion runs upward along +Y
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 12.5, 0);
  return geo;
}

function createPaddleBladeGeometry(): THREE.BufferGeometry {
  // Authentic sculpted asymmetrical teardrop touring kayak paddle blade!
  const s = new THREE.Shape();
  s.moveTo(-2.4, -10.5);
  s.quadraticCurveTo(-5.8, -4.0, -6.2, 4.5);
  s.quadraticCurveTo(-5.6, 11.2, 0, 12.2);
  s.quadraticCurveTo(5.6, 11.2, 6.2, 4.5);
  s.quadraticCurveTo(5.8, -4.0, 2.4, -10.5);
  s.closePath();

  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 1.5,
    bevelEnabled: true,
    bevelThickness: 0.7,
    bevelSize: 0.55,
    bevelSegments: 2,
    curveSegments: 14,
  });
  // Center extrusion and orient so blade length runs along +Z and broad face normal is along +X
  geo.translate(0, 0, -0.75);
  geo.rotateX(Math.PI / 2);
  geo.rotateZ(Math.PI / 2);
  return geo;
}

function makeWakeFoamTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const v = (y / (h - 1)) * 2 - 1; // -1..+1 across width
    const across = Math.exp(-v * v * 4.4);
    for (let x = 0; x < w; x++) {
      const u = x / (w - 1); // 0 = trailing tail, 1 = stern/bow origin
      const along = Math.pow(u, 1.45) * (1 - Math.pow(u, 8) * 0.65);
      // Organic bubbly foam streaks
      const streak =
        0.65 +
        0.35 * Math.sin(u * 26 + v * 7) * Math.cos(u * 13 - v * 9);
      const a = Math.max(0, Math.min(255, Math.round(255 * across * along * streak)));
      const idx = (y * w + x) * 4;
      img.data[idx] = 238;
      img.data[idx + 1] = 252;
      img.data[idx + 2] = 255;
      img.data[idx + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFishGroup(bodyHex: number, finHex: number): { group: THREE.Group; tail: THREE.Mesh } {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyHex,
    roughness: 0.24,
    metalness: 0.14,
  });
  const bellyMat = new THREE.MeshStandardMaterial({
    color: 0xfff7e8,
    roughness: 0.3,
  });
  const finMat = new THREE.MeshStandardMaterial({
    color: finHex,
    roughness: 0.32,
  });
  const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.15 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), bodyMat);
  body.scale.set(11.5, 5.2, 4.4);
  body.castShadow = true;
  group.add(body);

  const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), bellyMat);
  belly.scale.set(8.6, 3.3, 3.6);
  belly.position.set(1.2, -1.6, 0);
  group.add(belly);

  const dorsal = new THREE.Mesh(new THREE.ConeGeometry(3.2, 6.2, 4), finMat);
  dorsal.position.set(-1.5, 5.4, 0);
  dorsal.rotation.z = 0.55;
  group.add(dorsal);

  const tail = new THREE.Mesh(new THREE.ConeGeometry(4.6, 8.5, 4), finMat);
  tail.position.set(-12.5, 0, 0);
  tail.rotation.z = -Math.PI / 2;
  tail.scale.set(1.0, 1.0, 0.35);
  group.add(tail);

  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(1.3, 8, 6), eyeMat);
    eye.position.set(6.8, 1.2, side * 3.1);
    group.add(eye);
  }

  return { group, tail };
}

export interface KayakPaddleGripWorld {
  left: THREE.Vector3;
  right: THREE.Vector3;
  valid: boolean;
  gunPos: THREE.Vector3;
  gunValid: boolean;
}

interface KayakSlot {
  id: number;
  root: THREE.Group;
  hullMat: THREE.MeshStandardMaterial;
  stripeMat: THREE.MeshStandardMaterial;
  flagMat: THREE.MeshStandardMaterial;
  flagMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  turretPivot: THREE.Group;
  gunHolder: THREE.Group;
  gunSlide: THREE.Group;
  updateGun: (charge: number, held: number) => void;
  sectorMesh: THREE.Mesh;
  sectorMat: THREE.MeshBasicMaterial;
  paddlePivot: THREE.Group;
  gripLeft: THREE.Mesh;
  gripRight: THREE.Mesh;
  wakeLeft: THREE.Mesh;
  wakeRight: THREE.Mesh;
  wakeMat: THREE.MeshBasicMaterial;
}

interface SurfaceFishSlot {
  group: THREE.Group;
  fishPivot: THREE.Group;
  tail: THREE.Mesh;
  halo: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
}

interface SeaMineSlot {
  group: THREE.Group;
  beaconMat: THREE.MeshStandardMaterial;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
}

interface FloatingCrateSlot {
  group: THREE.Group;
  cratePivot: THREE.Group;
  sparklePivot: THREE.Group;
  woodMat: THREE.MeshStandardMaterial;
  trimMat: THREE.MeshStandardMaterial;
  corkMat: THREE.MeshStandardMaterial;
  magicMat: THREE.MeshStandardMaterial;
  haloRing: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  appliedTier: number;
}

interface SplashRingSlot {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

export class WaterParkEffects3D {
  public readonly root = new THREE.Group();

  private readonly hullGeo: THREE.BufferGeometry;
  private readonly bladeGeo: THREE.BufferGeometry;
  private readonly wakeTex: THREE.CanvasTexture;
  private readonly kayakSlots = new Map<number, KayakSlot>();
  private readonly fishSlots: SurfaceFishSlot[] = [];
  private readonly mineSlots: SeaMineSlot[] = [];
  private readonly crateSlots: FloatingCrateSlot[] = [];
  private readonly splashSlots: SplashRingSlot[] = [];

  // Fish School group
  private readonly schoolGroup = new THREE.Group();
  private readonly schoolOuterRing: THREE.Mesh;
  private readonly schoolOuterMat: THREE.MeshBasicMaterial;
  private readonly schoolInnerRing: THREE.Mesh;
  private readonly schoolInnerMat: THREE.MeshBasicMaterial;
  private readonly schoolFish: Array<{ pivot: THREE.Group; tail: THREE.Mesh; seed: number }> = [];

  // Shared high-performance instanced water jets, spray, dripping wetness & geyser drops
  private readonly jetMesh: THREE.InstancedMesh;
  private readonly scratchObj = new THREE.Object3D();
  private readonly scratchColor = new THREE.Color();
  private readonly sharedRingGeo = new THREE.RingGeometry(0.76, 1.0, 32).rotateX(-Math.PI / 2);
  private readonly vGripL = new THREE.Vector3();
  private readonly vGripR = new THREE.Vector3();
  private readonly vGunGrip = new THREE.Vector3();
  private readonly vAxisX = new THREE.Vector3();
  private readonly vAxisY = new THREE.Vector3();
  private readonly vAxisZ = new THREE.Vector3();
  private readonly vBladeTip = new THREE.Vector3();
  private readonly vRefBow = new THREE.Vector3(1, 0, 0);
  private readonly mPaddleBasis = new THREE.Matrix4();

  constructor() {
    this.hullGeo = createKayakHullGeometry();
    this.bladeGeo = createPaddleBladeGeometry();
    this.wakeTex = makeWakeFoamTexture();

    // Instanced water jets, spray mist, wet drops & mine geyser plumes
    this.jetMesh = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 9, 7),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.86,
        depthWrite: false,
        toneMapped: false,
      }),
      1024
    );
    this.jetMesh.frustumCulled = false;
    this.jetMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.jetMesh.renderOrder = 4;
    this.root.add(this.jetMesh);

    // Build Automatic Fish School 3D assembly
    this.schoolOuterMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      toneMapped: false,
    });
    this.schoolOuterRing = new THREE.Mesh(
      new THREE.RingGeometry(44, 56, 40).rotateX(-Math.PI / 2),
      this.schoolOuterMat
    );
    this.schoolOuterRing.position.y = 1.8;

    this.schoolInnerMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      toneMapped: false,
    });
    this.schoolInnerRing = new THREE.Mesh(
      new THREE.RingGeometry(18, 32, 32).rotateX(-Math.PI / 2),
      this.schoolInnerMat
    );
    this.schoolInnerRing.position.y = 2.0;
    this.schoolGroup.add(this.schoolOuterRing, this.schoolInnerRing);

    const schoolPalette: [number, number][] = [
      [0xff7b54, 0xffd166],
      [0xffb703, 0xfff3b0],
      [0x38bdf8, 0xe0f2fe],
    ];
    for (let i = 0; i < 8; i++) {
      const [bc, fc] = schoolPalette[i % schoolPalette.length];
      const built = createFishGroup(bc, fc);
      built.group.scale.setScalar(0.82);
      this.schoolGroup.add(built.group);
      this.schoolFish.push({ pivot: built.group, tail: built.tail, seed: i });
    }
    this.schoolGroup.visible = false;
    this.root.add(this.schoolGroup);
  }

  private addBlob(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    hex: number,
    angle = 0,
    pitch = 0
  ): void {
    const m = this.jetMesh;
    if (m.count >= m.instanceMatrix.count) return;
    this.scratchObj.position.set(x, y, z);
    this.scratchObj.rotation.set(0, -angle, pitch, 'YXZ');
    this.scratchObj.scale.set(sx, sy, sz);
    this.scratchObj.updateMatrix();
    m.setMatrixAt(m.count, this.scratchObj.matrix);
    m.setColorAt(m.count++, this.scratchColor.setHex(hex));
  }

  private createKayakSlot(k: KayakEntity): KayakSlot {
    const root = new THREE.Group();
    const isRedHome = k.homeSide === 0;
    const baseHex = isRedHome ? 0xf25c54 : 0x3490ef;
    const accentHex = isRedHome ? 0xffd166 : 0x5ce1e6;

    const hullMat = new THREE.MeshStandardMaterial({
      color: baseHex,
      roughness: 0.22,
      metalness: 0.12,
    });
    const creamMat = new THREE.MeshStandardMaterial({ color: 0xfff9ee, roughness: 0.34, metalness: 0.05 });
    const rubRailMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 });
    const darkCockpitMat = new THREE.MeshStandardMaterial({ color: 0x132234, roughness: 0.85 });
    const seatPadMat = new THREE.MeshStandardMaterial({ color: 0x243b55, roughness: 0.76 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.26, metalness: 0.1 });
    const bungeeMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xf4c44e, roughness: 0.28, metalness: 0.7 });
    const flagMat = new THREE.MeshStandardMaterial({
      color: baseHex,
      roughness: 0.38,
      side: THREE.DoubleSide,
    });

    // Two-tone sculpted fiberglass touring kayak hull:
    // 1. Cream-white waterline lower chine + glossy team-colored upper deck!
    const lowerChine = new THREE.Mesh(this.hullGeo, creamMat);
    lowerChine.scale.set(1.008, 0.56, 1.022);
    lowerChine.position.y = 0.2;
    lowerChine.receiveShadow = true;
    root.add(lowerChine);

    const hull = new THREE.Mesh(this.hullGeo, hullMat);
    hull.scale.set(1, 0.86, 0.99);
    hull.position.y = 2.6;
    hull.castShadow = true;
    hull.receiveShadow = true;
    root.add(hull);

    // Sleek dark rubber gunwale rub-rail seam separating upper & lower hull
    const gunwale = new THREE.Mesh(this.hullGeo, rubRailMat);
    gunwale.scale.set(1.012, 0.16, 1.032);
    gunwale.position.y = 5.6;
    root.add(gunwale);

    // Tapered twin racing deck stripes + raised center keel ridge
    const deckStripe = new THREE.Mesh(
      new RoundedBoxGeometry(137, 3.0, 9.5, 2, 1.4),
      stripeMat
    );
    deckStripe.position.set(0, 14.2, 0);
    root.add(deckStripe);
    for (const side of [-1, 1]) {
      const pin = new THREE.Mesh(new RoundedBoxGeometry(113, 2.6, 1.8, 1, 0.8), creamMat);
      pin.position.set(0, 14.1, side * 6.8);
      root.add(pin);
    }

    // Pointed upturned bow & stern accents + bow/stern carry grab-loop handles!
    const bowTip = new THREE.Mesh(new THREE.ConeGeometry(6.2, 20, 12), creamMat);
    bowTip.rotation.z = -Math.PI / 2 - 0.15;
    bowTip.position.set(84, 13.6, 0);
    const sternTip = new THREE.Mesh(new THREE.ConeGeometry(5.7, 18, 12), creamMat);
    sternTip.rotation.z = Math.PI / 2 + 0.15;
    sternTip.position.set(-83.5, 13.6, 0);
    const bowLoop = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.85, 6, 12), rubRailMat);
    bowLoop.position.set(91.5, 14.5, 0);
    bowLoop.rotation.y = Math.PI / 2;
    const sternLoop = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.85, 6, 12), rubRailMat);
    sternLoop.position.set(-90, 14.5, 0);
    sternLoop.rotation.y = Math.PI / 2;
    root.add(bowTip, sternTip, bowLoop, sternLoop);

    // Iconic crossed elastic bungee deck rigging cords on foredeck & stern aft deck!
    const addDeckBungee = (xCenter: number, halfL: number, halfW: number) => {
      const len = Math.hypot(halfL * 2, halfW * 2);
      const ang = Math.atan2(halfW, halfL);
      for (const s of [-1, 1]) {
        const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.65, len, 6), bungeeMat);
        cord.rotation.order = 'YXZ';
        cord.rotation.z = Math.PI / 2;
        cord.rotation.y = s * ang;
        cord.position.set(xCenter, 16.0, 0);
        root.add(cord);
      }
      const eyeGeo = new THREE.SphereGeometry(1.3, 6, 6);
      for (const ex of [-halfL, halfL]) {
        for (const ez of [-halfW, halfW]) {
          const eye = new THREE.Mesh(eyeGeo, rubRailMat);
          eye.position.set(xCenter + ex, 15.6, ez);
          root.add(eye);
        }
      }
    };
    addDeckBungee(63.5, 8.2, 6.0);
    addDeckBungee(-60, 8.2, 6.2);

    // Twin detailed cockpits (Stern Driver at -35, Bow Gunner at +26):
    // molded dark rubber coaming lip, recessed well, seat pad & ergonomic contoured backrest cushion!
    for (const sx of [WATERPARK.kayak.driverSeatOffset, WATERPARK.kayak.gunnerSeatOffset]) {
      const well = new THREE.Mesh(new THREE.CylinderGeometry(13.5, 12.2, 6, 18), darkCockpitMat);
      well.scale.set(1.26, 1, 0.92);
      well.position.set(sx, 13.2, 0);
      const coamingBase = new THREE.Mesh(new THREE.TorusGeometry(13.5, 2.3, 8, 24), creamMat);
      coamingBase.rotation.x = Math.PI / 2;
      coamingBase.scale.set(1.26, 0.92, 1);
      coamingBase.position.set(sx, 15.8, 0);
      const coamingLip = new THREE.Mesh(new THREE.TorusGeometry(13.5, 1.35, 8, 24), rubRailMat);
      coamingLip.rotation.x = Math.PI / 2;
      coamingLip.scale.set(1.26, 0.92, 1);
      coamingLip.position.set(sx, 17.1, 0);
      const seatPad = new THREE.Mesh(new RoundedBoxGeometry(14, 3.2, 16, 2, 1.2), seatPadMat);
      seatPad.position.set(sx - 2, 10.2, 0);
      // Contoured backrest cushion behind each seat
      const backrest = new THREE.Mesh(new RoundedBoxGeometry(4.2, 9.5, 15, 2, 1.6), stripeMat);
      backrest.position.set(sx - 12.5, 16.5, 0);
      backrest.rotation.z = 0.22;
      backrest.castShadow = true;
      root.add(well, coamingBase, coamingLip, seatPad, backrest);
    }

    // Sleek rear team pennant mast with brass finial
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.5, 29, 8), creamMat);
    mast.position.set(-72, 25.5, 0);
    const finial = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 6), brassMat);
    finial.position.set(-72, 40.5, 0);
    const fShape = new THREE.Shape();
    fShape.moveTo(0, 0);
    fShape.lineTo(-21, -4.2);
    fShape.lineTo(0, -11.5);
    fShape.closePath();
    const flagMesh = new THREE.Mesh(new THREE.ShapeGeometry(fShape), flagMat);
    flagMesh.position.set(-72, 39.0, 0);
    root.add(mast, finial, flagMesh);

    // Subtle water halo under the hull showing team ownership
    const haloMat = new THREE.MeshBasicMaterial({
      color: baseHex,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(23, 28, 32).rotateX(-Math.PI / 2), haloMat);
    halo.scale.set(3.3, 1, 0.94);
    halo.position.y = 1.6;
    root.add(halo);

    // --- Bow Water Gun Deck Pedestal + Paw-Held High-Pressure Water Gun ---
    const turretPivot = new THREE.Group();
    turretPivot.position.set(WATERPARK.kayak.gunMountOffset, 15.5, 0);

    const mountRing = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 10, 5.5, 14), creamMat);
    mountRing.position.y = 1.5;
    turretPivot.add(mountRing);
    root.add(turretPivot);

    // Gun holder detaches cleanly into the Gunner cat's front paws when manned, or rests on the bow pedestal when unmanned!
    const gunHolder = new THREE.Group();
    gunHolder.position.set(WATERPARK.kayak.gunMountOffset, 23.5, 0);
    const gunSlide = new THREE.Group();
    const gunModel = new THREE.Group();
    const updateGun = buildWaterGun(gunModel);
    // buildWaterGun puts the grip at (0, -1, 0) and aims along +Z; rotate +PI/2 around Y so nozzle aims along +X!
    gunModel.rotation.y = Math.PI / 2;
    gunModel.scale.setScalar(0.8);
    gunSlide.add(gunModel);

    // Translucent cyan water-intake tube curving down from the gun's underside toward the bow deck
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(2, 2, 0),
      new THREE.Vector3(7, -4, 6),
      new THREE.Vector3(11, -13, 8),
    ]);
    const hoseMat = new THREE.MeshStandardMaterial({
      color: 0x38e8ff,
      transparent: true,
      opacity: 0.62,
      roughness: 0.15,
    });
    const hose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 10, 1.8, 6, false), hoseMat);
    gunSlide.add(hose);

    gunHolder.add(gunSlide);
    root.add(gunHolder);

    // Subtle translucent forward firing sector arc (±56°) on the water when Gunner is aboard
    const halfArc = WATERPARK.gun.halfArc;
    const sectorGeo = new THREE.RingGeometry(74, 200, 24, 1, -halfArc, halfArc * 2);
    sectorGeo.rotateX(-Math.PI / 2);
    const sectorMat = new THREE.MeshBasicMaterial({
      color: 0x7ef3ff,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const sectorMesh = new THREE.Mesh(sectorGeo, sectorMat);
    sectorMesh.position.set(26, 1.9, 0);
    sectorMesh.visible = false;
    root.add(sectorMesh);

    // --- Animated Double-Bladed Kayak Paddle (Driver Seat at -23) ---
    const paddlePivot = new THREE.Group();
    paddlePivot.position.set(WATERPARK.kayak.driverSeatOffset + 6, 24, 0);

    const shaftMat = new THREE.MeshStandardMaterial({ color: 0x263238, metalness: 0.65, roughness: 0.3 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 });
    const bladeMat = new THREE.MeshStandardMaterial({ color: 0xffc83d, roughness: 0.28 });
    const bladeTipMat = new THREE.MeshStandardMaterial({ color: 0xff6b4a, roughness: 0.3 });

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.55, 86, 10), shaftMat);
    shaft.rotation.x = Math.PI / 2; // spans along Z: -43 (port/left) to +43 (starboard/right)
    paddlePivot.add(shaft);

    const gripGeo = new THREE.CylinderGeometry(2.2, 2.2, 7.5, 8);
    const gripLeft = new THREE.Mesh(gripGeo, gripMat);
    gripLeft.rotation.x = Math.PI / 2;
    gripLeft.position.z = -10;
    const gripRight = new THREE.Mesh(gripGeo, gripMat);
    gripRight.rotation.x = Math.PI / 2;
    gripRight.position.z = 10;
    paddlePivot.add(gripLeft, gripRight);

    for (const side of [-1, 1]) {
      // Classic rubber drip ring outside each hand grip on the carbon shaft
      const dripRing = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.95, 7, 14), rubRailMat);
      dripRing.position.z = side * 26;
      paddlePivot.add(dripRing);

      const bladeGroup = new THREE.Group();
      bladeGroup.position.z = side * 49;
      // Sculpted teardrop asymmetrical touring paddle blade + dihedral spine & glossy coral tip!
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 1.7, 5.2, 8), shaftMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.z = -side * 10.5;
      const blade = new THREE.Mesh(this.bladeGeo, bladeMat);
      blade.scale.set(1, 1, side);
      blade.rotation.z = side * 0.46;
      blade.castShadow = true;
      const tip = new THREE.Mesh(new RoundedBoxGeometry(3.2, 10.8, 4.6, 2, 1.4), bladeTipMat);
      tip.position.z = side * 9.5;
      tip.rotation.z = side * 0.46;
      bladeGroup.add(collar, blade, tip);
      paddlePivot.add(bladeGroup);
    }
    root.add(paddlePivot);

    // --- Dynamic Feathered V-Shaped Foamy Kelvin Wake Ribbons ---
    const wakeMat = new THREE.MeshBasicMaterial({
      map: this.wakeTex,
      color: 0xf0ffff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const wakeGeo = new THREE.PlaneGeometry(108, 22);
    wakeGeo.rotateX(-Math.PI / 2);
    const wakeLeft = new THREE.Mesh(wakeGeo, wakeMat);
    wakeLeft.position.set(-122, 1.6, -20);
    wakeLeft.rotation.y = -0.3;
    const wakeRight = new THREE.Mesh(wakeGeo, wakeMat);
    wakeRight.position.set(-122, 1.6, 20);
    wakeRight.rotation.y = 0.3;
    root.add(wakeLeft, wakeRight);

    this.root.add(root);
    return {
      id: k.id,
      root,
      hullMat,
      stripeMat,
      flagMat,
      flagMesh,
      haloMat,
      turretPivot,
      gunHolder,
      gunSlide,
      updateGun,
      sectorMesh,
      sectorMat,
      paddlePivot,
      gripLeft,
      gripRight,
      wakeLeft,
      wakeRight,
      wakeMat,
    };
  }

  private createSurfaceFishSlot(variant: 0 | 1 | 2): SurfaceFishSlot {
    const group = new THREE.Group();
    const palette: [number, number][] = [
      [0xff7555, 0xffd166], // Salmon
      [0xffbe2e, 0xfff3b0], // Golden Koi
      [0x38bdf8, 0xe0f2fe], // Lagoon Mackerel
    ];
    const [bc, fc] = palette[variant % 3];
    const built = createFishGroup(bc, fc);
    built.group.scale.setScalar(1.22);
    group.add(built.group);

    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffe47a,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      toneMapped: false,
    });
    const halo = new THREE.Mesh(new THREE.RingGeometry(18, 25, 28).rotateX(-Math.PI / 2), haloMat);
    halo.position.y = 1.6;
    group.add(halo);

    this.root.add(group);
    return { group, fishPivot: built.group, tail: built.tail, halo, haloMat };
  }

  private createSeaMineSlot(): SeaMineSlot {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x263849,
      roughness: 0.42,
      metalness: 0.55,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      color: 0x4b6378,
      roughness: 0.35,
      metalness: 0.65,
    });
    const hornMat = new THREE.MeshStandardMaterial({
      color: 0xf4b942,
      roughness: 0.32,
      metalness: 0.58,
    });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff4d4d,
      emissive: 0xff1e2d,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });

    const sphere = new THREE.Mesh(new THREE.SphereGeometry(16, 16, 12), bodyMat);
    sphere.position.y = 10;
    sphere.castShadow = true;
    group.add(sphere);

    const band = new THREE.Mesh(new THREE.TorusGeometry(15.6, 2.1, 8, 20), bandMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 10;
    group.add(band);

    // 8 radial brass contact horns
    const hornGeo = new THREE.CylinderGeometry(2.1, 3.0, 9.5, 8);
    const tipGeo = new THREE.SphereGeometry(2.5, 8, 6);
    const dirs: [number, number, number][] = [
      [1, 0.35, 0], [-1, 0.35, 0], [0, 0.35, 1], [0, 0.35, -1],
      [0.7, 0.62, 0.7], [-0.7, 0.62, 0.7], [0.7, 0.62, -0.7], [-0.7, 0.62, -0.7],
    ];
    for (const [dx, dy, dz] of dirs) {
      const v = new THREE.Vector3(dx, dy, dz).normalize();
      const horn = new THREE.Mesh(hornGeo, hornMat);
      horn.position.set(v.x * 18, 10 + v.y * 18, v.z * 18);
      horn.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
      const tip = new THREE.Mesh(tipGeo, beaconMat);
      tip.position.set(v.x * 22.5, 10 + v.y * 22.5, v.z * 22.5);
      group.add(horn, tip);
    }

    const beacon = new THREE.Mesh(new THREE.SphereGeometry(5.2, 10, 8), beaconMat);
    beacon.position.y = 26;
    group.add(beacon);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xff5252,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(24, 30, 28).rotateX(-Math.PI / 2), ringMat);
    ring.position.y = 1.7;
    group.add(ring);

    this.root.add(group);
    return { group, beaconMat, ring, ringMat };
  }

  private createFloatingCrateSlot(): FloatingCrateSlot {
    const group = new THREE.Group();
    const cratePivot = new THREE.Group();

    const woodMat = new THREE.MeshStandardMaterial({ color: 0xc98b4e, roughness: 0.72 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x7c4b26, roughness: 0.78 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xf4e3b8, roughness: 0.85 });
    const corkMat = new THREE.MeshStandardMaterial({ color: 0xff6b57, roughness: 0.45 });
    const magicMat = new THREE.MeshStandardMaterial({
      color: 0xffe066,
      emissive: 0xc77dff,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    });

    // Buoyant red-and-white lifebuoy collar keeping the supply crate afloat!
    const floatRing = new THREE.Mesh(new THREE.TorusGeometry(20, 4.6, 10, 22), ropeMat);
    floatRing.rotation.x = Math.PI / 2;
    floatRing.position.y = 5;
    cratePivot.add(floatRing);
    for (let i = 0; i < 4; i++) {
      const seg = new THREE.Mesh(new THREE.TorusGeometry(20, 4.9, 8, 6, 0.55), corkMat);
      seg.rotation.x = Math.PI / 2;
      seg.rotation.z = i * (Math.PI / 2) - 0.28;
      seg.position.y = 5;
      cratePivot.add(seg);
    }

    // Wooden supply chest sitting inside the float collar
    const box = new THREE.Mesh(new RoundedBoxGeometry(24, 21, 24, 2, 2.5), woodMat);
    box.position.y = 14;
    box.castShadow = true;
    box.receiveShadow = true;
    cratePivot.add(box);

    // Cross wooden slats & glowing mystic emblem on top
    const band1 = new THREE.Mesh(new THREE.BoxGeometry(25.5, 4.2, 25.5), trimMat);
    band1.position.y = 21.5;
    const band2 = new THREE.Mesh(new THREE.BoxGeometry(25.5, 4.2, 25.5), trimMat);
    band2.position.y = 7.5;
    const emblem = new THREE.Mesh(new THREE.OctahedronGeometry(5.5, 0), magicMat);
    emblem.position.y = 28.5;
    cratePivot.add(band1, band2, emblem);

    group.add(cratePivot);

    // Orbiting magic sparkles above the floating crate
    const sparklePivot = new THREE.Group();
    const spGeo = new THREE.OctahedronGeometry(2.4, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const sp = new THREE.Mesh(spGeo, magicMat);
      sp.position.set(Math.cos(a) * 20, 20 + (i % 2) * 8, Math.sin(a) * 20);
      sparklePivot.add(sp);
    }
    group.add(sparklePivot);

    // Glowing water aura ring for high-stakes Tier 2 / Tier 3 Whirlpool Blind Boxes!
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const haloRing = new THREE.Mesh(new THREE.RingGeometry(24, 33, 28).rotateX(-Math.PI / 2), haloMat);
    haloRing.position.y = 2.6;
    haloRing.visible = false;
    group.add(haloRing);

    this.root.add(group);
    return {
      group,
      cratePivot,
      sparklePivot,
      woodMat,
      trimMat,
      corkMat,
      magicMat,
      haloRing,
      haloMat,
      appliedTier: 1,
    };
  }

  public update(engine: GameEngine, time: number, paddleGrips?: readonly KayakPaddleGripWorld[]): void {
    this.jetMesh.count = 0;

    // 1. Sync Tandem Kayaks
    const activeIds = new Set<number>();
    for (const k of engine.kayaks) {
      activeIds.add(k.id);
      let slot = this.kayakSlots.get(k.id);
      if (!slot) {
        slot = this.createKayakSlot(k);
        this.kayakSlots.set(k.id, slot);
      }
      slot.root.visible = true;

      const waveBob = k.plungeTimer > 0 ? 0 : Math.sin(time * 2.4 + k.id * 1.9) * 1.6;
      slot.root.position.set(k.pos.x, k.z + waveBob, k.pos.y);
      slot.root.rotation.order = 'YXZ';
      slot.root.rotation.set(k.roll, -k.angle, k.pitch);
      slot.root.updateMatrixWorld(true);

      // Update live team livery (shows who currently controls/hijacked the kayak!)
      const activeTeamHex =
        k.team === 0 ? 0xff4e46 : k.team === 1 ? 0x2f8bff : k.homeSide === 0 ? 0xf25c54 : 0x3490ef;
      slot.flagMat.color.setHex(k.team === null ? 0xffd166 : activeTeamHex);
      slot.haloMat.color.setHex(k.team === null ? 0xffe066 : activeTeamHex);
      slot.haloMat.opacity = k.team === null ? 0.24 + 0.1 * Math.sin(time * 4) : 0.42;
      slot.hullMat.emissive.setHex(
        k.hitFlash > 0 ? 0x7ceeff : k.plungeBoostTimer > 0 || k.inRapid ? 0x16a3c7 : 0x000000
      );
      slot.hullMat.emissiveIntensity =
        k.hitFlash > 0 ? k.hitFlash * 2.8 : k.plungeBoostTimer > 0 ? 0.42 : k.inRapid ? 0.22 : 0;

      // Flutter stern team pennant
      const speed = Math.hypot(k.vel.x, k.vel.y);
      slot.flagMesh.rotation.y = Math.sin(time * (5.5 + speed * 0.025) + k.id) * 0.26;

      // Update bow high-pressure Water Gun: held by Tandem Gunner OR swivels automatically for Solo Captain!
      slot.turretPivot.rotation.y = -k.gunRelAngle;
      const recoilNorm = Math.min(1, Math.max(0, k.gunRecoil / 0.24));
      const recoilKick = Math.pow(recoilNorm, 1.5);
      const solo = isSoloKayak(k);
      const shooter = k.gunnerId !== null ? engine.players[k.gunnerId] : solo && k.driverId !== null ? engine.players[k.driverId] : null;
      const gunGrip = k.gunnerId !== null ? paddleGrips?.[k.gunnerId] : undefined;
      if (k.gunnerId !== null && gunGrip?.gunValid) {
        this.vGunGrip.copy(gunGrip.gunPos);
        slot.root.worldToLocal(this.vGunGrip);
        slot.gunHolder.position.copy(this.vGunGrip);
        slot.gunHolder.rotation.set(0, -k.gunRelAngle, recoilKick * 0.22, 'YXZ');
        slot.gunSlide.position.set(0, 0, 0);
      } else {
        // Mounted cleanly on the bow swivel pedestal (swivels live for Solo Captain too!)
        slot.gunHolder.position.set(WATERPARK.kayak.gunMountOffset, 23.5, 0);
        slot.gunHolder.rotation.set(0, -k.gunRelAngle, recoilKick * 0.16, 'YXZ');
        slot.gunSlide.position.set(-recoilKick * 5.5, 0, 0);
      }
      const held = shooter?.waterpark?.gunHoldTime ?? 0;
      slot.updateGun(k.gunCharge, held);

      // Subtle translucent firing arc visual when actively aiming/charging (or Gunner seated)
      slot.sectorMesh.visible = Boolean(k.gunnerId !== null || (solo && (shooter?.waterpark?.aimingGun || k.gunCharge > 0)));
      if (slot.sectorMesh.visible) {
        slot.sectorMat.opacity = 0.1 + k.gunCharge * 0.16;
        slot.sectorMat.color.setHex(k.gunCharge >= 1 ? 0x38bdf8 : 0x99f6ff);
      }

      // Animate double-bladed kayak paddle locked directly through BOTH of the Driver cat's front paws!
      if (k.driverId !== null) {
        const grip = paddleGrips?.[k.driverId];
        if (grip && grip.valid) {
          this.vGripL.copy(grip.left);
          this.vGripR.copy(grip.right);
          slot.root.worldToLocal(this.vGripL);
          slot.root.worldToLocal(this.vGripR);
          this.vAxisZ.subVectors(this.vGripR, this.vGripL);
          const pawDist = this.vAxisZ.length();
          if (pawDist > 1.5) {
            this.vAxisZ.divideScalar(pawDist);
            this.vAxisY.crossVectors(this.vAxisZ, this.vRefBow);
            if (this.vAxisY.lengthSq() < 1e-4) this.vAxisY.set(0, 1, 0);
            else this.vAxisY.normalize();
            this.vAxisX.crossVectors(this.vAxisY, this.vAxisZ).normalize();
            this.mPaddleBasis.makeBasis(this.vAxisX, this.vAxisY, this.vAxisZ);
            slot.paddlePivot.position.addVectors(this.vGripL, this.vGripR).multiplyScalar(0.5);
            slot.paddlePivot.quaternion.setFromRotationMatrix(this.mPaddleBasis);
            const gripHalf = THREE.MathUtils.clamp(pawDist * 0.5, 5.5, 17);
            slot.gripLeft.position.z = -gripHalf;
            slot.gripRight.position.z = gripHalf;
          }
        } else {
          // Fallback before GLB/paw grip is ready
          slot.paddlePivot.position.set(WATERPARK.kayak.driverSeatOffset + 8, 25, 0);
          const ph = k.paddlePhase;
          let rollX = 0;
          let yawY = 0;
          let shiftX = 0;
          if (k.paddleMode === 'turn-left') {
            const dip = Math.sin(ph);
            rollX = 0.44 + Math.max(-0.2, dip * 0.3);
            yawY = -Math.cos(ph) * 0.52;
            shiftX = Math.cos(ph) * 4.5;
          } else if (k.paddleMode === 'turn-right') {
            const dip = Math.sin(ph);
            rollX = -(0.44 + Math.max(-0.2, dip * 0.3));
            yawY = Math.cos(ph) * 0.52;
            shiftX = Math.cos(ph) * 4.5;
          } else if (k.paddleMode === 'forward' || k.paddleMode === 'reverse') {
            rollX = Math.sin(ph) * 0.68;
            yawY = -Math.cos(ph) * 0.52;
            shiftX = Math.sin(ph * 2) * 3.0;
          } else {
            rollX = Math.sin(time * 2.2 + k.id) * 0.05;
          }
          slot.paddlePivot.position.x = WATERPARK.kayak.driverSeatOffset + 8 + shiftX;
          slot.paddlePivot.rotation.set(rollX, yawY, 0, 'YXZ');
          slot.gripLeft.position.z = -10;
          slot.gripRight.position.z = 10;
        }
      } else {
        // Neatly stowed along starboard hull deck when no driver is in the rear seat
        slot.paddlePivot.position.set(-10, 16.5, 19.5);
        slot.paddlePivot.rotation.set(0, Math.PI / 2, 0, 'YXZ');
        slot.gripLeft.position.z = -11;
        slot.gripRight.position.z = 11;
      }

      // Dynamic feathered V-shaped Kelvin wake ribbons, curling bow wave & sparkling paddle drip droplets!
      const dashBoost = k.dashTimer > 0 ? 1 : 0;
      const speedFrac = Math.min(1, speed / 240);
      slot.wakeMat.opacity = Math.min(
        0.92,
        speedFrac * (0.62 + 0.14 * Math.sin(k.wakePhase * 3)) + dashBoost * 0.4
      );
      const wakeScaleX = 0.42 + speedFrac * 1.15 + dashBoost * 0.72;
      const wakeScaleZ = 0.65 + speedFrac * 0.75 + dashBoost * 0.48;
      slot.wakeLeft.scale.set(wakeScaleX, 1, wakeScaleZ);
      slot.wakeRight.scale.set(wakeScaleX, 1, wakeScaleZ);

      // Sparkling water droplets glistening & falling off the raised paddle blade during active rowing!
      if (k.driverId !== null && k.paddleMode !== 'idle') {
        slot.paddlePivot.updateMatrixWorld(true);
        const raisedSide =
          k.paddleMode === 'turn-left'
            ? -1
            : k.paddleMode === 'turn-right'
              ? 1
              : Math.sin(k.paddlePhase) >= 0
                ? -1
                : 1;
        this.vBladeTip.set(0, 0, raisedSide * 54);
        slot.paddlePivot.localToWorld(this.vBladeTip);
        if (this.vBladeTip.y > 10) {
          for (let i = 0; i < 3; i++) {
            const dropU = (time * 3.8 + i * 0.33 + k.id * 0.7) % 1;
            const dy = dropU * dropU * Math.min(this.vBladeTip.y - 1.5, 26);
            this.addBlob(
              this.vBladeTip.x + Math.sin(i * 4.1 + time * 8) * 3.2,
              Math.max(1.5, this.vBladeTip.y - dy),
              this.vBladeTip.z + Math.cos(i * 3.7 + time * 8) * 3.2,
              1.6,
              2.2 + dropU * 2.2,
              1.6,
              i === 0 ? 0xffffff : 0xa5f3fc
            );
          }
        }
      }

      const boostTrail = k.dashTimer > 0 || k.plungeBoostTimer > 0 || k.inRapid || k.plungeTimer > 0 ? 1 : 0;
      if (boostTrail > 0) {
        const fx = Math.cos(k.angle);
        const fy = Math.sin(k.angle);
        const rx = -fy;
        const ry = fx;
        for (let i = 0; i < 8; i++) {
          const t = (time * 9.5 + i * 0.13 + k.id * 0.3) % 1;
          const along = 80 - t * 168;
          const side = i % 2 === 0 ? 1 : -1;
          const spread = 15 + t * 22;
          const wx = k.pos.x + fx * along + rx * side * spread;
          const wz = k.pos.y + fy * along + ry * side * spread;
          const sz = (1 - t * 0.62) * (k.plungeBoostTimer > 0 ? 7.6 : 6.4);
          this.addBlob(
            wx,
            k.z + 3.5 + Math.sin(t * Math.PI) * 8.5,
            wz,
            sz * 1.45,
            sz * 0.72,
            sz,
            i % 3 === 0 ? 0xffffff : 0x7ef3ff,
            k.angle
          );
        }
      }

      if (speed > 38 && k.plungeTimer <= 0) {
        const fx = Math.cos(k.angle);
        const fy = Math.sin(k.angle);
        const rx = -fy;
        const ry = fx;
        // Curling white bow wave moustache hugging the pointed bow tip!
        for (const side of [-1, 1]) {
          const bpx = k.pos.x + fx * 80 + rx * side * 9;
          const bpz = k.pos.y + fy * 80 + ry * side * 9;
          const bw = 4.2 + speedFrac * 4.2;
          this.addBlob(bpx, k.z + 2.2 + speedFrac * 2.4, bpz, bw * 1.9, bw * 0.55, bw * 0.9, 0xf2ffff, k.angle + side * 0.32);
        }
        // Bow spray beads & trailing foamy wake pearls along the sleek hull!
        for (let i = 0; i < 6; i++) {
          const u = (k.wakePhase * 0.42 + i * 0.166) % 1;
          const side = i % 2 === 0 ? 1 : -1;
          const bx = k.pos.x + fx * (76 - u * 162) + rx * side * (14 + u * 24);
          const bz = k.pos.y + fy * (76 - u * 162) + ry * side * (14 + u * 24);
          const sz = (3.0 + speedFrac * 3.2) * (1 - u * 0.68);
          this.addBlob(bx, k.z + 1.8 + (1 - u) * 3.8, bz, sz * 1.45, sz * 0.5, sz, i % 2 === 0 ? 0xf5ffff : 0xccf9ff, k.angle);
        }
      }
    }
    for (const [id, slot] of this.kayakSlots) {
      if (!activeIds.has(id)) slot.root.visible = false;
    }

    // 2. High-Pressure Water Gun Jets!
    for (const d of engine.darts) {
      if (!d.alive || !d.waterParkJet) continue;
      const a = d.angle;
      const isPower = Boolean(d.powerShot);
      const isMega = Boolean(d.megaShot);
      const w = (isPower ? WATERPARK.gun.power.widthMult : 1.05) * (isMega ? 1.52 : 1);
      const len = Math.min((isPower ? 64 : 44) * (isMega ? 1.3 : 1), Math.max(14, d.distanceTraveled * 0.55));
      const cx = d.pos.x - Math.cos(a) * len;
      const cz = d.pos.y - Math.sin(a) * len;
      const cy = d.z;
      this.addBlob(cx, cy, cz, len, 6.4 * w, 6.4 * w, isMega ? 0xff7a33 : isPower ? 0x0077ff : 0x0ea5e9, a);
      this.addBlob(cx, cy + 2.8 * w, cz, len * 0.94, 2.8 * w, 2.8 * w, isMega ? 0xffe066 : isPower ? 0x67f5ff : 0xd8ffff, a);
      if (isPower || isMega) {
        this.addBlob(cx, cy + 5.2, cz, len * 0.8, 2.0, 2.0, 0xffffff, a);
      }
      const dropCount = isMega ? 18 : isPower ? 14 : 7;
      for (let i = 0; i < dropCount; i++) {
        const r = (i * len * 2) / dropCount;
        const side = Math.cos(i * 6.3 + time * 18) * 7.5 * w;
        this.addBlob(
          d.pos.x - Math.cos(a) * r - Math.sin(a) * side,
          cy + Math.sin(i * 3.7 + time * 24) * 6.5 * w,
          d.pos.y - Math.sin(a) * r + Math.cos(a) * side,
          isMega ? 5.2 : 4.2,
          isMega ? 2.8 : 2.2,
          isMega ? 2.8 : 2.2,
          isMega ? (i % 2 === 0 ? 0xffd166 : 0x67f5ff) : isPower && i % 2 === 0 ? 0x38bdf8 : 0xbef8ff,
          a
        );
      }
    }

    // 3. Rising bubbles from KO'd submerged cats (no wetness on Water Park!)
    for (const p of engine.players) {
      const wp = p.waterpark;
      if (!wp) continue;
      if (p.hp <= 0 && wp.fellInWater && wp.fallSplashed && wp.fallTimer < 4.5) {
        const waterZ = getWaterElevation(engine.arena, p.pos, engine.whirlpoolState);
        for (let i = 0; i < 4; i++) {
          const u = (time * 1.4 + i * 0.25 + p.id) % 1;
          this.addBlob(
            p.pos.x + Math.cos(i * 2.1 + time * 2) * (10 + u * 10),
            waterZ + 2 + u * 18,
            p.pos.y + Math.sin(i * 2.1 + time * 2) * (10 + u * 10),
            2.4 * (1 - u * 0.5),
            2.4 * (1 - u * 0.5),
            2.4 * (1 - u * 0.5),
            0xe0ffff
          );
        }
      }
    }

    // 4. Expanding Water Splash Rings, Waterfall Plunge Plumes & Mine Geyser Columns
    while (this.splashSlots.length < engine.waterSplashes.length) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf0ffff,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedRingGeo, mat);
      mesh.position.y = 2.1;
      this.root.add(mesh);
      this.splashSlots.push({ mesh, mat });
    }
    for (let i = 0; i < this.splashSlots.length; i++) {
      const slot = this.splashSlots[i];
      const ev = engine.waterSplashes[i];
      if (!ev) {
        slot.mesh.visible = false;
        continue;
      }
      const evZ = ev.z ?? getWaterElevation(engine.arena, ev.pos, engine.whirlpoolState);
      const u = Math.max(0, Math.min(1, ev.timer / Math.max(0.01, ev.duration)));
      slot.mesh.visible = true;
      slot.mesh.position.set(ev.pos.x, evZ + 2.2, ev.pos.y);
      slot.mesh.scale.setScalar(ev.radius * (0.28 + u * 1.05));
      slot.mat.opacity =
        (1 - u) * (ev.kind === 'mine' || ev.kind === 'ko' || ev.kind === 'waterfall' || ev.kind === 'geyser' ? 0.94 : 0.72);
      slot.mat.color.setHex(
        ev.kind === 'fish'
          ? 0xfff3b0
          : ev.kind === 'geyser'
            ? 0xbcf8ff
            : ev.kind === 'waterfall'
              ? 0xe0fbff
              : 0xf0ffff
      );

      if (ev.kind === 'mine' || ev.kind === 'ko' || ev.kind === 'waterfall' || ev.kind === 'geyser') {
        const plumeCount = ev.kind === 'geyser' ? 28 : ev.kind === 'mine' ? 22 : ev.kind === 'waterfall' ? 22 : 12;
        const maxH = ev.kind === 'geyser' ? 145 : ev.kind === 'mine' ? 95 : ev.kind === 'waterfall' ? 94 : 52;
        const spread = ev.kind === 'geyser' ? 86 : ev.kind === 'mine' ? 46 : ev.kind === 'waterfall' ? 68 : 24;
        for (let k = 0; k < plumeCount; k++) {
          const ang = (k / plumeCount) * Math.PI * 2 + ev.id;
          const arc = Math.sin(u * Math.PI);
          const rad = spread * u * (0.35 + ((k * 17) % 10) / 14);
          const h = maxH * arc * (0.45 + ((k * 13) % 10) / 16);
          const sz = (ev.kind === 'geyser' ? 7.8 : ev.kind === 'mine' ? 7.5 : ev.kind === 'waterfall' ? 6.8 : 5.0) * (1 - u * 0.55);
          this.addBlob(
            ev.pos.x + Math.cos(ang) * rad,
            evZ + Math.max(2, h),
            ev.pos.y + Math.sin(ang) * rad,
            sz,
            sz * 1.45,
            sz,
            k % 2 === 0 ? 0xffffff : 0x7ef3ff
          );
        }
      }
    }

    // 5. Automatic Fish School (Telegraph Bubbles + Leaping 3D Fish Swirl at true water elevation!)
    const school = engine.fishSchool;
    if (school && (school.phase === 'warning' || school.phase === 'active')) {
      const schoolZ = getWaterElevation(engine.arena, school.pos, engine.whirlpoolState);
      this.schoolGroup.visible = true;
      this.schoolGroup.position.set(school.pos.x, schoolZ, school.pos.y);
      const isWarning = school.phase === 'warning';
      const fillFrac = isWarning ? 0.45 : Math.max(0.25, school.amount / Math.max(1, school.maxAmount));
      const pulse = 1 + 0.08 * Math.sin(school.pulsePhase);
      this.schoolOuterRing.scale.setScalar(pulse * (isWarning ? 0.88 : 1.05));
      this.schoolOuterMat.color.setHex(isWarning ? 0x99f6ff : 0xffe066);
      this.schoolOuterMat.opacity = isWarning ? 0.42 + 0.25 * Math.sin(time * 8) : 0.62;
      this.schoolInnerRing.scale.setScalar((0.7 + 0.3 * fillFrac) * (1 - 0.06 * Math.sin(school.pulsePhase)));
      this.schoolInnerMat.opacity = isWarning ? 0.22 : 0.45;

      // Warning rising bubbles
      if (isWarning) {
        for (let i = 0; i < 10; i++) {
          const u = (time * 1.6 + i * 0.19) % 1;
          const ang = i * 1.3 + time * 1.8;
          const r = 10 + (i % 4) * 10;
          this.addBlob(
            school.pos.x + Math.cos(ang) * r,
            schoolZ + 2 + u * 28,
            school.pos.y + Math.sin(ang) * r,
            3.2 * (1 - u * 0.4),
            3.2 * (1 - u * 0.4),
            3.2 * (1 - u * 0.4),
            0xd8fbff
          );
        }
      }

      const visibleCount = isWarning
        ? 0
        : Math.max(2, Math.ceil(this.schoolFish.length * fillFrac));
      for (let i = 0; i < this.schoolFish.length; i++) {
        const sf = this.schoolFish[i];
        sf.pivot.visible = i < visibleCount;
        if (!sf.pivot.visible) continue;
        const orbitAngle = time * 1.65 + (i / this.schoolFish.length) * Math.PI * 2;
        const orbitR = 24 + (i % 3) * 10;
        const leapCycle = (time * 0.95 + i * 0.37) % 1;
        const leaping = leapCycle < 0.55;
        const lu = leaping ? leapCycle / 0.55 : 0;
        const y = leaping ? -3 + Math.sin(lu * Math.PI) * 30 : -3.5 + Math.sin(time * 5 + i) * 2.5;
        const pitch = leaping ? (0.5 - lu) * 1.55 : 0;

        sf.pivot.position.set(Math.cos(orbitAngle) * orbitR, y, Math.sin(orbitAngle) * orbitR);
        sf.pivot.rotation.set(0, -orbitAngle - Math.PI / 2, pitch, 'YXZ');
        sf.tail.rotation.y = Math.sin(time * 18 + i * 2) * 0.45;
      }
    } else {
      this.schoolGroup.visible = false;
    }

    // 6. Random Surface Fish (Replaces Treat Sticks! Elevated cleanly on upper waterfall terrace too)
    for (let i = 0; i < engine.waterFish.length; i++) {
      const f = engine.waterFish[i];
      if (!this.fishSlots[i]) {
        this.fishSlots[i] = this.createSurfaceFishSlot(f.variant);
      }
      const slot = this.fishSlots[i];
      const fz = getWaterElevation(engine.arena, f.pos, engine.whirlpoolState);
      slot.group.visible = true;
      slot.group.position.set(f.pos.x, fz, f.pos.y);

      const spawnPop = f.spawnAnimTimer > 0 ? 1 - f.spawnAnimTimer / 0.35 : 1;
      const scaleFrac = (0.68 + 0.32 * (f.amount / Math.max(1, f.maxAmount))) * spawnPop;
      const hopCycle = (f.hopPhase * 0.28) % 1;
      const hop = hopCycle < 0.42 ? Math.sin((hopCycle / 0.42) * Math.PI) : 0;
      slot.fishPivot.position.set(0, 3 + hop * 18, 0);
      slot.fishPivot.rotation.set(0, -(f.angle + time * 0.9), (0.21 - hopCycle) * (hop > 0 ? 2.4 : 0), 'YXZ');
      slot.fishPivot.scale.setScalar(1.22 * scaleFrac);
      slot.tail.rotation.y = Math.sin(time * 16 + f.id) * 0.48;

      slot.halo.scale.setScalar((0.92 + 0.14 * Math.sin(f.pulsePhase)) * spawnPop);
      slot.haloMat.opacity = 0.48 + 0.22 * Math.sin(f.pulsePhase);
    }
    for (let i = engine.waterFish.length; i < this.fishSlots.length; i++) {
      this.fishSlots[i].group.visible = false;
    }

    // 7. Floating Naval Sea Mines (Replaces Water Balloons!)
    for (let i = 0; i < engine.bombs.length; i++) {
      const b = engine.bombs[i];
      if (!this.mineSlots[i]) this.mineSlots[i] = this.createSeaMineSlot();
      const slot = this.mineSlots[i];
      const bz = getWaterElevation(engine.arena, b.pos, engine.whirlpoolState);
      slot.group.visible = true;
      const spawnS = b.spawnAnimTimer > 0 ? 1 - b.spawnAnimTimer / 0.25 : 1;
      slot.group.position.set(b.pos.x, bz + Math.sin(time * 2.8 + b.id) * 2.2, b.pos.y);
      slot.group.rotation.set(
        Math.sin(time * 2.1 + b.id) * 0.12,
        time * 0.35 + b.id,
        Math.cos(time * 1.9 + b.id) * 0.12
      );
      slot.group.scale.setScalar(Math.max(0.05, spawnS));
      const blink = 0.5 + 0.5 * Math.sin(b.pulsePhase * 1.6);
      slot.beaconMat.emissiveIntensity = 0.75 + blink * 2.0;
      slot.ring.scale.setScalar(0.92 + blink * 0.25);
      slot.ringMat.opacity = 0.3 + blink * 0.35;
    }
    for (let i = engine.bombs.length; i < this.mineSlots.length; i++) {
      this.mineSlots[i].group.visible = false;
    }

    // 8. Floating Wooden Supply Crates & Tiered Whirlpool Mystery Blind Boxes!
    for (let i = 0; i < engine.boxes.length; i++) {
      const bx = engine.boxes[i];
      if (!this.crateSlots[i]) this.crateSlots[i] = this.createFloatingCrateSlot();
      const slot = this.crateSlots[i];
      const tier = bx.rewardTier ?? 1;
      if (slot.appliedTier !== tier) {
        slot.appliedTier = tier;
        if (tier === 3) {
          // Tier 3: Radiant Golden Abyss Jackpot Blind Box!
          slot.woodMat.color.setHex(0xffd60a);
          slot.woodMat.emissive.setHex(0x8a5200);
          slot.woodMat.emissiveIntensity = 0.52;
          slot.woodMat.roughness = 0.18;
          slot.woodMat.metalness = 0.48;
          slot.trimMat.color.setHex(0xfff9e6);
          slot.corkMat.color.setHex(0xff9f1c);
          slot.magicMat.color.setHex(0xffffff);
          slot.magicMat.emissive.setHex(0xffe066);
          slot.magicMat.emissiveIntensity = 1.9;
          slot.haloMat.color.setHex(0xffe066);
        } else if (tier === 2) {
          // Tier 2: Glossy Royal Amethyst Rare Blind Box!
          slot.woodMat.color.setHex(0x9333ea);
          slot.woodMat.emissive.setHex(0x4c1d95);
          slot.woodMat.emissiveIntensity = 0.42;
          slot.woodMat.roughness = 0.24;
          slot.woodMat.metalness = 0.28;
          slot.trimMat.color.setHex(0xffd166);
          slot.corkMat.color.setHex(0x38e8ff);
          slot.magicMat.color.setHex(0x99f6ff);
          slot.magicMat.emissive.setHex(0xc084fc);
          slot.magicMat.emissiveIntensity = 1.45;
          slot.haloMat.color.setHex(0xc084fc);
        } else {
          // Tier 1: Classic Warm Wooden Supply Crate
          slot.woodMat.color.setHex(0xc98b4e);
          slot.woodMat.emissive.setHex(0x000000);
          slot.woodMat.emissiveIntensity = 0;
          slot.woodMat.roughness = 0.72;
          slot.woodMat.metalness = 0;
          slot.trimMat.color.setHex(0x7c4b26);
          slot.corkMat.color.setHex(0xff6b57);
          slot.magicMat.color.setHex(0xffe066);
          slot.magicMat.emissive.setHex(0xc77dff);
          slot.magicMat.emissiveIntensity = 0.85;
        }
      }

      const bxz = getWaterElevation(engine.arena, bx.pos, engine.whirlpoolState);
      slot.group.visible = true;
      const spawnS = bx.spawnAnimTimer > 0 ? 1 - bx.spawnAnimTimer / 0.3 : 1;
      const tierScale = tier === 3 ? 1.26 : tier === 2 ? 1.12 : 1.0;
      const bobAmp = tier === 3 ? 3.2 : 2.0;
      slot.group.position.set(bx.pos.x, bxz + Math.sin(time * (2.5 + tier * 0.45) + bx.id) * bobAmp, bx.pos.y);
      slot.group.scale.setScalar(Math.max(0.05, spawnS * tierScale));
      slot.cratePivot.rotation.set(
        Math.sin(time * 1.8 + bx.id) * 0.1,
        bx.angle + Math.sin(time * 0.7 + bx.id) * 0.25 + (tier === 3 ? time * 0.55 : 0),
        Math.cos(time * 1.6 + bx.id) * 0.1
      );
      slot.sparklePivot.rotation.y = time * (1.6 + (tier - 1) * 1.1) + bx.id;
      slot.haloRing.visible = tier >= 2;
      if (tier >= 2) {
        const pulse = 0.5 + 0.5 * Math.sin(time * (tier === 3 ? 5.2 : 3.6) + bx.id);
        slot.haloRing.scale.setScalar(0.95 + pulse * 0.24);
        slot.haloMat.opacity = (tier === 3 ? 0.52 : 0.36) + pulse * 0.32;
      }
    }
    for (let i = engine.boxes.length; i < this.crateSlots.length; i++) {
      this.crateSlots[i].group.visible = false;
    }

    this.jetMesh.instanceMatrix.needsUpdate = true;
    if (this.jetMesh.instanceColor) this.jetMesh.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
    this.hullGeo.dispose();
    this.bladeGeo.dispose();
    this.wakeTex.dispose();
    this.sharedRingGeo.dispose();
    this.root.removeFromParent();
  }
}
