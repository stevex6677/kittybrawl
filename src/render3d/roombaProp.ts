import * as THREE from 'three';
import { ROOMBA_RIDE, RoombaBeats } from '../skills';

/**
 * Exquisite 3D designer robot vacuum ("Momo-Bot") for Momo's Vacuum Ride ultimate skill.
 *
 * Local frame (lives inside PlushCat3D.poseRoot, so +X = forward, +Y = up, +Z = right):
 * - Chassis radius = ROOMBA_RIDE.chassisRadiusLocal (26.5), top deck = ROOMBA_RIDE.deckHeightLocal (9.8).
 * - Multi-layered industrial design: Lathe-beveled brushed pearl-white upper shell, soft quilted
 *   cat-throne pad on the center deck, champagne-gold metallic trim ring, 360° glowing LED status
 *   ring, spring-loaded half-moon front bumper with glossy obsidian IR visor, front-mounted
 *   miniature LiDAR dome with visible spinning twin-lens optical rotor & sweeping floor scan fan,
 *   two counter-rotating 3-arm side sweeper brushes, recessed drive wheels, rear exhaust louvers,
 *   and a holographic summon/dismiss dock ring.
 */

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

/** High-resolution brushed pearl-white top deck with quilted cat-seat pad, seams, and touch controls. */
function createTopDeckTexture(): THREE.CanvasTexture {
  const S = 512;
  const cx = S / 2;
  const cy = S / 2;
  const R = S * 0.48;
  const [c, g] = makeCanvas(S, S);

  // Note: Three.js CylinderGeometry top cap UV maps +X (world front) to +U (canvas right? Actually
  // let's orient the cap mesh with rotation.y so canvas +X = model +X!).
  // Base warm pearl-ivory gradient
  const baseGrad = g.createRadialGradient(cx - 24, cy - 28, 12, cx, cy, R);
  baseGrad.addColorStop(0, '#fcfaf5');
  baseGrad.addColorStop(0.55, '#f2eee6');
  baseGrad.addColorStop(0.88, '#e4dfd5');
  baseGrad.addColorStop(1, '#d5cfc4');
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, S, S);

  // Subtle concentric micro-brushed aluminum/ceramic finish rings
  for (let r = 24; r < R; r += 3.5) {
    g.strokeStyle = r % 7 < 3.5 ? 'rgba(255,255,255,0.22)' : 'rgba(130,122,110,0.06)';
    g.lineWidth = 1;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }

  // Outer panel bevel seam
  g.strokeStyle = 'rgba(95, 92, 86, 0.34)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, R * 0.91, 0, Math.PI * 2);
  g.stroke();

  // Rear dustbin hatch seam arc (-X = left side of texture)
  g.strokeStyle = 'rgba(110, 105, 98, 0.38)';
  g.lineWidth = 2.4;
  g.beginPath();
  g.arc(cx, cy, R * 0.78, Math.PI * 0.68, Math.PI * 1.32);
  g.stroke();

  // Dustbin latch detail on rear (-X)
  g.fillStyle = '#c8c2b6';
  g.strokeStyle = 'rgba(80, 76, 70, 0.45)';
  g.lineWidth = 2;
  g.beginPath();
  g.roundRect(cx - R * 0.87, cy - 22, 16, 44, 6);
  g.fill();
  g.stroke();

  // Soft plush non-slip cat-throne mat in center-rear (where Momo's paws sit)
  const padX = cx - 22;
  const padY = cy;
  const padR = R * 0.56;
  const padGrad = g.createRadialGradient(padX - 16, padY - 16, 8, padX, padY, padR);
  padGrad.addColorStop(0, '#eef1f5');
  padGrad.addColorStop(0.75, '#dfe4ec');
  padGrad.addColorStop(1, '#cfd6e1');
  g.fillStyle = padGrad;
  g.beginPath();
  g.arc(padX, padY, padR, 0, Math.PI * 2);
  g.fill();

  // Subtle stitched quilting ring on the cat mat
  g.save();
  g.setLineDash([7, 5]);
  g.strokeStyle = 'rgba(110, 122, 140, 0.42)';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(padX, padY, padR - 8, 0, Math.PI * 2);
  g.stroke();
  g.restore();

  // Embossed silver cat-paw emblem in the center of the sitting mat
  g.save();
  g.translate(padX, padY);
  g.rotate(Math.PI / 2); // toes point toward +X (right in canvas)
  g.fillStyle = 'rgba(128, 140, 158, 0.28)';
  g.beginPath();
  g.ellipse(0, 10, 20, 16, 0, 0, Math.PI * 2);
  g.fill();
  for (const [dx, dy, ang] of [
    [-22, -10, -0.35],
    [-8, -22, -0.12],
    [8, -22, 0.12],
    [22, -10, 0.35],
  ] as const) {
    g.beginPath();
    g.ellipse(dx, dy, 7.5, 10, ang, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();

  // Sleek dark-glass capacitive button bar ahead of the mat (+X side, behind front LiDAR dome)
  const barX = cx + 82;
  const barY = cy;
  g.fillStyle = '#1b2029';
  g.strokeStyle = 'rgba(218, 192, 144, 0.65)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.roundRect(barX - 16, barY - 46, 32, 92, 16);
  g.fill();
  g.stroke();

  // 3 illuminated capacitive micro-icons (HOME, POWER/CLEAN, SPOT)
  // Top: Home house
  g.strokeStyle = '#7de8ff';
  g.lineWidth = 2.2;
  g.beginPath();
  g.moveTo(barX - 6, barY - 26);
  g.lineTo(barX + 1, barY - 33);
  g.lineTo(barX + 7, barY - 26);
  g.stroke();
  g.strokeRect(barX - 4, barY - 26, 9, 7);

  // Center: Glowing Power ring
  g.strokeStyle = '#38f2d8';
  g.lineWidth = 2.6;
  g.beginPath();
  g.arc(barX, barY, 8.5, 0.45, Math.PI * 2 - 0.45);
  g.stroke();
  g.beginPath();
  g.moveTo(barX + 2, barY);
  g.lineTo(barX + 10, barY);
  g.stroke();

  // Bottom: Spot target
  g.strokeStyle = '#ffd166';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(barX, barY + 27, 6.5, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#ffd166';
  g.beginPath();
  g.arc(barX, barY + 27, 2.3, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Holographic summon/dismiss tech ring texture on the floor. */
function createDockRingTexture(): THREE.CanvasTexture {
  const S = 256;
  const cx = S / 2;
  const cy = S / 2;
  const [c, g] = makeCanvas(S, S);
  g.clearRect(0, 0, S, S);

  // Outer dashed neon tech ring
  g.strokeStyle = 'rgba(56, 242, 216, 0.95)';
  g.lineWidth = 7;
  g.setLineDash([22, 12]);
  g.beginPath();
  g.arc(cx, cy, 114, 0, Math.PI * 2);
  g.stroke();

  // Inner solid fine ring
  g.setLineDash([]);
  g.strokeStyle = 'rgba(186, 252, 244, 0.85)';
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, 98, 0, Math.PI * 2);
  g.stroke();

  // Soft radial glow halo
  const halo = g.createRadialGradient(cx, cy, 70, cx, cy, 126);
  halo.addColorStop(0, 'rgba(56, 242, 216, 0)');
  halo.addColorStop(0.75, 'rgba(56, 242, 216, 0.28)');
  halo.addColorStop(1, 'rgba(56, 242, 216, 0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(cx, cy, 126, 0, Math.PI * 2);
  g.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft translucent radial cyan floor scan wedge projected ahead of the LiDAR turret. */
function createScanFanTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, g] = makeCanvas(S, S);
  g.clearRect(0, 0, S, S);
  const cx = S / 2;
  const cy = S / 2;
  const grad = g.createRadialGradient(cx, cy, 8, cx, cy, S * 0.48);
  grad.addColorStop(0, 'rgba(72, 248, 224, 0.42)');
  grad.addColorStop(0.55, 'rgba(56, 242, 216, 0.16)');
  grad.addColorStop(0.92, 'rgba(56, 242, 216, 0.04)');
  grad.addColorStop(1, 'rgba(56, 242, 216, 0)');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(cx, cy);
  g.arc(cx, cy, S * 0.48, -0.46, 0.46);
  g.closePath();
  g.fill();

  // Crisp leading laser line
  g.strokeStyle = 'rgba(170, 255, 245, 0.65)';
  g.lineWidth = 2.5;
  g.beginPath();
  g.moveTo(cx, cy);
  g.lineTo(cx + Math.cos(0.42) * S * 0.46, cy + Math.sin(0.42) * S * 0.46);
  g.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft cyan suction underglow texture beneath the Roomba chassis. */
function createUnderglowTexture(): THREE.CanvasTexture {
  const S = 128;
  const [c, g] = makeCanvas(S, S);
  const cx = S / 2;
  const cy = S / 2;
  const grad = g.createRadialGradient(cx, cy, 20, cx, cy, 62);
  grad.addColorStop(0, 'rgba(56, 242, 216, 0.12)');
  grad.addColorStop(0.72, 'rgba(56, 242, 216, 0.42)');
  grad.addColorStop(1, 'rgba(56, 242, 216, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface RoombaPropInputs {
  beats: RoombaBeats;
  /** Planar ground speed (px/s) for wheel & sweeper brush RPM */
  speed: number;
  /** -1..+1 lateral turn rate / lean */
  turnLean: number;
  /** True while turbo dashing on the Roomba */
  dashing: boolean;
  /** Seconds since the last bumper impact */
  bumpAge: number;
  dt: number;
  time: number;
}

export class RoombaProp {
  public readonly root = new THREE.Group();
  /** Tilted/suspended body shell carrying bumper, deck, LiDAR, brushes & LEDs */
  private readonly chassis = new THREE.Group();
  /** Spring-loaded half-moon front bumper (recoils along -X on impact) */
  private readonly bumperGroup = new THREE.Group();
  /** Spinning internal twin-lens LiDAR rotor */
  private readonly lidarRotor = new THREE.Group();
  /** Sweeping translucent LiDAR floor scan wedge */
  private readonly scanFan: THREE.Mesh;
  /** Counter-rotating 3-arm side sweeper brushes */
  private readonly brushL = new THREE.Group();
  private readonly brushR = new THREE.Group();
  /** Recessed rubber drive wheels */
  private readonly wheelL: THREE.Mesh;
  private readonly wheelR: THREE.Mesh;
  /** Glowing 360° recessed LED status ring + top LiDAR status pip */
  private readonly ledMat: THREE.MeshStandardMaterial;
  /** Floor suction underglow disc */
  private readonly underglow: THREE.Mesh;
  private readonly underglowMat: THREE.MeshBasicMaterial;
  /** Holographic summon/dismiss dock ring on the floor */
  private readonly dockRing: THREE.Mesh;
  private readonly dockRingMat: THREE.MeshBasicMaterial;

  private readonly disposables: { dispose: () => void }[] = [];
  private brushPhase = 0;
  private wheelPhase = 0;
  private prevSpeed = 0;
  private pitchSmooth = 0;
  private rollSmooth = 0;

  private readonly colCyan = new THREE.Color('#38f2d8');
  private readonly colTurbo = new THREE.Color('#aef9ff');
  private readonly colAmber = new THREE.Color('#ff7b00');
  private readonly colTmp = new THREE.Color();

  constructor() {
    this.root.name = 'momo-roomba-prop';
    this.root.visible = false;
    this.root.add(this.chassis);

    const R = ROOMBA_RIDE.chassisRadiusLocal; // 26.5
    const H = ROOMBA_RIDE.deckHeightLocal; // 9.8

    // Shared tactile materials
    const darkMatteMat = new THREE.MeshStandardMaterial({
      color: '#242830',
      roughness: 0.78,
      metalness: 0.14,
    });
    const bumperMetalMat = new THREE.MeshStandardMaterial({
      color: '#383e4a',
      roughness: 0.36,
      metalness: 0.42,
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: '#191c22',
      roughness: 0.9,
      metalness: 0.04,
    });
    const visorGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#0c1118',
      roughness: 0.12,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
    });
    const pearlShellMat = new THREE.MeshPhysicalMaterial({
      color: '#f3efe7',
      roughness: 0.34,
      metalness: 0.05,
      clearcoat: 0.42,
      clearcoatRoughness: 0.25,
    });
    const champagneMat = new THREE.MeshStandardMaterial({
      color: '#d9be92',
      roughness: 0.26,
      metalness: 0.78,
    });
    const topDeckTex = createTopDeckTexture();
    const topDeckMat = new THREE.MeshPhysicalMaterial({
      map: topDeckTex,
      roughness: 0.44,
      metalness: 0.04,
      clearcoat: 0.28,
      clearcoatRoughness: 0.32,
    });
    this.ledMat = new THREE.MeshStandardMaterial({
      color: '#38f2d8',
      emissive: '#38f2d8',
      emissiveIntensity: 1.65,
      roughness: 0.2,
      metalness: 0.1,
    });
    const bristleMat = new THREE.MeshStandardMaterial({
      color: '#252b34',
      roughness: 0.72,
      metalness: 0.1,
    });
    const bristleTipMat = new THREE.MeshStandardMaterial({
      color: '#4de8d4',
      emissive: '#167d70',
      emissiveIntensity: 0.35,
      roughness: 0.55,
    });
    const lidarGlassMat = new THREE.MeshPhysicalMaterial({
      color: '#0f1822',
      roughness: 0.1,
      metalness: 0.1,
      transparent: true,
      opacity: 0.72,
      clearcoat: 1.0,
    });
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#7efce8',
      emissive: '#38f2d8',
      emissiveIntensity: 2.1,
      roughness: 0.15,
      metalness: 0.4,
    });
    this.disposables.push(
      darkMatteMat,
      bumperMetalMat,
      rubberMat,
      visorGlassMat,
      pearlShellMat,
      champagneMat,
      topDeckTex,
      topDeckMat,
      this.ledMat,
      bristleMat,
      bristleTipMat,
      lidarGlassMat,
      lensMat
    );

    // -------------------------------------------------------------------------
    // 1. Floor Suction Underglow & Holographic Summon Dock Ring
    // -------------------------------------------------------------------------
    const underTex = createUnderglowTexture();
    const underGeo = new THREE.PlaneGeometry(R * 2.55, R * 2.55);
    this.underglowMat = new THREE.MeshBasicMaterial({
      map: underTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.underglow = new THREE.Mesh(underGeo, this.underglowMat);
    this.underglow.rotation.x = -Math.PI / 2;
    this.underglow.position.y = 0.35;
    this.root.add(this.underglow);
    this.disposables.push(underTex, underGeo, this.underglowMat);

    const dockTex = createDockRingTexture();
    const dockGeo = new THREE.PlaneGeometry(R * 2.95, R * 2.95);
    this.dockRingMat = new THREE.MeshBasicMaterial({
      map: dockTex,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.dockRing = new THREE.Mesh(dockGeo, this.dockRingMat);
    this.dockRing.rotation.x = -Math.PI / 2;
    this.dockRing.position.y = 0.5;
    this.root.add(this.dockRing);
    this.disposables.push(dockTex, dockGeo, this.dockRingMat);

    // -------------------------------------------------------------------------
    // 2. Sculpted Lathe Lower Undercarriage & Beveled Upper Pearl-White Body
    // -------------------------------------------------------------------------
    // Lower matte technical skirt (y = 1.0..4.2)
    const skirtPts = [
      new THREE.Vector2(R * 0.72, 1.0),
      new THREE.Vector2(R * 0.91, 1.4),
      new THREE.Vector2(R * 0.96, 2.4),
      new THREE.Vector2(R * 0.96, 4.3),
      new THREE.Vector2(R * 0.88, 4.3),
    ];
    const skirtGeo = new THREE.LatheGeometry(skirtPts, 48);
    const skirtMesh = new THREE.Mesh(skirtGeo, darkMatteMat);
    skirtMesh.castShadow = true;
    skirtMesh.receiveShadow = true;
    this.chassis.add(skirtMesh);
    this.disposables.push(skirtGeo);

    // Beveled injection-molded upper pearl-white shell (y = 4.0..H)
    const bodyPts = [
      new THREE.Vector2(R * 0.93, 4.0),
      new THREE.Vector2(R * 0.975, 4.8),
      new THREE.Vector2(R * 0.985, 7.6),
      new THREE.Vector2(R * 0.955, 8.9),
      new THREE.Vector2(R * 0.905, H - 0.15),
      new THREE.Vector2(R * 0.85, H - 0.15),
    ];
    const bodyGeo = new THREE.LatheGeometry(bodyPts, 48);
    const bodyMesh = new THREE.Mesh(bodyGeo, pearlShellMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.chassis.add(bodyMesh);
    this.disposables.push(bodyGeo);

    // Flat top deck disc with high-res brushed pearl-white + cat-pad texture
    const deckGeo = new THREE.CircleGeometry(R * 0.91, 48);
    deckGeo.rotateX(-Math.PI / 2);
    const deckMesh = new THREE.Mesh(deckGeo, topDeckMat);
    deckMesh.position.y = H;
    deckMesh.receiveShadow = true;
    this.chassis.add(deckMesh);
    this.disposables.push(deckGeo);

    // Champagne-gold metallic inlay ring circling the top bevel
    const goldRingGeo = new THREE.TorusGeometry(R * 0.905, 0.42, 10, 56);
    goldRingGeo.rotateX(Math.PI / 2);
    const goldRing = new THREE.Mesh(goldRingGeo, champagneMat);
    goldRing.position.y = H - 0.08;
    this.chassis.add(goldRing);
    this.disposables.push(goldRingGeo);

    // Recessed glowing 360° LED Status Ring right inside the upper shoulder groove
    const ledRingGeo = new THREE.TorusGeometry(R * 0.975, 0.36, 10, 56);
    ledRingGeo.rotateX(Math.PI / 2);
    const ledRing = new THREE.Mesh(ledRingGeo, this.ledMat);
    ledRing.position.y = 8.45;
    this.chassis.add(ledRing);
    this.disposables.push(ledRingGeo);

    // Rear recessed exhaust louvers & chrome charging contacts (-X)
    const ventFrameGeo = new THREE.BoxGeometry(1.6, 2.8, 12.6);
    const ventFrame = new THREE.Mesh(ventFrameGeo, darkMatteMat);
    ventFrame.position.set(-R * 0.96, 6.0, 0);
    this.chassis.add(ventFrame);
    const slatGeo = new THREE.BoxGeometry(1.9, 0.34, 11.4);
    for (let i = -2; i <= 2; i++) {
      const slat = new THREE.Mesh(slatGeo, bumperMetalMat);
      slat.position.set(-R * 0.97, 6.0 + i * 0.52, 0);
      this.chassis.add(slat);
    }
    const chargePadGeo = new THREE.BoxGeometry(0.9, 1.2, 2.2);
    for (const side of [-1, 1]) {
      const pad = new THREE.Mesh(chargePadGeo, champagneMat);
      pad.position.set(-R * 0.95, 3.0, side * 5.2);
      this.chassis.add(pad);
    }
    this.disposables.push(ventFrameGeo, slatGeo, chargePadGeo);

    // Recessed rubberized treaded drive wheels (spin with ground speed)
    const wheelGeo = new THREE.CylinderGeometry(3.2, 3.2, 2.2, 18);
    wheelGeo.rotateX(Math.PI / 2);
    this.wheelL = new THREE.Mesh(wheelGeo, rubberMat);
    this.wheelL.position.set(-2.0, 3.2, -R * 0.84);
    this.wheelR = new THREE.Mesh(wheelGeo, rubberMat);
    this.wheelR.position.set(-2.0, 3.2, R * 0.84);
    this.chassis.add(this.wheelL, this.wheelR);
    this.disposables.push(wheelGeo);

    // -------------------------------------------------------------------------
    // 3. Spring-Loaded Half-Moon Front Bumper (+X arc, physically recoils!)
    // -------------------------------------------------------------------------
    // Note: CylinderGeometry theta=0 is +Z, theta=PI/2 is +X!
    // Front 196° arc centered on +X (theta from PI/2 - 1.71 to PI/2 + 1.71).
    const arcLen = Math.PI * 1.08;
    const arcStart = Math.PI / 2 - arcLen / 2;
    const bumperShellGeo = new THREE.CylinderGeometry(
      R * 1.03,
      R * 1.015,
      5.2,
      36,
      1,
      true,
      arcStart,
      arcLen
    );
    const bumperShell = new THREE.Mesh(bumperShellGeo, bumperMetalMat);
    bumperShell.position.y = 4.9;
    bumperShell.castShadow = true;
    this.bumperGroup.add(bumperShell);

    // Top bevel cap of the front bumper
    const bumperCapGeo = new THREE.RingGeometry(R * 0.96, R * 1.03, 36, 1, -arcLen / 2, arcLen);
    bumperCapGeo.rotateX(-Math.PI / 2);
    const bumperCap = new THREE.Mesh(bumperCapGeo, bumperMetalMat);
    bumperCap.position.y = 7.5;
    this.bumperGroup.add(bumperCap);

    // Soft matte silicone lower bumper lip
    const lipGeo = new THREE.CylinderGeometry(
      R * 1.038,
      R * 1.032,
      1.25,
      36,
      1,
      true,
      arcStart,
      arcLen
    );
    const lipMesh = new THREE.Mesh(lipGeo, rubberMat);
    lipMesh.position.y = 2.65;
    this.bumperGroup.add(lipMesh);

    // Glossy obsidian IR obstacle-sensor visor across the front nose (+X)
    const visorArc = Math.PI * 0.56;
    const visorGeo = new THREE.CylinderGeometry(
      R * 1.045,
      R * 1.045,
      2.2,
      24,
      1,
      true,
      Math.PI / 2 - visorArc / 2,
      visorArc
    );
    const visorMesh = new THREE.Mesh(visorGeo, visorGlassMat);
    visorMesh.position.y = 5.1;
    this.bumperGroup.add(visorMesh);

    // Tiny front obstacle-sensor emitter LED in the center of the visor
    const noseLedGeo = new THREE.BoxGeometry(0.5, 0.55, 2.8);
    const noseLed = new THREE.Mesh(noseLedGeo, this.ledMat);
    noseLed.position.set(R * 1.048, 5.1, 0);
    this.bumperGroup.add(noseLed);

    this.chassis.add(this.bumperGroup);
    this.disposables.push(bumperShellGeo, bumperCapGeo, lipGeo, visorGeo, noseLedGeo);

    // -------------------------------------------------------------------------
    // 4. Front-Mounted Miniature LiDAR Navigation Turret (ahead of Momo's paws!)
    // -------------------------------------------------------------------------
    const lidarGroup = new THREE.Group();
    lidarGroup.position.set(R * 0.72, H, 0); // x = +19.1, well ahead of Momo's front paws

    const lidarBaseGeo = new THREE.CylinderGeometry(4.6, 5.2, 0.85, 28);
    const lidarBase = new THREE.Mesh(lidarBaseGeo, champagneMat);
    lidarBase.position.y = 0.42;
    lidarGroup.add(lidarBase);

    const lidarWinGeo = new THREE.CylinderGeometry(4.35, 4.35, 2.2, 28, 1, true);
    const lidarWin = new THREE.Mesh(lidarWinGeo, lidarGlassMat);
    lidarWin.position.y = 1.9;
    lidarGroup.add(lidarWin);

    // Internal spinning twin-lens optical rotor
    const rotorHubGeo = new THREE.CylinderGeometry(2.3, 2.3, 1.85, 16);
    const rotorHub = new THREE.Mesh(rotorHubGeo, darkMatteMat);
    this.lidarRotor.add(rotorHub);
    const lensBarrelGeo = new THREE.CylinderGeometry(0.85, 0.85, 1.6, 12);
    lensBarrelGeo.rotateZ(Math.PI / 2);
    const lensEyeGeo = new THREE.CircleGeometry(0.68, 12);
    lensEyeGeo.rotateY(Math.PI / 2);
    for (const dir of [-1, 1]) {
      const barrel = new THREE.Mesh(lensBarrelGeo, champagneMat);
      barrel.position.set(dir * 2.2, 0, 0);
      this.lidarRotor.add(barrel);
      const eye = new THREE.Mesh(lensEyeGeo, lensMat);
      eye.position.set(dir * 3.04, 0, 0);
      if (dir < 0) eye.rotation.y = -Math.PI / 2;
      this.lidarRotor.add(eye);
    }
    this.lidarRotor.position.y = 1.9;
    lidarGroup.add(this.lidarRotor);

    // Brushed pearl-white LiDAR cap dome with champagne rim & glowing center beacon
    const capGeo = new THREE.CylinderGeometry(4.2, 4.65, 1.0, 28);
    const capMesh = new THREE.Mesh(capGeo, pearlShellMat);
    capMesh.position.y = 3.45;
    capMesh.castShadow = true;
    lidarGroup.add(capMesh);

    const capRimGeo = new THREE.TorusGeometry(4.42, 0.22, 8, 28);
    capRimGeo.rotateX(Math.PI / 2);
    const capRim = new THREE.Mesh(capRimGeo, champagneMat);
    capRim.position.y = 3.1;
    lidarGroup.add(capRim);

    const beaconGeo = new THREE.CylinderGeometry(1.1, 1.1, 0.2, 16);
    const beacon = new THREE.Mesh(beaconGeo, this.ledMat);
    beacon.position.y = 3.98;
    lidarGroup.add(beacon);

    this.chassis.add(lidarGroup);
    this.disposables.push(
      lidarBaseGeo,
      lidarWinGeo,
      rotorHubGeo,
      lensBarrelGeo,
      lensEyeGeo,
      capGeo,
      capRimGeo,
      beaconGeo
    );

    // Translucent cyan LiDAR scan fan sweeping ahead on the floor
    const scanTex = createScanFanTexture();
    const scanGeo = new THREE.PlaneGeometry(R * 3.2, R * 3.2);
    const scanMat = new THREE.MeshBasicMaterial({
      map: scanTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.scanFan = new THREE.Mesh(scanGeo, scanMat);
    this.scanFan.rotation.x = -Math.PI / 2;
    this.scanFan.position.set(R * 0.72, 0.75, 0);
    this.root.add(this.scanFan);
    this.disposables.push(scanTex, scanGeo, scanMat);

    // -------------------------------------------------------------------------
    // 5. Two Counter-Rotating 3-Arm Side Sweeper Brushes (Front-Left & Front-Right)
    // -------------------------------------------------------------------------
    const hubGeo = new THREE.CylinderGeometry(2.1, 2.3, 1.0, 14);
    const screwGeo = new THREE.CylinderGeometry(0.65, 0.65, 1.15, 10);
    const armGeo = new THREE.BoxGeometry(10.5, 0.42, 1.15);
    const tipGeo = new THREE.BoxGeometry(3.4, 0.46, 1.65);
    this.disposables.push(hubGeo, screwGeo, armGeo, tipGeo);

    const buildBrush = (group: THREE.Group, side: -1 | 1) => {
      const hub = new THREE.Mesh(hubGeo, darkMatteMat);
      const screw = new THREE.Mesh(screwGeo, champagneMat);
      group.add(hub, screw);
      for (let i = 0; i < 3; i++) {
        const armPivot = new THREE.Group();
        armPivot.rotation.y = (i * Math.PI * 2) / 3;
        const arm = new THREE.Mesh(armGeo, bristleMat);
        arm.position.set(5.4, -0.1, side * 0.6);
        arm.rotation.y = -side * 0.16;
        const tip = new THREE.Mesh(tipGeo, bristleTipMat);
        tip.position.set(10.8, -0.15, side * 1.45);
        tip.rotation.y = -side * 0.24;
        armPivot.add(arm, tip);
        group.add(armPivot);
      }
      group.position.set(R * 0.62, 1.55, side * R * 0.68);
      this.chassis.add(group);
    };
    buildBrush(this.brushL, -1);
    buildBrush(this.brushR, 1);
  }

  public update(inp: RoombaPropInputs): void {
    const { beats, speed, turnLean, dashing, bumpAge, dt, time } = inp;
    const vis = beats.botScale > 0.005;
    this.root.visible = vis;
    if (!vis) {
      this.prevSpeed = 0;
      return;
    }

    // Pop-in / power-down scale with slight elastic squash-and-stretch
    const sc = beats.botScale;
    this.chassis.scale.set(sc, sc * (0.85 + 0.15 * Math.min(1, sc)), sc);

    // Brushless motor subtle micro-hum + acceleration pitch + turn banking
    const accel = dt > 1e-4 ? THREE.MathUtils.clamp((speed - this.prevSpeed) / (dt * 900), -1, 1) : 0;
    this.prevSpeed = speed;
    const targetPitch = -accel * 0.065 - (dashing ? 0.055 : 0);
    const targetRoll = THREE.MathUtils.clamp(turnLean, -1, 1) * 0.075;
    const kLerp = 1 - Math.exp(-Math.min(0.05, dt) * 14);
    this.pitchSmooth += (targetPitch - this.pitchSmooth) * kLerp;
    this.rollSmooth += (targetRoll - this.rollSmooth) * kLerp;
    const hum = Math.sin(time * 48) * (0.06 + 0.05 * Math.min(1, speed / 300));
    this.chassis.position.y = hum;
    this.chassis.rotation.set(this.rollSmooth, 0, this.pitchSmooth);

    // Physical spring-loaded front bumper recoil on opponent/wall/box impact
    if (bumpAge >= 0 && bumpAge < 0.32) {
      const u = bumpAge / 0.32;
      const recoil = Math.exp(-u * 5.5) * Math.cos(u * Math.PI * 2.5);
      this.bumperGroup.position.x = -2.4 * Math.max(-0.25, recoil);
    } else {
      this.bumperGroup.position.x = 0;
    }

    // Spin twin-lens LiDAR rotor continuously + sweep translucent floor scan fan
    this.lidarRotor.rotation.y = time * 10.5;
    this.scanFan.rotation.z = Math.sin(time * 3.6) * 0.55;
    this.scanFan.scale.setScalar(sc);
    (this.scanFan.material as THREE.MeshBasicMaterial).opacity =
      (0.32 + 0.18 * Math.min(1, speed / 260) + (dashing ? 0.22 : 0)) * Math.min(1, sc);

    // Counter-rotating 3-arm side sweeper brushes & drive wheels
    const speedRatio = Math.min(1.5, speed / 260);
    const brushRpm = 11 + speedRatio * 14 + (dashing ? 12 : 0);
    this.brushPhase += dt * brushRpm;
    this.brushL.rotation.y = this.brushPhase;
    this.brushR.rotation.y = -this.brushPhase;

    this.wheelPhase += dt * (speed / 28);
    this.wheelL.rotation.z = -this.wheelPhase;
    this.wheelR.rotation.z = -this.wheelPhase;

    // LED status ring color state machine (impact flash > low battery > turbo dash > cyan pulse)
    const impactFlash = bumpAge >= 0 && bumpAge < 0.36 ? Math.exp(-bumpAge * 8) : 0;
    const lowPulse =
      beats.lowBattery > 0 ? 0.5 + 0.5 * Math.sin(time * (14 + beats.lowBattery * 10)) : 0;
    if (impactFlash > 0.08) {
      this.colTmp.copy(this.colCyan).lerp(this.colAmber, impactFlash);
      this.ledMat.emissiveIntensity = 1.7 + impactFlash * 1.6;
    } else if (beats.lowBattery > 0) {
      this.colTmp.copy(this.colCyan).lerp(this.colAmber, 0.35 + 0.65 * lowPulse);
      this.ledMat.emissiveIntensity = 1.4 + lowPulse * 1.1;
    } else if (dashing) {
      this.colTmp.copy(this.colTurbo);
      this.ledMat.emissiveIntensity = 2.6;
    } else {
      const pulse = 0.5 + 0.5 * Math.sin(time * 4.5);
      this.colTmp.copy(this.colCyan);
      this.ledMat.emissiveIntensity = 1.35 + pulse * 0.55;
    }
    this.ledMat.color.copy(this.colTmp);
    this.ledMat.emissive.copy(this.colTmp);

    // Floor suction underglow scales with speed & dash
    this.underglow.scale.setScalar(sc * (0.96 + 0.08 * Math.sin(time * 9) + (dashing ? 0.14 : 0)));
    this.underglowMat.opacity = (0.3 + 0.25 * speedRatio + (dashing ? 0.25 : 0)) * Math.min(1, sc);
    this.underglowMat.color.copy(this.colTmp);

    // Holographic summon/dismiss dock ring
    const dr = beats.dockRing;
    this.dockRing.visible = dr > 0.01;
    if (this.dockRing.visible) {
      this.dockRing.rotation.z = time * 2.4;
      this.dockRing.scale.setScalar(0.75 + 0.42 * (1 - dr));
      this.dockRingMat.opacity = dr * 0.9;
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
