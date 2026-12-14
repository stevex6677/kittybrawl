import { buildWaterGun } from './waterGun';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { KitchenItem, KitchenKind } from '../types';
import { getJumpableSurfaceAt } from '../arena';
import { PILLOW_IMPACT_RADIUS, SHARD_RADIUS } from '../kitchenItems';
import type { GameEngine } from '../engine';

const enamel = 0xfff7e0;
const cobalt = 0x2264b4;
const paprika = 0xeb5431;
const pillowTrim = [0xdd7a70, 0x62a896, 0xe8ab48];

// Origin at the middle of the grip. +Y points out of the paws, +Z out of the dish/pillow face.
export class KitchenModel {
  readonly group = new THREE.Group();
  readonly updateCharge?: ReturnType<typeof buildWaterGun>;
  constructor(readonly kind: KitchenKind | 'gun', variant = 0) {
    if (kind === 'pillow') {
      const trim = pillowTrim[variant % pillowTrim.length];
      const addMesh = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => {
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0 })
        );
        mesh.position.set(x, y, z);
        mesh.scale.set(sx, sy, sz);
        mesh.castShadow = mesh.receiveShadow = true;
        this.group.add(mesh);
        return mesh;
      };
      // Plump, oversized fluffy pillow body (noticeably larger than a toy spring!)
      addMesh(new RoundedBoxGeometry(44, 34, 14, 4, 6), 0xfffaf0, 0, 18, 0);
      // Soft puffed belly bulge on front & back so it looks pillowy from every angle
      addMesh(new THREE.SphereGeometry(1, 20, 14), 0xfffdf7, 0, 18, 0, 21, 16, 9.5);
      // Decorative stitched piping rim around the pillow edge
      const pipe = addMesh(new THREE.TorusGeometry(19, 1.5, 8, 32), trim, 0, 18, 0, 1.15, 0.9, 0.8);
      pipe.rotation.z = 0;
      // Cute pinched corner tassels
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          addMesh(new THREE.SphereGeometry(3.4, 10, 8), trim, sx * 21, 18 + sy * 16, 0);
        }
      }
      // Subtle pastel stripe & cat-paw motif on both faces
      for (const sz of [-1, 1]) {
        addMesh(new THREE.BoxGeometry(36, 4.5, 0.6), trim, 0, 18, sz * 8.4);
        for (const [px, py, r] of [[0, -1, 3.2], [-4.2, 2.4, 1.3], [0, 3.6, 1.3], [4.2, 2.4, 1.3]]) {
          const pad = addMesh(new THREE.CylinderGeometry(r, r, 0.7, 10), 0xfffaf0, px, 18 + py, sz * 8.9);
          pad.rotation.x = Math.PI / 2;
        }
      }
      return;
    }
    const pan = kind === 'pan';
    const bowl = kind === 'bowl';
    const center = pan ? 28 : 10;
    const radius = pan ? 16 : bowl ? 12 : 15;
    const height = pan ? 5 : bowl ? 11 : 3;
    const accent = pan ? paprika : bowl ? 0x13a294 : cobalt;
    const add = (geo: THREE.BufferGeometry, color: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color, roughness: pan ? 0.4 : 0.26, metalness: pan ? 0.25 : 0,
      }));
      mesh.position.set(0, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    if (kind === 'gun') {
      this.updateCharge = buildWaterGun(this.group);
      return;
    }
    if (kind === 'dryer') {
      const paint = 0xf45b74, trim = 0xffd38b;
      add(new RoundedBoxGeometry(9, 20, 10, 3, 3), paint, 0, 0);
      add(new RoundedBoxGeometry(10, 5, 11, 2, 2), trim, -7, 0);
      add(new RoundedBoxGeometry(5, 5, 4, 2, 1), enamel, 2, 6);
      const barrel = (a: number, b: number, len: number, z: number, col: number) => {
        add(new THREE.CylinderGeometry(a, b, len, 24), col, 12, z).rotation.x = Math.PI / 2;
      };
      barrel(7, 10, 19, 2, paint);
      barrel(10.5, 10.5, 4, -8, trim);
      barrel(9, 9, 2, -11, 0x303458);
      for (let j = -2; j <= 2; j++) add(new THREE.BoxGeometry(15 - Math.abs(j) * 2, 1, 1), enamel, 12 + j * 3, -12);
      barrel(5, 7, 9, 16, trim);
      barrel(4, 4, 1, 21, 0x183466);
      return;
    }
    const profile = [[0, 0], [radius * 0.62, 0], [radius, height],
      [radius - 1.3, height], [radius * 0.58, 1.4], [0, 1.4]];
    add(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 32),
      pan ? 0x283241 : enamel, center, 0).rotation.x = Math.PI / 2;
    add(new THREE.TorusGeometry(radius - 0.5, 1, 8, 36), accent, center, height);
    if (pan) {
      add(new THREE.CylinderGeometry(2.1, 2.5, 25, 12), 0x342831, 6, 2);
      add(new THREE.CylinderGeometry(2.6, 2.6, 13, 12), paprika, 0, 2);
      add(new THREE.TorusGeometry(10, 1.4, 8, 32), 0xe29155, center, 0);
      add(new THREE.CylinderGeometry(4, 4, 0.6, 18), paprika, center, 1.6).rotation.x = Math.PI / 2;
    } else {
      add(new THREE.TorusGeometry(radius * 0.51, 0.65, 6, 28), accent, center, 1.6);
      for (const [x, y, r] of [[0, -1, 2.5], [-3, 2, 1], [0, 3, 1], [3, 2, 1]]) {
        const pad = add(new THREE.CylinderGeometry(r, r, 0.6, 10), accent, center + y, 1.6);
        pad.rotation.x = Math.PI / 2;
        pad.position.x = x;
      }
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse(o => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
  }
}

