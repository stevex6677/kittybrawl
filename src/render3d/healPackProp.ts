import * as THREE from 'three';
import { roundStrapPath, STRAP_LINES, STRAP_POINTS, STRAP_X, type BackFit } from './backFit';
import { vestClearance, vestHeight, VEST_AXIS_Y } from './shieldVestProp';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

/**
 * Classic white & red-cross 3D pet medical backpack worn on a cat's back
 * whenever the cat carries a persistent Healing Pack reserve.
 *
 * Local coordinate frame (`group` sits on the cat's dorsal surface):
 * - Origin `(0, 0, 0)` = bottom center resting flush on the cat's back fur
 * - `+X` = forward (toward head / shoulders)
 * - `+Y` = dorsal normal (upward off the back)
 * - `+Z` = cat's right side (`-Z` = cat's left side)
 */
export interface HealPackUpdateInput {
  hasPack: boolean;
  /** 0..1 fraction of remaining healing pool */
  fillRatio: number;
  /** True during the final few seconds before the pack expires unused */
  expiringSoon?: boolean;
  isHealing: boolean;
  alive: boolean;
  /** 0..1 normalized horizontal movement speed */
  speedRatio: number;
  /** Vertical velocity (world units/s) for jump bob inertia */
  vz: number;
  /** 0..1 hurt flash factor */
  hurt: number;
  /** 0..1 supine roll factor (e.g. Coco's Bunny Kick) so the pack tucks cleanly away */
  supineBlend: number;
  /** The breed's measured back (null = plain round body) */
  backFit: BackFit | null;
  /** Where the two straps run around the posed body this frame (null = plain round body) */
  strapPath: Float32Array | null;
  /** Sideways stretch of the shield vest under the pack, or 0 without one */
  vestWidth: number;
  dt: number;
  time: number;
}

/**
 * Builds a soft, plush rounded-pillow box geometry (like a stuffed fabric pet backpack)
 * centered in X/Z with its bottom resting at `y = 0` and top at `y = height`.
 */
