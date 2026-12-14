import * as THREE from 'three';
import { BATH, inRefillRange, windBlocked } from '../bathroom';
import type { GameEngine } from '../engine';

// A glossy drop with a white keyline stays legible on both the mint tiles and the dark rug.
function waterDrop() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const water = g.createLinearGradient(0, 10, 0, 116);
  water.addColorStop(0, '#95fffa');
  water.addColorStop(0.45, '#17d6ff');
  water.addColorStop(0.85, '#087aea');
  water.addColorStop(1, '#38cfff');
  g.beginPath();
  g.moveTo(60, 12);
  g.quadraticCurveTo(64, 5, 68, 12);
  g.bezierCurveTo(79, 33, 105, 55, 105, 76);
  g.bezierCurveTo(105, 130, 23, 130, 23, 76);
  g.bezierCurveTo(23, 55, 49, 33, 60, 12);
  g.closePath();
  g.lineJoin = g.lineCap = 'round';
  g.strokeStyle = '#ffffff';
  g.lineWidth = 15;
  g.stroke();
  g.strokeStyle = '#045795';
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = water;
  g.fill();
  g.beginPath();
  g.moveTo(41, 71);
  g.quadraticCurveTo(42, 63, 52, 51);
  g.lineWidth = 10;
  g.strokeStyle = '#efffff';
  g.stroke();
  g.beginPath();
  g.arc(64, 75, 29, 0.32, 1.24);
  g.lineWidth = 5;
  g.strokeStyle = '#75ffff';
  g.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// One transparent batch for water, refill bubbles, falling drops and wind streaks.