class KitchenSlot {
  readonly root = new THREE.Group();
  readonly puffRoot = new THREE.Group();
  private readonly model: KitchenModel;
  private readonly pivot = new THREE.Group();
  private readonly ring = new THREE.Mesh(new THREE.RingGeometry(22, 25, 48),
    new THREE.MeshBasicMaterial({ color: 0xffc545, transparent: true, depthWrite: false }));
  private readonly puffRing = new THREE.Mesh(new THREE.RingGeometry(21, 25, 48),
    new THREE.MeshBasicMaterial({ color: 0xfff8e4, transparent: true, depthWrite: false }));
  private readonly shards: THREE.InstancedMesh;
  private readonly shard = new THREE.Object3D();

  constructor(readonly kind: KitchenKind, variant = 0) {
    const pillow = kind === 'pillow';
    this.model = new KitchenModel(kind, variant);
    this.model.group.position.y = kind === 'dryer' ? 0 : kind === 'pan' ? -16 : pillow ? -18 : -10;
    this.pivot.add(this.model.group);
    this.ring.rotation.x = -Math.PI / 2;
    this.puffRing.rotation.x = -Math.PI / 2;
    const shardGeo = pillow ? new THREE.SphereGeometry(1, 8, 6) : new THREE.TetrahedronGeometry(1);
    this.shards = new THREE.InstancedMesh(
      shardGeo,
      new THREE.MeshStandardMaterial({ roughness: pillow ? 0.85 : 0.3 }),
      pillow ? 18 : 14
    );
    this.shards.frustumCulled = false;
    for (let i = 0; i < this.shards.count; i++) {
      const c = pillow
        ? (i % 3 === 0 ? 0xffffff : i % 3 === 1 ? 0xfff3de : pillowTrim[variant % pillowTrim.length])
        : (i % 3 ? enamel : kind === 'plate' ? cobalt : 0x13a294);
      this.shards.setColorAt(i, new THREE.Color(c));
    }
    this.root.add(this.pivot, this.ring);
    if (pillow) {
      this.puffRoot.add(this.puffRing, this.shards);
    } else {
      this.root.add(this.shards);
    }
  }

