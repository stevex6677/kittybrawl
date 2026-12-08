import * as THREE from 'three';
import { GameEngine } from '../engine';
import { BombEntity, DartProjectile, ExplosionEffect, PlayerId } from '../types';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));

function livingRoomSurfaceY(x: number, y: number): number {
  const dx = (x - 600) / 362;
  const dy = (y - 450) / 263;
  const d = Math.sqrt(dx * dx + dy * dy);
  return 1.48 * clamp01((1.015 - d) / 0.035);
}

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

  public override getPoint(t: number, optionalTarget = new THREE.Vector3()): THREE.Vector3 {
    const x = (t - 0.5) * this.length;
    const ang = t * Math.PI * 2 * this.coils;
    return optionalTarget.set(x, Math.sin(ang) * this.radius, Math.cos(ang) * this.radius);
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
    // Three soft streak bands (-0.65, 0, +0.65) tapering toward the tail (x=0)
    const band =
      Math.exp(-Math.pow((v + 0.6) * 4.5, 2)) +
      Math.exp(-Math.pow(v * 4.0, 2)) +
      Math.exp(-Math.pow((v - 0.6) * 4.5, 2));
    for (let x = 0; x < 128; x++) {
      const u = x / 127; // 0 = far tail, 1 = right behind spring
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
    // Gentle pear/water-balloon taper toward top knot (y > 0), plump bottom (y < 0)
    const pinch = y > 0 ? 1.0 - 0.16 * y * y : 1.0 + 0.06 * (-y);
    const stretchY = y > 0 ? y * 1.1 : y * 0.96;
    pos.setXYZ(i, x * pinch, stretchY, z * pinch);
  }
  geo.computeVertexNormals();
  return geo;
}

interface SpringSlot {
  group: THREE.Group;
  coilP1: THREE.Mesh;
  coilP2: THREE.Mesh;
  trail: THREE.Mesh;
  shadow: THREE.Mesh;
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

interface SlashSlot {
  group: THREE.Group;
  ribbons: THREE.Mesh[];
  mats: THREE.MeshBasicMaterial[];
}

/**
 * Pooled 3D renderer for toy springs, glossy water balloons, splash domes &
 * droplets, wet puddles, claw-swipe slash arcs, and engine particles.
 */
export class PropsAndVfx3D {
  public readonly root = new THREE.Group();

  private readonly p1HelixGeo: THREE.BufferGeometry;
  private readonly p2HelixGeo: THREE.BufferGeometry;
  private readonly balloonGeo: THREE.BufferGeometry;
  private readonly puddleGeo: THREE.BufferGeometry;
  private readonly trailTex: THREE.CanvasTexture;
  private readonly shadowTex: THREE.Texture;

  private readonly springSlots: SpringSlot[] = [];
  private readonly balloonSlots: BalloonSlot[] = [];
  private readonly slashSlots: SlashSlot[] = [];
  private readonly puddles: Puddle3D[] = [];
  private readonly droplets: SplashDroplet[] = [];
  private readonly seenExplosions = new WeakSet<ExplosionEffect>();

  // Splash domes pool
  private readonly splashDomes: {
    group: THREE.Group;
    dome: THREE.Mesh;
    domeMat: THREE.MeshPhysicalMaterial;
    ripple: THREE.Mesh;
    rippleMat: THREE.MeshBasicMaterial;
  }[] = [];

  // Batched InstancedMesh for flying splash droplets & engine particles
  private readonly dropletMesh: THREE.InstancedMesh;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly maxDroplets = 128;
  private readonly maxParticles = 180;

