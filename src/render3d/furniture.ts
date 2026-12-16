import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export class Furniture {
  protected readonly shapes = {
    box: new THREE.BoxGeometry(),
    soft: new RoundedBoxGeometry(1, 1, 1, 2, 0.07),
    round: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    bowl: new THREE.CylinderGeometry(0.5, 0.32, 1, 24),
    ball: new THREE.SphereGeometry(0.5, 16, 10),
    arch: new THREE.TorusGeometry(0.5, 0.07, 8, 24, Math.PI),
  };
  protected readonly batches = new Map<THREE.BufferGeometry, THREE.Mesh[]>();

  protected part(
    shape: keyof typeof this.shapes,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number
  ) {
    const geometry = this.shapes[shape];
    const piece = new THREE.Mesh(geometry, this.material);
    piece.position.set(x, y, z);
    piece.scale.set(w, h, d);
    piece.userData.color = color;
    if (!this.batches.has(geometry)) this.batches.set(geometry, []);
    this.batches.get(geometry)!.push(piece);
    return piece.rotation;
  }

  protected readonly material = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  protected box = this.part.bind(this, 'box');
  protected soft = this.part.bind(this, 'soft');
  protected ball = this.part.bind(this, 'ball');
  protected round = this.part.bind(this, 'round');

  protected plant(x: number, y: number, z: number) {
    this.part('bowl', 0xf57953, x, y + 10, z, 30, 20, 30);
    this.round(0x864532, x, y + 20, z, 26, 2, 26);
    for (let i = -2; i <= 2; i++) {
      this.ball(i % 2 ? 0x55974a : 0x8bbb42, x + i * 7, y + 34 - i * i * 2, z + (i % 2) * 6, 13, 35, 11).z =
        -i * 0.54;
    }
  }

  /**
   * Builds a single prop into its own standalone THREE.Group with cloned materials
   * (instead of merging into the room-wide InstancedMesh), allowing per-prop occlusion fade.
   */
  protected isolate(root: THREE.Group, buildFn: () => void): THREE.Group {
    const saved = new Map(this.batches);
    this.batches.clear();
    buildFn();
    const group = new THREE.Group();
    for (const [geo, items] of this.batches) {
      const mat = this.material.clone();
      mat.userData.fadeOwned = true;
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((p, i) => {
        p.updateMatrix();
        mesh.setMatrixAt(i, p.matrix);
        mesh.setColorAt(i, new THREE.Color(p.userData.color));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.batches.clear();
    for (const [k, v] of saved) this.batches.set(k, v);
    root.add(group);
    return group;
  }

  protected finish(root: THREE.Group) {
    for (const [geo, items] of this.batches) {
      const mesh = new THREE.InstancedMesh(geo, this.material, items.length);
      items.forEach((p, i) => {
        p.updateMatrix();
        mesh.setMatrixAt(i, p.matrix);
        mesh.setColorAt(i, new THREE.Color(p.userData.color));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
    }
    this.batches.clear();
  }
}
