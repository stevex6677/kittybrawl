import * as THREE from 'three';

export interface RaisedFurOptions {
  localScale: number;
  tailBones: readonly string[];
  headBones: readonly string[];
  backX: number;
  backY: number;
  halfWidth: number;
  headPos?: THREE.Vector3 | null;
}

/** Sample the aligned rest pose once. The auto rigs have different forward
 * axes and head rotations, so store the local sweep and coverage at each
 * selected root before the animation mixer starts posing the cat. */
export function sampleBristles(
  skin: THREE.SkinnedMesh,
  options: RaisedFurOptions
) {
  const { tailBones, headBones, backX, backY, halfWidth, headPos } = options;
  const a = skin.geometry.attributes;
  const skeleton = skin.skeleton;
  const bones = skeleton.bones;
  const tailMask = bones.map((b) => tailBones.includes(b.name) || /^tail_\d+$/.test(b.name));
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

  const roots: number[] = [];
  const flow = new THREE.BufferAttribute(new Float32Array(4 * a.position.count), 4);
  const regions = new THREE.BufferAttribute(new Float32Array(4 * a.position.count), 4);
  const mVert = new THREE.Matrix4();
  const mVertInv = new THREE.Matrix4();
  const normalMat = new THREE.Matrix3();
  const root = new THREE.Vector3();
  const n = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  const downward = new THREE.Vector3();
  const occupied = new Set<number>();
  const smooth = THREE.MathUtils.smoothstep;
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
      if (root.y < 0.24 || n.y < -0.55) continue;

      if (onHead) {
        // Leave the muzzle, eyes and ear tips clear even in a seated pose.
        if (root.y > headY + 0.055) continue;
        if (n.x > 0.22 && Math.abs(n.z) < 0.74 && root.y > headY - 0.14) continue;
        if (root.x > headX + 0.04 && root.y > headY - 0.12) continue;
      }
    }

    // Model-space spacing keeps dense meshes from growing disproportionately more fur.
    const step = onTail ? 0.028 : onHead ? 0.058 : 0.045;
    const key =
      Math.round(root.x / step) * 65536 +
      Math.round(root.y / step) * 256 +
      Math.round(root.z / step) +
      (onTail ? 1e7 : 0);
    if (occupied.has(key)) continue;
    occupied.add(key);

    const leg = onTail ? 0 : 1 - smooth(root.y, .24, .48);
    const ruff = onTail ? 0 : smooth(root.x - backX, .06, .30) * smooth(root.y, .3, .5);
    const gear = onTail || onHead ? 0 :
      smooth(root.y, backY - halfWidth, backY) * (1 - smooth(Math.abs(root.x - backX), .12, .23));

    // Carry the direction back into bind space so the skinning matrix bends
    // the tips with their roots. Account for quantization and breed scale.
    tangent.set(-1, -.22 - .6 * Math.abs(n.z), .17 * n.z);
    if (onTail) tangent.set(-1, .09, .08);
    else tangent.lerp(downward.set(-.21, -1, .19 * n.z), Math.max(leg, ruff));
    tangent.addScaledVector(n, -tangent.dot(n));
    if (tangent.lengthSq() < 1e-8) continue;
    tangent.transformDirection(mVertInv.copy(mVert).invert());
    // Milky's reference mesh decodes at .807 and has a local scale of 47.
    const scale = .807 * 47 / (options.localScale * Math.max(.001, mVert.getMaxScaleOnAxis()));
    const neck = onHead ? .35 : 1 - .42 * ruff * smooth(root.y, headY - .21, headY);
    flow.setXYZW(i, tangent.x, tangent.y, tangent.z, scale * neck);
    regions.setXYZW(i, ruff, leg, onTail ? 1 : 0, gear);
    roots.push(i);
  }
  return { roots, flow, regions };
}