  private readonly dummy = new THREE.Object3D();
  private readonly colorScratch = new THREE.Color();
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(shadowTexture: THREE.Texture) {
    this.shadowTex = shadowTexture;
    this.p1HelixGeo = this.track(buildHelixGeometry('#ff5964', '#ffe066'));
    this.p2HelixGeo = this.track(buildHelixGeometry('#35a7ff', '#80ffdb'));
    this.balloonGeo = this.track(buildBalloonTeardropGeometry());
    this.puddleGeo = this.track(new THREE.CircleGeometry(1, 24));
    this.trailTex = this.track(makeSwooshTrailTexture());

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
    this.dropletMesh = new THREE.InstancedMesh(dropGeo, dropMat, this.maxDroplets);
    this.dropletMesh.count = 0;
    this.dropletMesh.frustumCulled = false;
    this.root.add(this.dropletMesh);

    // Pooled engine particles (sparks, drift dust, hit bursts - 1 draw call)
    const partGeo = this.track(new THREE.SphereGeometry(1, 8, 6));
    const partMat = this.track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
      })
    );
    this.particleMesh = new THREE.InstancedMesh(partGeo, partMat, this.maxParticles);
    this.particleMesh.count = 0;
    this.particleMesh.frustumCulled = false;
    // Initialize instanceColor buffer
    for (let i = 0; i < this.maxParticles; i++) {
      this.particleMesh.setColorAt(i, this.colorScratch.setHex(0xffffff));
    }
    this.root.add(this.particleMesh);
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  public clearTransient(): void {
    this.droplets.length = 0;
    this.dropletMesh.count = 0;
    for (const p of this.puddles) {
      this.root.remove(p.mesh);
      p.mat.dispose();
    }
    this.puddles.length = 0;
  }

  public update(
    engine: GameEngine,
    simDt: number,
    time: number,
    onBalloonSplashCat?: (playerId: PlayerId) => void
  ): void {
    this.updateSprings(engine.darts, time);
    this.updateBalloons(engine.bombs, engine.config.bombBlastRadius, time);
    this.detectAndSpawnSplashes(engine, onBalloonSplashCat);
    this.updateSplashesAndPuddles(engine, simDt);
    this.updateSlashes(engine);
    this.updateParticles(engine);
  }

  // ---------------------------------------------------------------------------
  // 1. Coiled 3D Toy Springs
  // ---------------------------------------------------------------------------

  private ensureSpringSlot(index: number): SpringSlot {
    while (this.springSlots.length <= index) {
      const group = new THREE.Group();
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
      const coilP1 = new THREE.Mesh(this.p1HelixGeo, mat);
      coilP1.castShadow = true;
      const coilP2 = new THREE.Mesh(this.p2HelixGeo, mat);
      coilP2.castShadow = true;
      group.add(coilP1, coilP2);

      // Motion streak behind flying springs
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
      group.add(trail);

      const shadow = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(26, 13)),
        this.track(
          new THREE.MeshBasicMaterial({
            map: this.shadowTex,
            transparent: true,
            opacity: 0.55,
            depthWrite: false,
          })
        )
      );
      shadow.rotation.x = -Math.PI / 2;
      group.add(shadow);

      this.root.add(group);
      this.springSlots.push({ group, coilP1, coilP2, trail, shadow, mat, trailMat });
    }
    return this.springSlots[index];
  }

  private updateSprings(darts: DartProjectile[], time: number): void {
    for (let i = 0; i < darts.length; i++) {
      const d = darts[i];
      const slot = this.ensureSpringSlot(i);
      slot.group.visible = true;

      const spent = d.stuckTimer > 0;
      const surfY = livingRoomSurfaceY(d.pos.x, d.pos.y);
      const zHeight = spent ? surfY + 3.4 : 18.0;

      slot.group.position.set(d.pos.x, zHeight, d.pos.y);
      slot.group.rotation.set(0, -d.angle, 0);

      slot.coilP1.visible = d.ownerId === 0;
      slot.coilP2.visible = d.ownerId === 1;
      const activeCoil = d.ownerId === 0 ? slot.coilP1 : slot.coilP2;

      // Boing squash-and-stretch on wall bounces + spin in flight
      const boing = Math.sin(d.sinceBounce * 40) * Math.exp(-d.sinceBounce * 7) * 0.54;
      const flight = spent
        ? Math.sin(time * 30) * 0.2 * clamp01(d.stuckTimer / 0.55)
        : Math.sin(time * 22 + d.id) * 0.1;
      const axial = Math.max(0.42, 1 + boing + flight);
      const radial = 1 / Math.sqrt(axial);

      activeCoil.scale.set(axial, radial, radial);
      activeCoil.rotation.x = spent ? d.id * 1.3 : time * 15 + d.id;

      const alpha = spent ? clamp01(d.stuckTimer / 0.3) : 1;
      slot.mat.opacity = alpha;
      slot.trail.visible = !spent;
      if (!spent) {
        slot.trailMat.color.set(d.color);
      }

      slot.shadow.visible = !spent;
      slot.shadow.position.set(2.5, -zHeight + surfY + 0.12, 3.0);
    }

    for (let i = darts.length; i < this.springSlots.length; i++) {
      this.springSlots[i].group.visible = false;
    }
  }

  // ---------------------------------------------------------------------------
  // 2. Glossy Translucent Water Balloons
  // ---------------------------------------------------------------------------

  private ensureBalloonSlot(index: number): BalloonSlot {
    while (this.balloonSlots.length <= index) {
      const group = new THREE.Group();
      const blobGroup = new THREE.Group();

      // Inner sloshing water core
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

      // Glossy translucent outer balloon membrane catching sunlit room HDRI reflections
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

      // Tied rubber knot & little curly neck on top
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

      // Floor contact shadow, watery caustic glow, and blast-radius warning ring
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

  private updateBalloons(bombs: BombEntity[], blastRadius: number, time: number): void {
    for (let i = 0; i < bombs.length; i++) {
      const b = bombs[i];
      const slot = this.ensureBalloonSlot(i);
      slot.group.visible = true;
      const surfY = livingRoomSurfaceY(b.pos.x, b.pos.y);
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
  // 3. Water Balloon Splashes & Drying Wet Puddles
  // ---------------------------------------------------------------------------

  private detectAndSpawnSplashes(
    engine: GameEngine,
    onBalloonSplashCat?: (playerId: PlayerId) => void
  ): void {
    for (const ex of engine.explosions) {
      if (this.seenExplosions.has(ex)) continue;
      this.seenExplosions.add(ex);

      // Soak any cat caught inside the water splash
      for (const p of engine.players) {
        if (Math.hypot(p.pos.x - ex.pos.x, p.pos.y - ex.pos.y) <= ex.radius + p.radius) {
          onBalloonSplashCat?.(p.id);
        }
      }

      // Mirror-glossy wet puddle on the floor reflecting room HDRI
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
      const pSurfY = livingRoomSurfaceY(ex.pos.x, ex.pos.y);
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

      // Burst of 3D water droplets arcing out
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
          new THREE.SphereGeometry(1, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52)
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
      ripple.position.y = 1.5;
      group.add(ripple);

      this.root.add(group);
      this.splashDomes.push({ group, dome, domeMat, ripple, rippleMat });
    }
    return this.splashDomes[index];
  }

  private updateSplashesAndPuddles(engine: GameEngine, simDt: number): void {
    // Active explosion splash domes
    for (let i = 0; i < engine.explosions.length; i++) {
      const ex = engine.explosions[i];
      const slot = this.ensureSplashDome(i);
      slot.group.visible = true;
      slot.group.position.set(ex.pos.x, 0, ex.pos.y);

      const t = clamp01(ex.timer / Math.max(0.01, ex.duration));
      const fade = 1 - t;
      const rad = ex.radius * (0.28 + 0.65 * Math.sqrt(t));
      const domeH = ex.radius * (0.35 + 0.35 * Math.sin(t * Math.PI));

      slot.dome.scale.set(rad, domeH, rad);
      slot.domeMat.opacity = 0.62 * fade;

      const ripR = ex.radius * (0.25 + 0.95 * (1 - Math.pow(1 - t, 3)));
      slot.ripple.scale.setScalar(ripR);
      slot.rippleMat.opacity = 0.85 * fade;
    }
    for (let i = engine.explosions.length; i < this.splashDomes.length; i++) {
      this.splashDomes[i].group.visible = false;
    }

    // Ballistic 3D water droplets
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

    // Drying floor puddles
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
  // 4. 3D Claw-Swipe Slash Ribbons & Pooled Engine Particles
  // ---------------------------------------------------------------------------

  private ensureSlashSlot(index: number): SlashSlot {
    while (this.slashSlots.length <= index) {
      const group = new THREE.Group();
      const ribbons: THREE.Mesh[] = [];
      const mats: THREE.MeshBasicMaterial[] = [];

      for (let k = 0; k < 3; k++) {
        const mat = this.track(
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        const mesh = new THREE.Mesh(new THREE.RingGeometry(40, 46, 20, 1, 0, 1), mat);
        mesh.rotation.x = -Math.PI / 2;
        group.add(mesh);
        ribbons.push(mesh);
        mats.push(mat);
      }

      this.root.add(group);
      this.slashSlots.push({ group, ribbons, mats });
    }
    return this.slashSlots[index];
  }

  private updateSlashes(engine: GameEngine): void {
    for (let i = 0; i < engine.slashes.length; i++) {
      const s = engine.slashes[i];
      const slot = this.ensureSlashSlot(i);
      slot.group.visible = true;
      slot.group.position.set(s.pos.x, 16, s.pos.y);

      const progress = clamp01(s.timer / Math.max(0.01, s.duration));
      const fade = 1 - progress;
      const sweep = 1 - Math.pow(1 - clamp01(progress * 1.6), 3);
      const start = s.angle - s.arcRad * 0.5;
      const head = start + s.arcRad * sweep;
      const tail = Math.max(start, head - s.arcRad * 0.78);
      const span = Math.max(0.05, head - tail);

      const offsets = [-11, 0, 11];
      for (let k = 0; k < 3; k++) {
        const rMid = Math.max(12, s.range - 10 + offsets[k] * 0.9);
        const thick = (k === 1 ? 5.2 : 3.6) * fade + 1.2;
        const ribbon = slot.ribbons[k];
        ribbon.geometry.dispose();
        // Note: RingGeometry lies in XY, rotated -PI/2 around X -> angle theta maps to (cos theta, 0, -sin theta),
        // so negate angles to match +Z = +y clockwise screen heading!
        ribbon.geometry = new THREE.RingGeometry(
          rMid - thick * 0.5,
          rMid + thick * 0.5,
          20,
          1,
          -head,
          span
        );
        slot.mats[k].color.set(k === 1 ? '#ffffff' : s.color);
        slot.mats[k].opacity = (k === 1 ? 0.95 : 0.72) * fade;
      }
    }

    for (let i = engine.slashes.length; i < this.slashSlots.length; i++) {
      this.slashSlots[i].group.visible = false;
    }
  }

  private updateParticles(engine: GameEngine): void {
    const count = Math.min(this.maxParticles, engine.particles.length);
    this.particleMesh.count = count;
    for (let i = 0; i < count; i++) {
      const pt = engine.particles[i];
      const progress = clamp01(pt.timer / Math.max(0.01, pt.duration));
      const life = 1 - progress;
      const burst = pt.alpha >= 0.85;
      const yHeight = burst ? 4 + 20 * life * life : 3 + progress * 6;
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
    for (const sl of this.slashSlots) {
      for (const r of sl.ribbons) r.geometry.dispose();
    }
    for (const b of this.balloonSlots) {
      b.warnRing.geometry.dispose();
    }
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