export class BathEffects {
  private drop = new THREE.SpriteMaterial({ map: waterDrop(), depthWrite: false, toneMapped: false });
  private wave = new THREE.RingGeometry(0.94, 1, 64).rotateX(-Math.PI / 2);
  private sources: ReturnType<BathEffects['makeSource']>[] = [];
  private mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 10, 7),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.78, depthWrite: false, toneMapped: false }),
    768
  );
  private part = new THREE.Object3D();
  private color = new THREE.Color();

  constructor(private root: THREE.Group) {
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(this.mesh);
  }

  private makeSource() {
    const icon = new THREE.Sprite(this.drop);
    const ripple = new THREE.Mesh(this.wave, new THREE.MeshBasicMaterial({
      color: 0xdfffff, transparent: true, depthWrite: false, toneMapped: false,
    }));
    this.root.add(icon, ripple);
    return { icon, ripple, phase: 0, lastTime: 0 };
  }

  private add(
    x: number,
    y: number,
    z: number,
    length: number,
    height: number,
    width: number,
    color: number,
    angle = 0,
    pitch = 0
  ) {
    const m = this.mesh;
    if (m.count >= m.instanceMatrix.count) return;
    this.part.position.set(x, y, z);
    this.part.rotation.set(0, -angle, pitch, 'YXZ');
    this.part.scale.set(length, height, width);
    this.part.updateMatrix();
    m.setMatrixAt(m.count, this.part.matrix);
    m.setColorAt(m.count++, this.color.setHex(color));
  }

  update(e: GameEngine) {
    const t = e.simTime;
    this.mesh.count = 0;
    let pulse = 1;
    for (const p of e.players) {
      if (!p.isAi && p.hp > 0 && !p.springs && p.emptySpringFlashTimer > 0) {
        pulse = Math.max(pulse, 1 + 0.35 * Math.sin(Math.PI * p.emptySpringFlashTimer / BATH.emptyFlashTime));
      }
    }
    for (const [i, s] of e.arena.bath!.sources.entries()) {
      const marker = this.sources[i] ??= this.makeSource();
      const { icon, ripple } = marker;
      let filling = false;
      let clearance = 1;
      for (const p of e.players) {
        if (p.hp <= 0 || !inRefillRange(s, p.pos)) continue;
        if (p.springs < BATH.capacity) filling = true;
        const d = Math.hypot(s.x - p.pos.x, s.y - p.pos.y);
        clearance = Math.min(clearance, THREE.MathUtils.smoothstep(d, 22, 57));
      }
      icon.position.set(s.x, 36 + 4 * Math.sin(t * 3), s.y);
      icon.visible = clearance > 0;
      icon.scale.setScalar(52 * pulse * clearance);
      // Change cadence on entry without jumping to a different ripple radius.
      const elapsed = Math.max(0, t - marker.lastTime);
      marker.lastTime = t;
      marker.phase = (marker.phase + elapsed * (filling ? BATH.refillRate : 0.65)) % 1;
      ripple.position.set(s.x, 1.5, s.y);
      ripple.scale.setScalar(BATH.refillRadius * (0.21 + 0.75 * marker.phase));
      ripple.material.opacity = Math.sin(marker.phase * Math.PI) * (filling ? 1 : 0.65);
    }
    // The weapon is held above the projectile hitbox. Ease the jet down to its
    // physical height as it leaves the nozzle.
    for (const d of e.darts) {
      const a = d.angle;
      const width = d.powerShot ? BATH.power.width : 1;
      const len = Math.min(d.powerShot ? 56 : 39, d.distanceTraveled / 2);
      const front = BATH.jetLift * Math.max(0, 1 - d.distanceTraveled / BATH.jetSettleDistance);
      const back = BATH.jetLift * Math.max(0, 1 - (d.distanceTraveled - 2 * len) / BATH.jetSettleDistance);
      const z = d.z + (front + back) / 2;
      const pitch = Math.atan2(front - back, 2 * len);
      const x = d.pos.x - Math.cos(a) * len,
        y = d.pos.y - Math.sin(a) * len;
      this.add(x, z, y, len, 6 * width, 6 * width, d.powerShot ? 0x0071ff : 0x009dff, a, pitch);
      this.add(x, z + 3 * width, y, len, 2 * width, 2 * width, d.powerShot ? 0x5bfaff : 0xcaffff, a, pitch);
      if (d.powerShot) this.add(x, z + 8, y, len * 0.85, 1.5, 1.5, 0xffffff, a, pitch);
      const drops = d.powerShot ? 16 : 8;
      for (let i = 0; i < drops; i++) {
        const r = (i * len * 2) / drops;
        const side = Math.cos(i * 7) * 7 * width;
        this.add(
          d.pos.x - Math.cos(a) * r - Math.sin(a) * side,
          d.z + front + (back - front) * i / drops + Math.sin(i * 3 + t * 23) * 8 * width,
          d.pos.y - Math.sin(a) * r + Math.cos(a) * side,
          4,
          2,
          2,
          d.powerShot && i % 2 ? 0x008cff : 0x71eaff,
          a
        );
      }
    }
    for (const p of e.players) {
      const { wet, refill } = p.bath!;
      const { x, y } = p.pos;
      // Two short trails behind the paws mark a skid without implying the cat is soaked.
      if (p.bath!.sliding && p.hp > 0) {
        const angle = Math.atan2(p.vel.y, p.vel.x);
        const dx = Math.cos(angle),
          dy = Math.sin(angle);
        for (const side of [-1, 1]) {
          for (let i = 0; i < 3; i++) {
            const u = (t * 3 + i / 3) % 1;
            const back = 12 + u * 46;
            const across = side * (11 + u * 7);
            this.add(
              x - back * dx - across * dy,
              1.8,
              y - back * dy + across * dx,
              10 * (1 - u),
              0.8,
              1.8 * (1 - u),
              0xf3ffff,
              angle + side * 0.12
            );
          }
        }
      }
      for (let i = 0; i < wet * 4; i++) {
        const u = (t * 1.65 + i * 0.37) % 1;
        this.add(
          x + Math.cos(i * 4) * 21,
          p.z + 33 * (1 - u * u),
          y + Math.sin(i * 4) * 21,
          1.8,
          2 + u * 3,
          1.8,
          0x0088f8
        );
      }
      if (refill)
        for (let i = 0; i < 12; i++) {
          const a = t * 6 + i * 2;
          this.add(
            x + Math.cos(a) * 31,
            p.z + ((refill + i / 12) % 1) * 68,
            y + Math.sin(a) * 31,
            3,
            5,
            3,
            i % 2 ? 0x00bcff : 0xffffff
          );
        }
      const mode = p.kitchenItem?.blow;
      if (!mode) continue;
      for (let i = 0; i < 60; i++) {
        const u = (t * 2 + i * 0.217) % 1;
        const a = p.facingAngle + (((i % 9) - 4) * BATH.halfAngle) / 4;
        const r = mode === 'self' ? 42 - u * 38 : 36 + (BATH.windRange - 36) * u;
        const to = { x: x + Math.cos(a) * r, y: y + Math.sin(a) * r };
        if (mode === 'out' && windBlocked(e.arena, p, to, p.z)) continue;
        const z = p.z + 57 - (mode === 'out' ? 25 * u : 0) + Math.sin(i * 15 + u * 5) * (mode === 'self' ? 13 : 9);
        this.add(to.x, z, to.y, mode === 'self' ? 6 : i % 3 ? 4 : 26, 2.1, 2.1, i % 3 ? 0x9bebff : 0xffffff, a);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  dispose() {
    for (const { icon, ripple } of this.sources) {
      icon.removeFromParent();
      ripple.removeFromParent();
      ripple.material.dispose();
    }
    this.drop.map?.dispose();
    this.drop.dispose();
    this.wave.dispose();
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
