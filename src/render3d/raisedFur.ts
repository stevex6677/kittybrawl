import * as THREE from 'three';

/**
 * Sample locks from the coat in the aligned rest pose (+X forward, +Y up).
 * Each lock inherits the root vertex's fur texture and skinning, including
 * blended tail joints. All locks on a cat share one draw call.
 */
export function createRaisedFur(
  skin: THREE.SkinnedMesh,
  tailBones: readonly string[],
  backX: number,
  backY: number,
  halfWidth: number
): THREE.SkinnedMesh {
  const a = skin.geometry.attributes;
  const tail = skin.skeleton.bones.map(b => tailBones.includes(b.name));
  const toLocal = skin.matrixWorld.clone().invert();
  const linear = new THREE.Matrix3().setFromMatrix4(toLocal);
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(skin.matrixWorld);
  const pos: number[] = [], normals: number[] = [], uv: number[] = [];
  const joints: number[] = [], weights: number[] = [], faces: number[] = [];
  const coat: number[] = [], covered: number[] = [], wind: number[] = [];
  const root = new THREE.Vector3(), n = new THREE.Vector3();
  const tangent = new THREE.Vector3(), across = new THREE.Vector3();
  const radial = new THREE.Vector3(), point = new THREE.Vector3();
  const occupied = new Set<number>();
  const sides = 5;

  for (let i = 0; i < a.position.count; i++) {
    root.fromBufferAttribute(a.position, i).applyMatrix4(skin.matrixWorld);
    if (root.x > backX + 0.22 || root.y < backY - halfWidth * 1.65) continue;
    let tailWeight = 0;
    for (let j = 0; j < 4; j++) {
      if (tail[a.skinIndex.getComponent(i, j)]) tailWeight += a.skinWeight.getComponent(i, j);
    }
    const onTail = tailWeight > 0.58 && root.x < backX - 0.12;
    n.fromBufferAttribute(a.normal, i).applyNormalMatrix(normalMatrix);
    if (!onTail && (n.y < -0.2 || n.x > 0.5 || root.y > backY + 0.045)) continue;

    // Model-space spacing keeps dense meshes from growing disproportionately more fur.
    const step = onTail ? 0.039 : 0.065;
    const key = Math.round(root.x / step) * 65536 + Math.round(root.y / step) * 256 +
      Math.round(root.z / step) + (onTail ? 1e7 : 0);
    if (occupied.has(key)) continue;
    occupied.add(key);

    const underGear = !onTail && Math.abs(root.x - backX) < 0.2;
    const variation = 0.85 + 0.3 * Math.sin(key * 13.7);
    const length = (onTail ? 0.078 : 0.09) * variation;
    const width = onTail ? 0.036 : 0.055;
    tangent.set(0, Math.abs(n.y) < 0.9 ? 1 : 0, Math.abs(n.y) < 0.9 ? 0 : 1)
      .cross(n).normalize();
    across.crossVectors(n, tangent);
    const start = pos.length / 3;
    point.copy(root).addScaledVector(n, -0.016).applyMatrix4(toLocal);
    const bx = point.x, by = point.y, bz = point.z;

    // Two rings taper to a swept tip. Relative morphs unfold from just below
    // the skin, so covered locks can stay compressed without moving the prop.
    for (let k = 0; k <= sides * 2; k++) {
      const t = Math.floor(k / sides) / 2;
      const angle = (k % sides) * 2 * Math.PI / sides;
      radial.copy(tangent).multiplyScalar(Math.cos(angle)).addScaledVector(across, Math.sin(angle));
      point.copy(root).addScaledVector(n, t * length - 0.016 * (1 - t))
        .addScaledVector(radial, width * (1 - t * t));
      point.x -= (onTail ? 0.016 : 0.05) * t * t;
      point.y += (onTail ? 0.03 : 0.045) * t * t;
      point.applyMatrix4(toLocal);
      pos.push(bx, by, bz);
      const dx = point.x - bx, dy = point.y - by, dz = point.z - bz;
      coat.push(underGear ? 0 : dx, underGear ? 0 : dy, underGear ? 0 : dz);
      covered.push(underGear ? dx : 0, underGear ? dy : 0, underGear ? dz : 0);
      point.set(-(underGear ? 0 : 0.035) * t * t, 0, 0).applyMatrix3(linear);
      wind.push(point.x, point.y, point.z);
      point.copy(n).addScaledVector(radial, t === 1 ? 0 : 0.48).transformDirection(toLocal);
      normals.push(point.x, point.y, point.z);
      uv.push(a.uv.getX(i), a.uv.getY(i));
      for (let j = 0; j < 4; j++) {
        joints.push(a.skinIndex.getComponent(i, j));
        weights.push(a.skinWeight.getComponent(i, j));
      }
      if (k < sides) {
        const current = start + k, next = start + (k + 1) % sides;
        faces.push(current, next, current + sides, next, next + sides, current + sides,
          current + sides, next + sides, start + 2 * sides);
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(faces);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [coat, covered, wind].map(v => new THREE.Float32BufferAttribute(v, 3));
  const fur = new THREE.SkinnedMesh(geometry, skin.material);
  fur.name = 'RaisedFur';
  fur.bind(skin.skeleton, skin.bindMatrix);
  fur.frustumCulled = false;
  fur.visible = false;
  skin.add(fur);
  return fur;
}