function buildPillowPackGeometry(
  lengthX: number,
  heightY: number,
  widthZ: number,
  bevelPower = 2.6
): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(1, 1, 1, 12, 8, 12);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const hx = lengthX * 0.5;
  const hy = heightY * 0.5;
  const hz = widthZ * 0.5;

  for (let i = 0; i < pos.count; i++) {
    // Normalize cube vertex to [-1, 1]^3
    const ux = pos.getX(i) * 2;
    const uy = pos.getY(i) * 2;
    const uz = pos.getZ(i) * 2;

    // Superellipsoid mapping: smooth rounded edges & gently domed lid, flatter bottom
    const ax = Math.abs(ux);
    const ay = Math.abs(uy);
    const az = Math.abs(uz);
    const norm = Math.pow(
      Math.pow(ax, bevelPower) + Math.pow(ay, bevelPower) + Math.pow(az, bevelPower),
      1 / bevelPower
    );
    const s = norm > 1e-5 ? 1 / Math.max(1, norm) : 1;

    // Blend slightly toward box so corners stay backpack-shaped (not a pure egg)
    const bx = THREE.MathUtils.lerp(ux, ux * s, 0.72);
    const by = THREE.MathUtils.lerp(uy, uy * s, 0.68);
    const bz = THREE.MathUtils.lerp(uz, uz * s, 0.72);

    // Subtle dome on top lid, slightly gentler underside that conforms to a cat's back
    const r2 = bx * bx + bz * bz;
    const topDome = by > 0 ? (1 - Math.min(1, r2 * 0.55)) * 0.14 * by : 0;
    const bottomCurve = by < 0 ? r2 * 0.08 * -by : 0;
    // Slight taper toward the top so it reads like a cozy structured satchel
    const topTaper = 1 - Math.max(0, by) * 0.06;

    const x = bx * hx * topTaper;
    const y = (by + 1) * hy + (topDome - bottomCurve) * heightY;
    const z = bz * hz * topTaper;
    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Vertices across one strap: folded rear edge, rear, raised middle, front, folded front edge. */
const STRAP_ROW = 5;

/** A flat webbing strap that closes all the way around the cat's body. */
class GirthStrap {
  public readonly geometry = new THREE.BufferGeometry();
  private readonly pos = new THREE.BufferAttribute(new Float32Array(STRAP_POINTS * STRAP_ROW * 3), 3);

  constructor(private readonly strap: number) {
    const index: number[] = [];
    for (let k = 0; k < STRAP_POINTS; k++) {
      const a = k * STRAP_ROW;
      const b = ((k + 1) % STRAP_POINTS) * STRAP_ROW;
      for (let i = 0; i + 1 < STRAP_ROW; i++) index.push(a + i, b + i, b + i + 1, a + i, b + i + 1, a + i + 1);
    }
    this.pos.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.pos);
    this.geometry.setIndex(index);
  }

  /** Lays the strap on `path` (see STRAP_PATH_SIZE), over the shield vest when one is worn. */
  public lay(path: Float32Array, vestWidth: number): void {
    const line = (l: number, k: number) =>
      ((this.strap * STRAP_LINES + l) * STRAP_POINTS + ((k + STRAP_POINTS) % STRAP_POINTS)) * 3;
    const point = (l: number, k: number, out: THREE.Vector3) => {
      out.fromArray(path, line(l, k));
      if (vestWidth > 0) {
        const grow = vestClearance(out.y, out.z, vestWidth);
        out.y = VEST_AXIS_Y + (out.y - VEST_AXIS_Y) * grow;
        out.z *= grow;
      }
      return out;
    };
    for (let k = 0; k < STRAP_POINTS; k++) {
      for (let l = 0; l < STRAP_LINES; l++) {
        const p = point(l, k, strapP);
        const before = point(l, k - 1, strapA);
        const after = point(l, k + 1, strapB);
        // Outward across the strap; the path runs from the spine down the cat's right (+Z)
        const ty = after.y - before.y;
        const tz = after.z - before.z;
        const len = Math.hypot(ty, tz) || 1;
        const ny = tz / len;
        const nz = -ty / len;
        const put = (slot: number, lift: number) =>
          this.pos.setXYZ(k * STRAP_ROW + slot, p.x, p.y + ny * lift, p.z + nz * lift);
        if (l === 0) { put(0, -0.7); put(1, 0.34); }
        else if (l === 1) put(2, 0.62);
        else { put(3, 0.34); put(4, -0.7); }
      }
    }
    this.pos.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  /** Middle of the strap's outer face at path point `k`, with the strap running along local Y. */
  public pose(k: number, out: THREE.Object3D): void {
    const at = (i: number, v: THREE.Vector3) =>
      v.fromBufferAttribute(this.pos, ((i + STRAP_POINTS) % STRAP_POINTS) * STRAP_ROW + 2);
    at(k - 1, strapA);
    at(k + 1, strapB);
    at(k, out.position);
    out.rotation.set(Math.atan2(strapA.z - strapB.z, strapA.y - strapB.y), 0, 0);
  }
}

const strapP = new THREE.Vector3();
const strapA = new THREE.Vector3();
const strapB = new THREE.Vector3();

/** Soft canvas fabric weave texture for the white backpack shell. */
function makeFabricTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  g.fillStyle = '#fbf9f5';
  g.fillRect(0, 0, S, S);

  // Subtle canvas cross-weave so it matches the warm diorama fabric aesthetic
  g.fillStyle = 'rgba(180, 170, 156, 0.14)';
  for (let i = 0; i < S; i += 4) {
    g.fillRect(i, 0, 1, S);
    g.fillRect(0, i, S, 1);
  }
  // Gentle stitched-border feel near edges
  g.strokeStyle = 'rgba(220, 38, 38, 0.18)';
  g.lineWidth = 3;
  g.strokeRect(4, 4, S - 8, S - 8);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

interface PuffSpark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  max: number;
}

const PACK_LENGTH = 15.2;
const PACK_HEIGHT = 6.6;
const PACK_WIDTH = 13.8;
const GAUGE_BAR_W = 8.4;
/** How deep the underside presses into the fur. */
const PACK_SINK = 0.9;
/** Path points (from the spine) where the front strap's buckles sit, on each flank. */
const BUCKLE_AT = 11;

