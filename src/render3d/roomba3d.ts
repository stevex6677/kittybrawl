import * as THREE from 'three';
import { GameEngine } from '../engine';
import { isPlantedNow } from '../skills';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * World-space 3D VFX for Momo's Roomba Ride:
 * - Sweeper dust motes & subtle cyan suction sparkles trailing behind the spinning side brushes
 * - Expanding amber/cyan bumper shock-ring + impact sparks on every Roomba bumper ram
 * - Electric cyan/yellow short-circuit arc burst if a Water Balloon zaps Momo's Roomba
 */

interface DustMote {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  baseScale: number;
}

interface ImpactRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  maxScale: number;
}

const MAX_MOTES = 44;
const MAX_RINGS = 8;

export class Roomba3D {
  public readonly root = new THREE.Group();
  private readonly moteGeo: THREE.SphereGeometry;
  private readonly ringGeo: THREE.RingGeometry;
  private readonly motes: DustMote[] = [];
  private readonly rings: ImpactRing[] = [];
  private readonly emitAcc: number[] = Array.from({ length: 10 }, () => 0);
  private readonly lastBumpCount: number[] = Array.from({ length: 10 }, () => 0);
  private readonly lastZapCount: number[] = Array.from({ length: 10 }, () => 0);

  constructor() {
    this.root.name = 'roomba-vfx';
    this.moteGeo = new THREE.SphereGeometry(1, 8, 6);
    this.ringGeo = new THREE.RingGeometry(0.76, 1.0, 32);
    this.ringGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < MAX_MOTES; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#e8f9f5',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.moteGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.motes.push({ mesh, mat, vx: 0, vy: 0, vz: 0, age: 99, life: 1, baseScale: 1 });
    }

    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#38f2d8',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.rings.push({ mesh, mat, age: 99, life: 0.4, maxScale: 40 });
    }
  }

  private spawnMote(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: string,
    scale: number,
    life: number
  ): void {
    const slot = this.motes.find((m) => m.age >= m.life);
    if (!slot) return;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(scale);
    slot.mesh.visible = true;
    slot.mat.color.set(colorHex);
    slot.mat.opacity = 0.85;
    slot.vx = vx;
    slot.vy = vy;
    slot.vz = vz;
    slot.age = 0;
    slot.life = life;
    slot.baseScale = scale;
  }

  private spawnRing(x: number, y: number, z: number, colorHex: string, maxScale: number, life: number): void {
    const slot = this.rings.find((r) => r.age >= r.life);
    if (!slot) return;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(4);
    slot.mesh.visible = true;
    slot.mat.color.set(colorHex);
    slot.mat.opacity = 0.9;
    slot.age = 0;
    slot.life = life;
    slot.maxScale = maxScale;
  }

  public clearTransient(engine: GameEngine): void {
    for (const m of this.motes) {
      m.age = m.life;
      m.mesh.visible = false;
    }
    for (const r of this.rings) {
      r.age = r.life;
      r.mesh.visible = false;
    }
    this.emitAcc.fill(0);
    for (const p of engine.players) {
      this.lastBumpCount[p.id] = p.roombaBumpCount;
      this.lastZapCount[p.id] = p.roombaZapCount;
    }
  }

  public update(engine: GameEngine, dt: number): void {
    for (const p of engine.players) {
      const floorY = getArenaSurfaceY(engine.arena.id, p.pos.x, p.pos.y) + p.z + 1.5;

      // Detect fresh bumper ram
      if (p.roombaBumpCount > this.lastBumpCount[p.id]) {
        this.lastBumpCount[p.id] = p.roombaBumpCount;
        const fx = Math.cos(p.facingAngle);
        const fz = Math.sin(p.facingAngle);
        const ix = p.pos.x + fx * 26;
        const iz = p.pos.y + fz * 26;
        this.spawnRing(ix, floorY + 7, iz, '#ffbe0b', 44, 0.34);
        this.spawnRing(ix, floorY + 5, iz, '#38f2d8', 56, 0.42);
        for (let i = 0; i < 10; i++) {
          const ang = (i / 10) * Math.PI * 2 + Math.random() * 0.4;
          const spd = 70 + Math.random() * 110;
          this.spawnMote(
            ix,
            floorY + 8,
            iz,
            Math.cos(ang) * spd,
            40 + Math.random() * 75,
            Math.sin(ang) * spd,
            i % 2 === 0 ? '#ffd166' : '#38f2d8',
            2.6 + Math.random() * 1.4,
            0.35 + Math.random() * 0.18
          );
        }
      }

      // Detect water-balloon short-circuit zap
      if (p.roombaZapCount > this.lastZapCount[p.id]) {
        this.lastZapCount[p.id] = p.roombaZapCount;
        this.spawnRing(p.pos.x, floorY + 8, p.pos.y, '#fde047', 68, 0.45);
        this.spawnRing(p.pos.x, floorY + 6, p.pos.y, '#38f2d8', 54, 0.38);
        for (let i = 0; i < 14; i++) {
          const ang = Math.random() * Math.PI * 2;
          const spd = 90 + Math.random() * 150;
          this.spawnMote(
            p.pos.x,
            floorY + 10,
            p.pos.y,
            Math.cos(ang) * spd,
            65 + Math.random() * 110,
            Math.sin(ang) * spd,
            i % 3 === 0 ? '#fde047' : '#7efce8',
            3.0 + Math.random() * 1.6,
            0.42 + Math.random() * 0.22
          );
        }
      }

      // Continuous sweeper dust & suction sparkle trail while cruising
      if (p.skillActive === 'roomba-ride' && !isPlantedNow(p) && p.hp > 0) {
        const spd = Math.hypot(p.vel.x, p.vel.y);
        if (spd > 45) {
          const rate = 14 + (spd / 260) * 18 + (p.dashTimer > 0 ? 22 : 0);
          this.emitAcc[p.id] += dt * rate;
          const fx = Math.cos(p.facingAngle);
          const fz = Math.sin(p.facingAngle);
          const rx = -fz;
          const rz = fx;
          while (this.emitAcc[p.id] >= 1) {
            this.emitAcc[p.id] -= 1;
            const side = Math.random() < 0.5 ? -1 : 1;
            const back = -18 - Math.random() * 10;
            const lat = side * (12 + Math.random() * 14);
            const sx = p.pos.x + fx * back + rx * lat;
            const sz = p.pos.y + fz * back + rz * lat;
            const isSpark = Math.random() < (p.dashTimer > 0 ? 0.55 : 0.32);
            this.spawnMote(
              sx,
              floorY + 1 + Math.random() * 3,
              sz,
              -fx * (22 + Math.random() * 28) + rx * side * 14,
              14 + Math.random() * 24,
              -fz * (22 + Math.random() * 28) + rz * side * 14,
              isSpark ? '#6ef7e4' : '#f4eee2',
              isSpark ? 1.8 + Math.random() * 1.1 : 3.2 + Math.random() * 2.2,
              0.32 + Math.random() * 0.22
            );
          }
        }
      }
    }

    // Advance particles & shock rings
    for (const m of this.motes) {
      if (m.age >= m.life) continue;
      m.age += dt;
      if (m.age >= m.life) {
        m.mesh.visible = false;
        continue;
      }
      const u = m.age / m.life;
      m.mesh.position.x += m.vx * dt;
      m.mesh.position.y += m.vy * dt;
      m.mesh.position.z += m.vz * dt;
      m.vy -= 90 * dt;
      m.mesh.position.y = Math.max(0.5, m.mesh.position.y);
      m.mesh.scale.setScalar(m.baseScale * (0.7 + 0.75 * u));
      m.mat.opacity = 0.8 * (1 - u) * (1 - u);
    }

    for (const r of this.rings) {
      if (r.age >= r.life) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.mesh.visible = false;
        continue;
      }
      const u = r.age / r.life;
      const ease = 1 - (1 - u) * (1 - u);
      r.mesh.scale.setScalar(6 + (r.maxScale - 6) * ease);
      r.mat.opacity = 0.88 * (1 - u);
    }
  }

  public dispose(): void {
    this.moteGeo.dispose();
    this.ringGeo.dispose();
    for (const m of this.motes) m.mat.dispose();
    for (const r of this.rings) r.mat.dispose();
  }
}
