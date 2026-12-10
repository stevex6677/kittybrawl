import * as THREE from 'three';
import { GameEngine } from '../engine';
import { BREEDS } from '../render/cat';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * 3D visual effects for Coco's Bunny Kick (兔子蹬):
 * - Pulsing sky-blue lock-on reticle during the pre-pounce butt wiggle
 * - Swirling low dust/fur puffs & rapid crescent kick-blur streaks around the kicking hind paws
 *   (kept airy so Coco's rapid-fire rabbit kicks and the victim's flailing limbs stay crystal clear!)
 * - Bursting fluffy fur tufts on each kick hit
 * - Expanding springboard shock-ring when the finale double-leg shove launches the victim
 */

interface FurPuff {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  vel: THREE.Vector3;
  age: number;
  life: number;
  baseScale: number;
}

interface LaunchRing {
  mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  age: number;
  life: number;
}

const MAX_PUFFS = 48;
const MAX_RINGS = 10;
const SWIRL_COUNT = 8;

export class BunnyKick3D {
  public readonly root = new THREE.Group();
  private readonly reticleGeo: THREE.RingGeometry;
  private readonly reticleMat: THREE.MeshBasicMaterial;
  private readonly reticle: THREE.Mesh;

  private readonly streakGeo: THREE.TorusGeometry;
  private readonly streakMats: THREE.MeshBasicMaterial[] = [];
  private readonly streaks: THREE.Mesh[] = [];

  private readonly swirlGeo: THREE.SphereGeometry;
  private readonly swirlMats: THREE.MeshStandardMaterial[] = [];
  private readonly swirls: THREE.Mesh[] = [];

  private readonly puffGeo: THREE.SphereGeometry;
  private readonly puffs: (FurPuff & { floorY: number })[] = [];

  private readonly ringGeo: THREE.RingGeometry;
  private readonly rings: LaunchRing[] = [];

  private lastKickCount: number[] = Array.from({ length: 10 }, () => 0);
  private lastLaunchCount: number[] = Array.from({ length: 10 }, () => 0);

  constructor() {
    this.root.name = 'bunny-kick-vfx';

    // Lock-on reticle under target during pre-pounce wiggle
    this.reticleGeo = new THREE.RingGeometry(24, 31, 32);
    this.reticleGeo.rotateX(-Math.PI / 2);
    this.reticleMat = new THREE.MeshBasicMaterial({
      color: '#5ec8ff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.reticle = new THREE.Mesh(this.reticleGeo, this.reticleMat);
    this.reticle.visible = false;
    this.reticle.renderOrder = 3;
    this.root.add(this.reticle);

    // Rapid translucent kick-blur crescent arcs flashing at Coco's kicking hind paws
    this.streakGeo = new THREE.TorusGeometry(14, 1.8, 8, 20, Math.PI * 0.72);
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 2 === 0 ? '#ffffff' : '#bae6fd',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(this.streakGeo, mat);
      m.visible = false;
      m.renderOrder = 4;
      this.root.add(m);
      this.streakMats.push(mat);
      this.streaks.push(m);
    }

    // Low swirling cartoon dust puffs around the grapple base
    this.swirlGeo = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < SWIRL_COUNT; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? '#fffaf2' : '#f1e4d4',
        roughness: 0.95,
        metalness: 0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const m = new THREE.Mesh(this.swirlGeo, mat);
      m.visible = false;
      this.root.add(m);
      this.swirlMats.push(mat);
      this.swirls.push(m);
    }

    // Bursting fluffy fur tufts on each kick hit
    this.puffGeo = new THREE.SphereGeometry(1, 8, 6);
    for (let i = 0; i < MAX_PUFFS; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#fff8ee',
        roughness: 0.95,
        metalness: 0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.puffGeo, mat);
      mesh.visible = false;
      this.root.add(mesh);
      this.puffs.push({ mesh, vel: new THREE.Vector3(), age: 1, life: 1, baseScale: 1, floorY: 0 });
    }