export class HealPackProp {
  public readonly group = new THREE.Group();

  private readonly motionGroup = new THREE.Group();
  /** The bag itself: bounces on the back while the straps stay tight around the body. */
  private readonly bagGroup = new THREE.Group();
  private readonly bagScaleGroup = new THREE.Group();
  private readonly lidDecorGroup = new THREE.Group();
  private readonly straps = STRAP_X.map((_, i) => new GirthStrap(i));
  private readonly buckles: THREE.Mesh[] = [];
  private readonly roundPath = roundStrapPath(9.6);
  private readonly bodyGeo: THREE.BufferGeometry;
  private readonly bodyRest: Float32Array;
  /** Back, vest and fill level the bag's underside was last shaped for. */
  private shapedFor: { fit: BackFit | null; vest: number; plump: number } | null = null;
  private readonly gaugeFillMesh: THREE.Mesh;
  private readonly gaugeFillMat: THREE.MeshBasicMaterial;
  private readonly redCrossMat: THREE.MeshPhysicalMaterial;
  private readonly bagMat: THREE.MeshPhysicalMaterial;
  private readonly topAnchorObj = new THREE.Object3D();

  private readonly puffGroup = new THREE.Group();
  private readonly puffs: PuffSpark[] = [];
  private readonly puffMat: THREE.MeshBasicMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  // Lifecycle & animation state
  private equipped = false;
  private prevFillRatio = 0;
  private equipTimer = 0;
  private refillTimer = 0;
  private vanishTimer = 0;
  private vanishDuration = 0.24;
  private vanishing = false;
  private smoothFill = 1;
  private smoothSupine = 0;

  // Lightweight secondary-motion spring (vertical bob & pitch jiggle)
  private bobPos = 0;
  private bobVel = 0;
  private prevVz = 0;

