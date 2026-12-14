import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// The grip sits between the paws. +Z follows the aim direction, +Y is up.
export function buildWaterGun(group: THREE.Group) {
  const blue = 0x1175dc,
    aqua = 0x04c5da,
    foam = 0xfffcdf,
    navy = 0x102451;
  const mango = 0xffaa18,
    coral = 0xff5841;
  const parts: THREE.BufferGeometry[] = [];
  function piece(
    shape: THREE.BufferGeometry,
    color: number,
    x: number,
    y: number,
    z: number,
    rx = 0,
    ry = 0,
    rz = 0
  ) {
    shape.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x, y, z);
    const geo = shape.index ? shape.toNonIndexed() : shape;
    const colors = new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 3), 3);
    const c = new THREE.Color(color);
    for (let i = 0; i < colors.count; i++) colors.setXYZ(i, c.r, c.g, c.b);
    geo.setAttribute('color', colors);
    parts.push(geo);
  }
  function oval(
    c: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    rx = 0,
    ry = 0,
    rz = 0
  ) {
    piece(new THREE.SphereGeometry(1, 20, 12).scale(w, h, d), c, x, y, z, rx, ry, rz);
  }
  function box(c: number, y: number, z: number, w: number, h: number, d: number, r: number, rx = 0) {
    piece(new RoundedBoxGeometry(w, h, d, 2, r), c, 0, y, z, rx);
  }
  function ring(c: number, z: number, r: number, t: number) {
    piece(new THREE.TorusGeometry(r, t, 8, 28), c, 0, 11, z);
  }

  // Tangerine pump and chunky soft-touch handle.
  box(navy, -1, 0, 9, 21, 10, 3, 0.19);
  box(mango, -9, -1.6, 11, 5, 12, 2);
  box(coral, 1, 7, 5, 8, 5, 2, -0.25);
  box(blue, 4, 13, 10, 5, 17, 2);
  box(mango, 3, 16, 12, 6, 11, 3);
  for (const z of [13, 16, 19]) box(coral, 2, z, 12.5, 3, 1.2, 0.55);

  // Whale silhouette with a cream belly, swept fins and a split tail.
  oval(aqua, 0, 12, 4, 10, 9, 17);
  oval(foam, 0, 8.8, 5, 9.65, 6.7, 15.4);
  oval(blue, 0, 13, -9, 6, 5, 8, 0.42);
  for (const s of [-1, 1]) {
    oval(blue, s * 4.5, 18, -16, 3, 2.3, 7, 0.43, -s * 0.83);
    oval(blue, s * 9.5, 9, -1, 2.5, 3.1, 7, -0.42, -s * 0.35);
    oval(navy, s * 9.25, 13, 8, 1.15, 2.25, 2.1);
    oval(0xffffff, s * 10.2, 13.85, 8.4, 0.44, 0.7, 0.7);
    oval(0xff8473, s * 9.55, 10.4, 6, 0.55, 0.84, 1.75);
  }
  // Glossy stacked nozzle rings read clearly even at the widest camera zoom.
  piece(new THREE.CylinderGeometry(5.4, 7, 9, 28), blue, 0, 11, 20, Math.PI / 2);
  ring(foam, 18, 6.6, 1.35);
  ring(coral, 22, 5.9, 1.65);
  ring(mango, 24.6, 5.45, 1.95);
  piece(new THREE.CylinderGeometry(4.2, 4.2, 1, 28), navy, 0, 11, 25, Math.PI / 2);
  ring(0x63f9ff, 25.6, 2.25, 0.84);

  // Water reservoir with a visible fill line under a clear blue shell.
  box(navy, 19, 1, 13, 4, 22, 2);
  box(0x0f9fff, 22, 1, 12, 7, 21, 3);
  box(0x56faff, 24.4, 1, 12.3, 1.7, 21.5, 0.8);
  box(mango, 29, 0, 9, 3, 10, 1.4);
  box(coral, 30.6, 0, 7, 1.6, 7, 0.75);
  for (const s of [-1, 1]) {
    oval(0xffffff, 6.3 * s, 23, -3, 0.7, 1.35, 1.35);
    oval(0xffffff, 6.3 * s, 22, 1, 0.55, 0.8, 0.8);
  }

  // Batch the molded plastic as a single draw call, leaving only the tank transparent.
  const plastic = new THREE.Mesh(
    mergeGeometries(parts),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.29,
    })
  );
  plastic.castShadow = plastic.receiveShadow = true;
  const tank = new THREE.Mesh(
    new RoundedBoxGeometry(14, 11, 23, 4, 5),
    new THREE.MeshStandardMaterial({
      color: 0x63ecff,
      transparent: true,
      opacity: 0.4,
      roughness: 0.15,
      depthWrite: false,
    })
  );
  tank.position.set(0, 23, 1);
  tank.material.emissive.setHex(0x23eaff);
  tank.material.emissiveIntensity = 0;
  const bubbles = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xeaffff, toneMapped: false }),
    8
  );
  bubbles.visible = false;
  bubbles.frustumCulled = false;
  const transform = new THREE.Matrix4();
  group.add(plastic, tank, bubbles);
  return (charge: number, held: number) => {
    const ready = charge === 1;
    tank.material.emissiveIntensity = charge * (ready ? 1.7 + 0.35 * Math.sin(held * 14) : 1);
    tank.material.opacity = 0.4 + charge * 0.34;
    bubbles.visible = charge > 0;
    if (!bubbles.visible) return;
    for (let i = 0; i < bubbles.count; i++) {
      const u = (held * 2.8 + i * 0.37) % 1;
      const r = Math.sin(u * Math.PI) * (1 + charge * 0.75);
      transform.makeScale(r, r, r);
      transform.setPosition(i % 2 ? 6.25 : -6.25, 20 + u * 7, -5 + Math.floor(i / 2) * 4);
      bubbles.setMatrixAt(i, transform);
    }
    bubbles.instanceMatrix.needsUpdate = true;
  };
}