  update(item: KitchenItem, engine: GameEngine) {
    const { state, age, pos, z } = item;
    const pillow = item.kind === 'pillow';
    this.root.visible = state === 'ready' || state === 'air' || (item.kind !== 'dryer' && state === 'broken' && age < 0.86);
    if (this.root.visible) {
      this.root.position.set(pos.x, z, pos.y);
      this.pivot.visible = state !== 'broken';
      this.ring.visible = state === 'ready';
      if (!pillow) this.shards.visible = state === 'broken';
      if (state === 'ready' && item.rackAccess) {
        // Stand the plates in their actual slots, slightly tilted toward the player.
        this.ring.visible = false;
        const rise = THREE.MathUtils.smoothstep(age, 0, 0.18);
        this.pivot.position.y = 25 - 12 * (1 - rise);
        this.pivot.rotation.set(-0.12, 1.14, -0.08, 'YXZ');
        this.pivot.scale.setScalar(1.22 * rise);
      } else if (state === 'ready') {
        const pulse = Math.sin(engine.simTime * 4);
        this.pivot.position.y = (item.kind === 'dryer' ? 13 : pillow ? 9 : 3) + pulse * (pillow ? 1.4 : 1.2);
        if (item.kind === 'dryer') this.pivot.rotation.set(0, -0.6, -Math.PI / 2);
        else this.pivot.rotation.set(-Math.PI / 2, 0, pillow ? (item.variant ?? 0) * 0.35 - 0.25 : -0.9);
        this.pivot.scale.setScalar(1);
        this.ring.material.color.setHex(0xffc545);
        this.ring.position.y = 1.8;
        this.ring.scale.setScalar((pillow ? 1.32 : 1) * (1 + 0.08 * pulse));
        this.ring.material.opacity = 0.78 + 0.19 * pulse;
      } else if (state === 'air') {
        this.pivot.scale.setScalar(pillow ? 1.12 : 1);
        this.pivot.position.y = 0;
        this.pivot.rotation.set(
          -Math.PI / 2 + (item.kind === 'plate' ? 0.22 : pillow ? age * 9 : age * 13),
          -item.angle,
          age * (pillow ? 12 : 18),
          'YXZ'
        );
      } else if (!pillow) {
        if (item.groundBurst && age < 0.32) {
          this.ring.visible = true;
          const u = age / 0.32;
          this.ring.position.y = 1.8;
          this.ring.scale.setScalar(SHARD_RADIUS / 25 * (1 - (1 - u) ** 4));
          this.ring.material.color.setHex(0xffe790);
          this.ring.material.opacity = 0.8 * (1 - u);
        }
        // Fragments fan out, tumble, bounce once and shrink away.
        for (let i = 0; i < this.shards.count; i++) {
          const a = i * 2.4;
          const reach = item.groundBurst ? SHARD_RADIUS * (0.45 + 0.55 * i / (this.shards.count - 1)) : 28 + i * 2;
          const length = reach * (1 - Math.exp(-7 * age));
          const x = length * Math.cos(a), y = length * Math.sin(a);
          const surface = getJumpableSurfaceAt(engine.arena, { x: pos.x + x, y: pos.y + y }, 0);
          const speed = 104 + (i * 41) % 106;
          const land = (speed + Math.sqrt(speed ** 2 + 1600 * Math.max(0, z - surface))) / 800;
          const t = age - land;
          const h = t < 0 ? z + speed * age - 400 * age ** 2 : surface + Math.max(0, 65 * t - 400 * t * t);
          this.shard.position.set(x, Math.max(surface, h) + 2 - z, y);
          this.shard.rotation.set(age * 9 + a, a, age * 16);
          this.shard.scale.set(5, 2, 4).multiplyScalar(THREE.MathUtils.clamp((0.86 - age) * 4, 0, 1));
          this.shard.updateMatrix();
          this.shards.setMatrixAt(i, this.shard.matrix);
        }
        this.shards.instanceMatrix.needsUpdate = true;
      }
    }

    // Pillow feather cloud + wide fluffy whump shock ring (plays at impact site while pillow stays ready!)
    if (pillow) {
      const pAge = item.puffAge;
      const showPuff = pAge !== undefined && pAge < 0.92 && !!item.puffPos;
      this.puffRoot.visible = showPuff;
      if (showPuff && item.puffPos) {
        const px = item.puffPos.x;
        const pz = item.puffPos.y;
        const py = item.puffZ ?? 0;
        this.puffRoot.position.set(px, py, pz);
        this.puffRing.visible = pAge < 0.38;
        if (this.puffRing.visible) {
          const u = pAge / 0.38;
          this.puffRing.position.y = 2.2;
          this.puffRing.scale.setScalar((PILLOW_IMPACT_RADIUS / 25) * (1 - (1 - u) ** 3));
          this.puffRing.material.opacity = 0.82 * (1 - u);
        }
        this.shards.visible = true;
        for (let i = 0; i < this.shards.count; i++) {
          const a = i * 2.39996;
          const reach = PILLOW_IMPACT_RADIUS * (0.38 + 0.65 * (i / (this.shards.count - 1)));
          const spread = reach * (1 - Math.exp(-5.2 * pAge));
          const sway = Math.sin(pAge * 8 + i * 1.7) * 8;
          const fx = spread * Math.cos(a) + sway * Math.sin(a);
          const fz = spread * Math.sin(a) - sway * Math.cos(a);
          const lift = 36 + (i % 5) * 14;
          const fy = Math.max(2, lift * Math.sin(Math.min(1, pAge / 0.85) * Math.PI * 0.72) + 18 * (1 - pAge));
          this.shard.position.set(fx, fy, fz);
          this.shard.rotation.set(pAge * 4 + a, a + pAge * 2.5, Math.sin(pAge * 7 + i) * 0.9);
          const fade = THREE.MathUtils.clamp((0.92 - pAge) * 3.5, 0, 1);
          this.shard.scale.set(7.5 * fade, 1.3 * fade, 3.2 * fade);
          this.shard.updateMatrix();
          this.shards.setMatrixAt(i, this.shard.matrix);
        }
        this.shards.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.puffRoot.removeFromParent();
    this.model.dispose();
    this.shards.dispose();
    for (const o of [this.shards, this.ring, this.puffRing]) {
      o.geometry.dispose();
      const mat = o.material;
      if (Array.isArray(mat)) mat.forEach(m => m.dispose());
      else mat.dispose();
    }
  }
}

export class KitchenItems3D {
  private slots: KitchenSlot[] = [];
  private signature = '';
  update(engine: GameEngine, root: THREE.Group) {
    const items = engine.kitchenItems;
    const sig = items.map(i => `${i.kind}:${i.variant ?? 0}`).join(',');
    if (sig !== this.signature) {
      this.dispose();
      this.signature = sig;
      this.slots = items.map(item => new KitchenSlot(item.kind, item.variant ?? 0));
      for (const slot of this.slots) {
        root.add(slot.root);
        if (slot.kind === 'pillow') root.add(slot.puffRoot);
      }
    }
    items.forEach((item, i) => this.slots[i].update(item, engine));
  }
  dispose() {
    for (const slot of this.slots) slot.dispose();
    this.slots.length = 0;
    this.signature = '';
  }
}