  constructor() {
    this.group.visible = false;
    this.group.add(this.motionGroup);
    this.group.add(this.puffGroup);

    const fabricTex = this.track(makeFabricTexture());

    // Classic crisp warm-white medical canvas shell
    this.bagMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#ffffff',
        map: fabricTex,
        emissive: '#34d399',
        emissiveIntensity: 0,
        roughness: 0.52,
        metalness: 0.0,
        clearcoat: 0.18,
        clearcoatRoughness: 0.45,
      })
    );

    // Classic vibrant medical red for cross, piping, handle & straps
    this.redCrossMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#ef233c',
        emissive: '#b91c1c',
        emissiveIntensity: 0.24,
        roughness: 0.34,
        metalness: 0.04,
        clearcoat: 0.35,
      })
    );

    const trimRedMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#dc2626',
        roughness: 0.46,
        metalness: 0.04,
      })
    );

    const strapMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#b91c1c',
        roughness: 0.62,
        metalness: 0.02,
      })
    );

    const buckleMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e2e8f0',
        roughness: 0.25,
        metalness: 0.78,
      })
    );

    const badgeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 0.38,
        metalness: 0.02,
      })
    );

    // 1. Main plump white pillow pack body (scales vertically with remaining pool)
    this.bodyGeo = this.track(buildPillowPackGeometry(PACK_LENGTH, PACK_HEIGHT, PACK_WIDTH));
    this.bodyRest = Float32Array.from(this.bodyGeo.attributes.position.array);
    const bodyMesh = new THREE.Mesh(this.bodyGeo, this.bagMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    this.bagScaleGroup.add(bodyMesh);

    // Crisp red zipper/piping band wrapping around the mid-waist of the pack
    const piping = new THREE.Mesh(
      this.track(buildPillowPackGeometry(PACK_LENGTH + 0.5, 1.35, PACK_WIDTH + 0.5, 2.8)),
      trimRedMat
    );
    piping.position.y = PACK_HEIGHT * 0.42;
    this.bagScaleGroup.add(piping);

    // Side red crosses on both ±Z flanks (highly visible when sitting upright or in side profile)
    const sideCrossVGeo = this.track(new THREE.BoxGeometry(1.15, 3.3, 0.55));
    const sideCrossHGeo = this.track(new THREE.BoxGeometry(3.3, 1.15, 0.55));
    for (const side of [-1, 1] as const) {
      const sideCross = new THREE.Group();
      sideCross.add(
        new THREE.Mesh(sideCrossVGeo, this.redCrossMat),
        new THREE.Mesh(sideCrossHGeo, this.redCrossMat)
      );
      sideCross.position.set(0.3, PACK_HEIGHT * 0.5, side * (PACK_WIDTH * 0.49));
      this.bagScaleGroup.add(sideCross);
    }

    this.bagGroup.add(this.bagScaleGroup);

    // 2. Top-lid details (tracks top surface height without squashing the emblem/handle flat!)
    // Raised circular white medallion + bold classic Red Cross on top (facing 46.5° overhead camera!)
    const medallion = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(4.45, 4.75, 0.7, 24)),
      badgeMat
    );
    medallion.position.set(0.75, 0.15, 0);
    this.lidDecorGroup.add(medallion);

    // Subtle red ring outline around the medallion so it stays crisp against bright white fur
    const medallionRim = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(4.55, 0.34, 8, 28)),
      trimRedMat
    );
    medallionRim.rotation.x = Math.PI / 2;
    medallionRim.position.set(0.75, 0.42, 0);
    this.lidDecorGroup.add(medallionRim);

    const topCrossA = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(6.1, 0.85, 2.15)),
      this.redCrossMat
    );
    const topCrossB = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(2.15, 0.85, 6.1)),
      this.redCrossMat
    );
    topCrossA.position.set(0.75, 0.52, 0);
    topCrossB.position.set(0.75, 0.52, 0);
    this.lidDecorGroup.add(topCrossA, topCrossB);

    // Cute curved red top carry handle at the front (+X) edge of the backpack
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(PACK_LENGTH * 0.41, -0.5, -2.5),
      new THREE.Vector3(PACK_LENGTH * 0.5, 1.35, -1.6),
      new THREE.Vector3(PACK_LENGTH * 0.52, 1.75, 0),
      new THREE.Vector3(PACK_LENGTH * 0.5, 1.35, 1.6),
      new THREE.Vector3(PACK_LENGTH * 0.41, -0.5, 2.5),
    ]);
    const handleMesh = new THREE.Mesh(
      this.track(new THREE.TubeGeometry(handleCurve, 14, 0.62, 6, false)),
      trimRedMat
    );
    handleMesh.castShadow = true;
    this.lidDecorGroup.add(handleMesh);

    // Built-in remaining-pool gauge tucked neatly along the rear-top rim (-X edge)
    const gaugeFrame = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(2.0, 0.9, GAUGE_BAR_W + 1.1)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#1e293b',
          roughness: 0.45,
          metalness: 0.25,
        })
      )
    );
    gaugeFrame.position.set(-PACK_LENGTH * 0.34, 0.08, 0);
    this.lidDecorGroup.add(gaugeFrame);

    this.gaugeFillMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#34d399',
      })
    );
    this.gaugeFillMesh = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(1.25, 0.72, GAUGE_BAR_W)),
      this.gaugeFillMat
    );
    this.gaugeFillMesh.position.set(-PACK_LENGTH * 0.34, 0.28, 0);
    this.lidDecorGroup.add(this.gaugeFillMesh);

    // Anchor point right above the top cross for rising heal particles
    this.topAnchorObj.position.set(0.4, 2.6, 0);
    this.lidDecorGroup.add(this.topAnchorObj);

    this.bagGroup.add(this.lidDecorGroup);
    this.motionGroup.add(this.bagGroup);

    // 3. Two harness straps, each a closed loop around the cat's body (shaped every frame)
    for (const strap of this.straps) {
      const mesh = new THREE.Mesh(this.track(strap.geometry), strapMat);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.motionGroup.add(mesh);
    }
    const buckleGeo = this.track(new THREE.BoxGeometry(2.6, 1.5, 0.7));
    for (let i = 0; i < 2; i++) {
      const buckle = new THREE.Mesh(buckleGeo, buckleMat);
      this.buckles.push(buckle);
      this.motionGroup.add(buckle);
    }

    // 4. Lightweight pop-off sparkle pool (used on equip & deplete/KO vanish)
    this.puffMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#ffffff',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    const sparkGeo = this.track(new THREE.OctahedronGeometry(1.55, 0));
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(sparkGeo, this.puffMat);
      m.visible = false;
      this.puffGroup.add(m);
      this.puffs.push({
        mesh: m,
        vel: new THREE.Vector3(),
        life: 0,
        max: 0.35,
      });
    }
  }

  private track<T extends { dispose: () => void }>(res: T): T {
    this.disposables.push(res);
    return res;
  }

  private triggerPuff(colorHex: string, burstSpeed: number): void {
    this.puffMat.color.set(colorHex);
    for (let i = 0; i < this.puffs.length; i++) {
      const sp = this.puffs[i];
      const ang = (i / this.puffs.length) * Math.PI * 2 + 0.35;
      sp.mesh.visible = true;
      sp.mesh.position.set(Math.cos(ang) * 3.2, 4.2, Math.sin(ang) * 3.2);
      sp.mesh.scale.setScalar(1.0);
      sp.vel.set(
        Math.cos(ang) * burstSpeed,
        burstSpeed * (0.7 + (i % 2) * 0.45),
        Math.sin(ang) * burstSpeed
      );
      sp.life = 0;
      sp.max = 0.28 + (i % 3) * 0.06;
    }
  }

  public reset(): void {
    this.equipped = false;
    this.prevFillRatio = 0;
    this.equipTimer = 0;
    this.refillTimer = 0;
    this.vanishTimer = 0;
    this.vanishing = false;
    this.smoothFill = 1;
    this.smoothSupine = 0;
    this.bobPos = 0;
    this.bobVel = 0;
    this.prevVz = 0;
    this.group.visible = false;
    for (const sp of this.puffs) {
      sp.mesh.visible = false;
      sp.life = sp.max;
    }
  }

  public update(inp: HealPackUpdateInput): void {
    const dt = Math.min(0.05, Math.max(0, inp.dt));
    const shouldWear = inp.alive && inp.hasPack;
    const fill = clamp01(inp.fillRatio);

    // State transitions
    if (shouldWear && !this.equipped) {
      this.equipped = true;
      this.vanishing = false;
      this.equipTimer = 0.42;
      this.refillTimer = 0;
      this.smoothFill = fill;
      this.bobPos = 0;
      this.bobVel = 0;
      this.triggerPuff('#6ee7b7', 24);
    } else if (!shouldWear && this.equipped) {
      this.equipped = false;
      this.vanishing = true;
      this.vanishDuration = inp.alive ? 0.24 : 0.16;
      this.vanishTimer = this.vanishDuration;
      this.triggerPuff(inp.alive ? '#34d399' : '#fde68a', inp.alive ? 26 : 18);
    } else if (shouldWear && this.equipped && fill > this.prevFillRatio + 0.08) {
      // Picked up another Healing Pack while already carrying one -> plump refill pop!
      this.refillTimer = 0.34;
      this.triggerPuff('#6ee7b7', 22);
    }
    this.prevFillRatio = shouldWear ? fill : 0;

    // Advance sparkle puffs
    let anyPuffAlive = false;
    for (const sp of this.puffs) {
      if (!sp.mesh.visible) continue;
      sp.life += dt;
      if (sp.life >= sp.max) {
        sp.mesh.visible = false;
        continue;
      }
      anyPuffAlive = true;
      const u = sp.life / sp.max;
      sp.mesh.position.addScaledVector(sp.vel, dt);
      sp.vel.y -= 65 * dt;
      sp.mesh.rotation.y += dt * 7;
      sp.mesh.rotation.x += dt * 5;
      sp.mesh.scale.setScalar(Math.max(0.01, (1 - u) * 1.15));
    }

    if (this.vanishing) {
      this.vanishTimer = Math.max(0, this.vanishTimer - dt);
      if (this.vanishTimer <= 0) {
        this.vanishing = false;
      }
    }

    // Smoothly tuck away if rolled onto back (e.g. Coco's supine Bunny Kick)
    const supineRate = inp.supineBlend > this.smoothSupine ? 18 : 10;
    this.smoothSupine +=
      (inp.supineBlend - this.smoothSupine) * (1 - Math.exp(-dt * supineRate));
    const visibleFactor = 1 - clamp01(this.smoothSupine * 1.25);

    const showPack = (this.equipped || this.vanishing) && visibleFactor > 0.02;
    this.motionGroup.visible = showPack;
    this.group.visible = showPack || anyPuffAlive;
    if (!showPack) return;

    // Smoothly track remaining healing pool for plumpness & gauge bar
    if (this.equipped) {
      this.smoothFill += (fill - this.smoothFill) * (1 - Math.exp(-dt * 12));
    }
    const f = clamp01(this.smoothFill);

    // Secondary motion spring (reacts to running cadence, jumps, and hits)
    const vzDelta = (inp.vz - this.prevVz) / Math.max(0.008, dt);
    this.prevVz = inp.vz;
    const impulse =
      THREE.MathUtils.clamp(-vzDelta * 0.0018, -12, 12) +
      Math.sin(inp.time * 16) * inp.speedRatio * 10 +
      inp.hurt * 14;
    const springK = 190;
    const damp = 15;
    this.bobVel += (-springK * this.bobPos - damp * this.bobVel + impulse) * dt;
    this.bobPos = THREE.MathUtils.clamp(this.bobPos + this.bobVel * dt, -1.6, 2.4);

    // Equip / refill / vanish envelope
    let popScaleXZ = 1;
    let popScaleY = 1;
    let dropY = 0;

    if (this.vanishing) {
      const u = 1 - this.vanishTimer / Math.max(0.01, this.vanishDuration);
      // Tiny swell then crisp shrink to 0
      const env = u < 0.25 ? 1 + (u / 0.25) * 0.14 : Math.max(0.001, 1.14 * (1 - (u - 0.25) / 0.75));
      popScaleXZ = env;
      popScaleY = env;
      dropY = u * 3.5;
    } else if (this.equipTimer > 0) {
      this.equipTimer = Math.max(0, this.equipTimer - dt);
      const u = 1 - this.equipTimer / 0.42;
      // Elastic drop-in from slightly above the back with cute jelly landing squash
      dropY = Math.pow(1 - u, 2.4) * 12;
      const bounce = Math.sin(u * Math.PI * 2.2) * Math.exp(-u * 4.2) * 0.26;
      const intro = Math.min(1, u * 4.0);
      popScaleXZ = intro * (1 + bounce);
      popScaleY = intro * (1 - bounce * 0.85);
    } else if (this.refillTimer > 0) {
      this.refillTimer = Math.max(0, this.refillTimer - dt);
      const u = 1 - this.refillTimer / 0.34;
      const bump = Math.sin(u * Math.PI) * 0.22;
      popScaleXZ = 1 + bump;
      popScaleY = 1 + bump * 1.25;
    }

    // Cozy breathing pulse while actively licking/healing
    const healPulse = inp.isHealing ? Math.sin(inp.time * 7.5) * 0.055 : 0;
    const popXZ = visibleFactor * popScaleXZ;
    this.motionGroup.scale.set(popXZ, visibleFactor * popScaleY, popXZ);
    this.bagGroup.scale.set(1 + healPulse, 1 + healPulse * 1.25, 1 + healPulse);

    this.bagGroup.position.set(0, dropY + THREE.MathUtils.clamp(this.bobPos * 0.3, -0.3, 0.55), 0);
    this.bagGroup.rotation.z = THREE.MathUtils.clamp(
      this.bobPos * 0.03 - inp.speedRatio * 0.02, -0.06, 0.06
    );

    // Plumpness reflects remaining HP pool (1.0 when full -> 0.56 when nearly empty)
    const plumpY = 0.56 + 0.44 * f;
    const plumpXZ = 0.88 + 0.12 * f;
    this.bagScaleGroup.scale.set(plumpXZ, plumpY, plumpXZ);

    // Keep top medallion, red cross, carry handle & gauge cleanly resting on the domed lid
    this.lidDecorGroup.position.y = PACK_HEIGHT * plumpY * 1.03;
    this.lidDecorGroup.scale.set(plumpXZ, 1, plumpXZ);

    this.shapeUnderside(inp.backFit, inp.vestWidth, plumpXZ, plumpY);
    // While the pack pops off there is no path any more: the straps vanish where they last were
    const path = inp.strapPath ?? (inp.backFit ? null : this.roundPath);
    if (path) for (const strap of this.straps) strap.lay(path, inp.vestWidth);
    this.buckles.forEach((buckle, i) => {
      this.straps[0].pose(i === 0 ? BUCKLE_AT : STRAP_POINTS - BUCKLE_AT, buckle);
    });

    // Update built-in remaining-pool gauge bar
    const shownFill = Math.max(0.03, f);
    this.gaugeFillMesh.scale.z = shownFill;
    this.gaugeFillMesh.position.z = -(1 - shownFill) * GAUGE_BAR_W * 0.5;
    if (f > 0.5) {
      this.gaugeFillMat.color.set('#34d399');
    } else if (f > 0.25) {
      this.gaugeFillMat.color.set('#fbbf24');
    } else {
      const lowBlink = 0.5 + 0.5 * Math.sin(inp.time * 9.5);
      this.gaugeFillMat.color.set(lowBlink > 0.4 ? '#fb7185' : '#9f1239');
    }

    // Subtle soft glow during active grooming, refill flash, or final-seconds expiry warning
    const refillFlash = this.refillTimer > 0 ? Math.sin((this.refillTimer / 0.34) * Math.PI) : 0;
    if (inp.isHealing) {
      const glow = 0.18 + 0.12 * Math.sin(inp.time * 7.5);
      this.bagMat.emissive.set('#34d399');
      this.bagMat.emissiveIntensity = glow;
      this.redCrossMat.emissiveIntensity = 0.4 + 0.22 * Math.sin(inp.time * 7.5);
    } else if (refillFlash > 0.01) {
      this.bagMat.emissive.set('#a7f3d0');
      this.bagMat.emissiveIntensity = refillFlash * 0.45;
      this.redCrossMat.emissiveIntensity = 0.24 + refillFlash * 0.35;
    } else if (inp.expiringSoon) {
      const warn = 0.5 + 0.5 * Math.sin(inp.time * 14);
      this.bagMat.emissive.set('#fb7185');
      this.bagMat.emissiveIntensity = warn * 0.38;
      this.redCrossMat.emissiveIntensity = 0.24 + warn * 0.5;
    } else {
      this.bagMat.emissiveIntensity = 0;
      this.redCrossMat.emissiveIntensity = 0.24;
    }
  }

  /**
   * Molds the underside of the bag to the back (or to the vest on it), so it follows the curve from
   * the spine down both flanks instead of resting on the spine with open air at the sides.
   */
  private shapeUnderside(fit: BackFit | null, vest: number, plumpXZ: number, plumpY: number): void {
    const was = this.shapedFor;
    if (was && was.fit === fit && was.vest === vest && Math.abs(was.plump - plumpY) < 0.01) return;
    this.shapedFor = { fit, vest, plump: plumpY };
    const pos = this.bodyGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = this.bodyRest[i * 3];
      const y = this.bodyRest[i * 3 + 1];
      const z = this.bodyRest[i * 3 + 2];
      const under = 1 - THREE.MathUtils.smoothstep(y, PACK_HEIGHT * 0.06, PACK_HEIGHT * 0.42);
      let back = fit ? fit.backHeight(x * plumpXZ, z * plumpXZ) : -0.05 * z * z;
      if (vest > 0) back = Math.max(back, vestHeight(z * plumpXZ, vest));
      back = THREE.MathUtils.clamp(back, -5, 2.4) - PACK_SINK;
      // The bag is squashed by its fill level, the cat's back is not
      pos.setY(i, y + (under * back) / plumpY);
    }
    pos.needsUpdate = true;
    this.bodyGeo.computeVertexNormals();
  }

  /** World position of the top of the backpack (for emitting healing '+' particles). */
  public getTopWorldPos(out: THREE.Vector3): boolean {
    if (!this.group.visible || !this.motionGroup.visible) return false;
    this.topAnchorObj.getWorldPosition(out);
    return true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
