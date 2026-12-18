import * as THREE from 'three';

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
  /** Half-width of the cat's torso in poseRoot-local units for snug strap fitting */
  torsoHalfWidth: number;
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

/** Builds a curved saddle strap that hugs over the side of the backpack and down the cat's flank. */
function buildSideStrapGeometry(side: -1 | 1): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 2.2, side * 5.2),
    new THREE.Vector3(0, 1.4, side * 6.8),
    new THREE.Vector3(0, -1.6, side * 7.6),
    new THREE.Vector3(0, -5.0, side * 7.0),
    new THREE.Vector3(0, -7.2, side * 5.2),
  ]);
  return new THREE.TubeGeometry(curve, 14, 0.85, 6, false);
}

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
const PACK_HEIGHT = 7.4;
const PACK_WIDTH = 13.8;
const GAUGE_BAR_W = 8.4;

export class HealPackProp {
  public readonly group = new THREE.Group();

  private readonly motionGroup = new THREE.Group();
  private readonly bagScaleGroup = new THREE.Group();
  private readonly lidDecorGroup = new THREE.Group();
  private readonly strapGroup = new THREE.Group();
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
    const bodyMesh = new THREE.Mesh(
      this.track(buildPillowPackGeometry(PACK_LENGTH, PACK_HEIGHT, PACK_WIDTH)),
      this.bagMat
    );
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

    this.motionGroup.add(this.bagScaleGroup);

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

    this.motionGroup.add(this.lidDecorGroup);

    // 3. Snug harness straps wrapping down along the cat's sides (front & rear pair)
    const leftStrapGeo = this.track(buildSideStrapGeometry(-1));
    const rightStrapGeo = this.track(buildSideStrapGeometry(1));
    const buckleGeo = this.track(new THREE.BoxGeometry(1.7, 1.3, 0.95));
    for (const xOff of [3.4, -3.2]) {
      const lStrap = new THREE.Mesh(leftStrapGeo, strapMat);
      lStrap.position.x = xOff;
      const rStrap = new THREE.Mesh(rightStrapGeo, strapMat);
      rStrap.position.x = xOff;
      this.strapGroup.add(lStrap, rStrap);

      if (xOff > 0) {
        const lBuckle = new THREE.Mesh(buckleGeo, buckleMat);
        lBuckle.position.set(xOff, -0.4, -7.2);
        const rBuckle = new THREE.Mesh(buckleGeo, buckleMat);
        rBuckle.position.set(xOff, -0.4, 7.2);
        this.strapGroup.add(lBuckle, rBuckle);
      }
    }
    this.motionGroup.add(this.strapGroup);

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
    const totalXZ = visibleFactor * popScaleXZ * (1 + healPulse);
    const totalY = visibleFactor * popScaleY * (1 + healPulse * 1.25);

    this.motionGroup.position.set(0, dropY + Math.max(-0.4, this.bobPos * 0.38), 0);
    this.motionGroup.rotation.set(
      0,
      0,
      THREE.MathUtils.clamp(this.bobPos * 0.045 - inp.speedRatio * 0.06, -0.18, 0.18)
    );
    this.motionGroup.scale.set(totalXZ, totalY, totalXZ);

    // Plumpness reflects remaining HP pool (1.0 when full -> 0.56 when nearly empty)
    const plumpY = 0.56 + 0.44 * f;
    const plumpXZ = 0.88 + 0.12 * f;
    this.bagScaleGroup.scale.set(plumpXZ, plumpY, plumpXZ);

    // Keep top medallion, red cross, carry handle & gauge cleanly resting on the domed lid
    this.lidDecorGroup.position.y = PACK_HEIGHT * plumpY * 1.03;
    this.lidDecorGroup.scale.set(plumpXZ, 1, plumpXZ);

    // Fit saddle straps neatly to this breed's measured torso half-width
    const strapScaleZ = THREE.MathUtils.clamp(inp.torsoHalfWidth / 7.2, 0.85, 1.38);
    this.strapGroup.scale.set(plumpXZ, 1, strapScaleZ);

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