    // Expanding springboard launch shock-ring
    this.ringGeo = new THREE.RingGeometry(0.62, 1.0, 32);
    this.ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#7dd3fc',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.root.add(mesh);
      this.rings.push({ mesh, age: 1, life: 0.38 });
    }
  }

  private spawnFurBurst(wx: number, wy: number, wz: number, colors: string[], count: number, speed: number): void {
    let spawned = 0;
    for (const p of this.puffs) {
      if (p.age < p.life) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.45 + Math.random() * 0.75);
      p.mesh.position.set(
        wx + (Math.random() - 0.5) * 14,
        wy + 10 + Math.random() * 14,
        wz + (Math.random() - 0.5) * 14
      );
      p.vel.set(Math.cos(ang) * spd, 85 + Math.random() * 115, Math.sin(ang) * spd);
      p.age = 0;
      p.life = 0.36 + Math.random() * 0.28;
      p.baseScale = 3.2 + Math.random() * 3.4;
      p.floorY = wy;
      p.mesh.material.color.set(colors[spawned % colors.length]);
      p.mesh.material.opacity = 0.92;
      p.mesh.scale.setScalar(p.baseScale);
      p.mesh.visible = true;
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  private spawnLaunchRing(wx: number, wy: number, wz: number): void {
    const r = this.rings.find((x) => x.age >= x.life) ?? this.rings[0];
    r.age = 0;
    r.life = 0.38;
    r.mesh.position.set(wx, wy + 2.5, wz);
    r.mesh.scale.setScalar(18);
    r.mesh.material.opacity = 0.9;
    r.mesh.visible = true;
  }

  public update(engine: GameEngine, dt: number, time: number): void {
    const arenaId = engine.arena.id;
    let showReticle = false;
    let activeKicker: (typeof engine.players)[number] | null = null;

    for (const p of engine.players) {
      if (p.bunnyKickCount < this.lastKickCount[p.id]) this.lastKickCount[p.id] = p.bunnyKickCount;
      if (p.bunnyKickLaunchCount < this.lastLaunchCount[p.id]) {
        this.lastLaunchCount[p.id] = p.bunnyKickLaunchCount;
      }

      const victim = p.bunnyKickTarget !== null ? engine.players[p.bunnyKickTarget] : null;

      // Fresh rapid kick hit -> burst victim + Coco fur tufts!
      if (p.bunnyKickCount > this.lastKickCount[p.id]) {
        this.lastKickCount[p.id] = p.bunnyKickCount;
        const tx = victim ? (p.pos.x + victim.pos.x) * 0.5 : p.pos.x + Math.cos(p.facingAngle) * 16;
        const tz = victim ? (p.pos.y + victim.pos.y) * 0.5 : p.pos.y + Math.sin(p.facingAngle) * 16;
        const vLook = victim ? BREEDS[victim.breed] : BREEDS[p.breed];
        const baseY = getArenaSurfaceY(arenaId, tx, tz) + p.z;
        this.spawnFurBurst(tx, baseY, tz, ['#fffaf2', vLook.furLight, vLook.furMid], 6, 125);
      }

      // Fresh launch shove -> big ring + double fur burst!
      if (p.bunnyKickLaunchCount > this.lastLaunchCount[p.id]) {
        this.lastLaunchCount[p.id] = p.bunnyKickLaunchCount;
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        const lx = p.pos.x + fx * 22;
        const lz = p.pos.y + fy * 22;
        const baseY = getArenaSurfaceY(arenaId, lx, lz) + p.z;
        this.spawnLaunchRing(lx, baseY, lz);
        this.spawnFurBurst(lx, baseY + 4, lz, ['#ffffff', '#bae6fd', '#f3e5d0'], 12, 195);
      }

      if (p.skillActive === 'bunny-kick' && p.hp > 0) {
        if (p.bunnyKickPhase === 'wiggle' && victim && victim.hp > 0) {
          showReticle = true;
          const pulse = 1 + 0.14 * Math.sin(time * 28);
          const vY = getArenaSurfaceY(arenaId, victim.pos.x, victim.pos.y) + victim.groundZ;
          this.reticle.position.set(victim.pos.x, vY + 2.2, victim.pos.y);
          this.reticle.scale.setScalar(pulse);
          this.reticle.rotation.z = time * 4;
          this.reticleMat.opacity = 0.78;
        }
        if (p.bunnyKickPhase === 'kick' || p.bunnyKickPhase === 'whiff' || p.bunnyKickPhase === 'launch') {
          activeKicker = p;
        }
      }
    }

    this.reticle.visible = showReticle;

    // Swirling grapple dust & rapid crescent kick-blur streaks
    if (activeKicker) {
      const p = activeKicker;
      const victim = p.bunnyKickTarget !== null ? engine.players[p.bunnyKickTarget] : null;
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      const cx = victim ? (p.pos.x + victim.pos.x) * 0.5 : p.pos.x + fx * 12;
      const cz = victim ? (p.pos.y + victim.pos.y) * 0.5 : p.pos.y + fy * 12;
      const cy = getArenaSurfaceY(arenaId, cx, cz) + p.z;
      const isLaunch = p.bunnyKickPhase === 'launch';

      for (let i = 0; i < this.streaks.length; i++) {
        const m = this.streaks[i];
        const mat = this.streakMats[i];
        m.visible = true;
        const ph = time * 26 + i * 1.55;
        const flash = Math.max(0, Math.sin(ph));
        const lateral = (i % 2 === 0 ? -1 : 1) * (5 + 4 * Math.cos(ph * 0.7));
        const perpX = -fy;
        const perpZ = fx;
        m.position.set(
          cx + perpX * lateral + fx * (Math.sin(ph) * 5),
          cy + 14 + (i % 2) * 5 + Math.cos(ph) * 3,
          cz + perpZ * lateral + fy * (Math.sin(ph) * 5)
        );
        m.rotation.set(Math.PI * 0.35 + i * 0.3, -p.facingAngle + Math.PI * 0.5, ph * 0.8);
        const sc = (isLaunch ? 1.35 : 0.75 + 0.35 * flash);
        m.scale.setScalar(sc);
        mat.opacity = (isLaunch ? 0.85 : 0.65 * flash);
      }

      for (let i = 0; i < SWIRL_COUNT; i++) {
        const m = this.swirls[i];
        const mat = this.swirlMats[i];
        m.visible = true;
        const ang = time * 6.5 + (i / SWIRL_COUNT) * Math.PI * 2;
        const rad = 24 + 9 * Math.sin(time * 9 + i * 1.9);
        const h = 4 + 5 * Math.abs(Math.sin(time * 11 + i));
        m.position.set(cx + Math.cos(ang) * rad, cy + h, cz + Math.sin(ang) * rad);
        const sc = 4.5 + 3.2 * (0.5 + 0.5 * Math.sin(time * 13 + i * 2.1));
        m.scale.set(sc * 1.15, sc * 0.75, sc * 1.15);
        mat.opacity = 0.38;
      }
    } else {
      for (const m of this.streaks) m.visible = false;
      for (const m of this.swirls) m.visible = false;
    }

    // Update flying fur tufts
    for (const p of this.puffs) {
      if (p.age >= p.life) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.mesh.visible = false;
        continue;
      }
      const u = p.age / p.life;
      p.vel.y -= 320 * dt;
      p.vel.multiplyScalar(Math.exp(-dt * 2.4));
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.mesh.position.y < p.floorY + 2) {
        p.mesh.position.y = p.floorY + 2;
        p.vel.y *= -0.25;
      }
      const s = p.baseScale * (1 - u * 0.65);
      p.mesh.scale.set(s * 1.2, s * 0.85, s);
      p.mesh.material.opacity = 0.9 * (1 - u * u);
    }

    // Update expanding launch rings
    for (const r of this.rings) {
      if (r.age >= r.life) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.mesh.visible = false;
        continue;
      }
      const u = r.age / r.life;
      const ease = 1 - (1 - u) * (1 - u);
      r.mesh.scale.setScalar(18 + 82 * ease);
      r.mesh.material.opacity = 0.85 * (1 - u);
    }
  }

  public dispose(): void {
    this.reticleGeo.dispose();
    this.reticleMat.dispose();
    this.streakGeo.dispose();
    for (const m of this.streakMats) m.dispose();
    this.swirlGeo.dispose();
    for (const m of this.swirlMats) m.dispose();
    this.puffGeo.dispose();
    for (const p of this.puffs) p.mesh.material.dispose();
    this.ringGeo.dispose();
    for (const r of this.rings) r.mesh.material.dispose();
  }
}
