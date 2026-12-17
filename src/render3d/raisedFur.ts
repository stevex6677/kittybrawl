import * as THREE from 'three';

export interface RaisedFurOptions {
  tailBones: readonly string[];
  headBones: readonly string[];
  backX: number;
  backY: number;
  halfWidth: number;
  headPos?: THREE.Vector3 | null;
}

/**
 * Sample fur locks across the cat's entire coat in the posed rest frame (+X forward, +Y up):
 * tail, rump, back, flanks, shoulders, chest, neck ruff, and back/cheeks of the head, while
 * keeping the face (eyes/nose/mouth), ear tips, and paw soles clean.
 *
 * Evaluates each vertex using its exact blended bone skinning matrix so both standard GLB models
 * and `*-anim.glb` models (whose raw bind-space vertices differ in scale/origin from their posed
 * rest skeleton) produce consistent, full-body raised fur locks in a single draw call.
 */
export function createRaisedFur(
  skin: THREE.SkinnedMesh,
  options: RaisedFurOptions
): THREE.SkinnedMesh {
  const { tailBones, headBones, backX, backY, halfWidth, headPos } = options;
  const a = skin.geometry.attributes;
  const skeleton = skin.skeleton;
  const bones = skeleton.bones;
  const tailMask = bones.map((b) => tailBones.includes(b.name));
  const headMask = bones.map((b) => headBones.includes(b.name));

  // Precompute per-bone world skinning matrices:
  //   M_bone[b] = skin.matrixWorld * bindMatrixInverse * bone[b].matrixWorld * boneInverses[b] * bindMatrix
  // so for any vertex i, M_i = sum_j(w_ij * M_bone[b_ij]) maps bind-local position directly into
  // the posed restFrame space (+X forward, +Y up, height ~0..1) and M_i^-1 maps back to bind space.
  const preSkin = new THREE.Matrix4().multiplyMatrices(skin.matrixWorld, skin.bindMatrixInverse);
  const boneMats = bones.map((bone, idx) => {
    const m = new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, skeleton.boneInverses[idx]);
    m.premultiply(preSkin);
    m.multiply(skin.bindMatrix);
    return m;
  });

  const pos: number[] = [];
  const normals: number[] = [];
  const uv: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const faces: number[] = [];
  const coat: number[] = [];
  const covered: number[] = [];
  const wind: number[] = [];

  const mVert = new THREE.Matrix4();
  const mVertInv = new THREE.Matrix4();
  const normalMat = new THREE.Matrix3();
  const linearInv = new THREE.Matrix3();
  const root = new THREE.Vector3();
  const n = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const across = new THREE.Vector3();
  const radial = new THREE.Vector3();
  const point = new THREE.Vector3();
  const occupied = new Set<number>();
  const sides = 5;

  const headX = headPos ? headPos.x : backX + 0.16;
  const headY = headPos ? headPos.y : backY + 0.2;

  for (let i = 0; i < a.position.count; i++) {
    // Build the exact blended 4x4 rest-pose skinning matrix for this vertex
    const me = mVert.elements;
    me.fill(0);
    let tailWeight = 0;
    let headWeight = 0;
    let totalW = 0;
    for (let j = 0; j < 4; j++) {
      const w = a.skinWeight.getComponent(i, j);
      if (w <= 0) continue;
      const bi = a.skinIndex.getComponent(i, j);
      const bm = boneMats[bi];
      if (!bm) continue;
      const be = bm.elements;
      for (let c = 0; c < 16; c++) me[c] += be[c] * w;
      totalW += w;
      if (tailMask[bi]) tailWeight += w;
      if (headMask[bi]) headWeight += w;
    }
    if (totalW <= 1e-4) {
      mVert.copy(skin.matrixWorld);
    }

    root.fromBufferAttribute(a.position, i).applyMatrix4(mVert);
    normalMat.getNormalMatrix(mVert);
    n.fromBufferAttribute(a.normal, i).applyNormalMatrix(normalMat).normalize();

    const onTail = tailWeight > 0.52;
    const onHead = headWeight > 0.35 || (root.y > headY - 0.08 && root.x > headX - 0.06);

    if (!onTail) {
      // Keep bottom of paws/toes and downward-facing underside clean
      if (root.y < 0.14 || n.y < -0.42) continue;

      if (onHead) {
        // Keep the face (eyes, muzzle, nose, mouth) and upper ear tips crisp & unobstructed,
        // while allowing fluffy ruff, cheeks, scruff, and back of head to bristle!
        if (root.y > headY + 0.13) continue;
        if (n.x > 0.22 && Math.abs(n.z) < 0.74 && root.y > headY - 0.14) continue;
        if (root.x > headX + 0.1 && root.y > headY - 0.12) continue;
      }
    }

    // Model-space spacing keeps dense meshes from growing disproportionately more fur.
    const step = onTail ? 0.039 : onHead ? 0.068 : 0.062;
    const key =
      Math.round(root.x / step) * 65536 +
      Math.round(root.y / step) * 256 +
      Math.round(root.z / step) +
      (onTail ? 1e7 : 0);
    if (occupied.has(key)) continue;
    occupied.add(key);

    mVertInv.copy(mVert).invert();
    linearInv.setFromMatrix4(mVertInv);

    // Only compress dorsal mid-back locks directly beneath worn backpack/vest gear
    const underGear =
      !onTail &&
      !onHead &&
      Math.abs(root.x - backX) < 0.18 &&
      root.y > backY - halfWidth * 0.65 &&
      n.y > 0.25;

    const variation = 0.85 + 0.3 * Math.sin(key * 13.7);
    const length = (onTail ? 0.082 : onHead ? 0.072 : 0.088) * variation;
    const width = onTail ? 0.036 : onHead ? 0.044 : 0.052;
    // Sweep back on the spine/flanks, but flare outward & slightly up on the front chest so locks
    // never fold back into the chest mesh.
    const backSweep = onTail
      ? 0.016
      : 0.044 * Math.max(0, 1 - Math.max(0, n.x) * 1.45);
    const upLift = onTail ? 0.028 : onHead ? 0.026 : 0.04;

    tangent
      .set(0, Math.abs(n.y) < 0.9 ? 1 : 0, Math.abs(n.y) < 0.9 ? 0 : 1)
      .cross(n)
      .normalize();
    across.crossVectors(n, tangent);
    const start = pos.length / 3;
    point.copy(root).addScaledVector(n, -0.014).applyMatrix4(mVertInv);
    const bx = point.x;
    const by = point.y;
    const bz = point.z;

    // Two rings taper to a swept tip. Relative morphs unfold from just below
    // the skin, so covered locks can stay compressed without moving the prop.
    for (let k = 0; k <= sides * 2; k++) {
      const t = Math.floor(k / sides) / 2;
      const angle = ((k % sides) * 2 * Math.PI) / sides;
      radial
        .copy(tangent)
        .multiplyScalar(Math.cos(angle))
        .addScaledVector(across, Math.sin(angle));
      point
        .copy(root)
        .addScaledVector(n, t * length - 0.014 * (1 - t))
        .addScaledVector(radial, width * (1 - t * t));
      point.x -= backSweep * t * t;
      point.y += upLift * t * t;
      point.applyMatrix4(mVertInv);
      pos.push(bx, by, bz);

      const dx = point.x - bx;
      const dy = point.y - by;
      const dz = point.z - bz;
      coat.push(underGear ? 0 : dx, underGear ? 0 : dy, underGear ? 0 : dz);
      covered.push(underGear ? dx : 0, underGear ? dy : 0, underGear ? dz : 0);

      point.set(-(underGear ? 0 : 0.032) * t * t, 0, 0).applyMatrix3(linearInv);
      wind.push(point.x, point.y, point.z);

      point
        .copy(n)
        .addScaledVector(radial, t === 1 ? 0 : 0.48)
        .transformDirection(mVertInv)
        .normalize();
      normals.push(point.x, point.y, point.z);
      uv.push(a.uv.getX(i), a.uv.getY(i));
      for (let j = 0; j < 4; j++) {
        joints.push(a.skinIndex.getComponent(i, j));
        weights.push(a.skinWeight.getComponent(i, j));
      }
      if (k < sides) {
        const current = start + k;
        const next = start + ((k + 1) % sides);
        faces.push(
          current,
          next,
          current + sides,
          next,
          next + sides,
          current + sides,
          current + sides,
          next + sides,
          start + 2 * sides
        );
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
  geometry.morphAttributes.position = [coat, covered, wind].map(
    (v) => new THREE.Float32BufferAttribute(v, 3)
  );
  const fur = new THREE.SkinnedMesh(geometry, skin.material);
  fur.name = 'RaisedFur';
  fur.bind(skin.skeleton, skin.bindMatrix);
  fur.frustumCulled = false;
  fur.visible = false;
  skin.add(fur);
  return fur;
}
