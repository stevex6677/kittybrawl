import * as THREE from 'three';

/**
 * Contact-aware licking of another cat.
 *
 * The licker never bows by a fixed angle: it looks up where the other cat's fur really is this
 * frame (whatever its breed, curled up asleep or sitting), and the rig then places its muzzle on
 * that spot from the outside. So the licking head always rests on top of the licked cat instead of
 * sinking into it, and the tongue always reaches the fur.
 */

/** Skin points tracked per cat: about one every 2-3 world units. */
const SURFACE_SAMPLES = 1300;

/** Live points on a posed cat's skin, in world space. */
export class SkinSurface {
  readonly count: number;
  /** xyz triples, world space (valid after `refresh`). */
  readonly points: Float32Array;
  private readonly bind: Float32Array;
  private readonly boneIdx: Uint16Array;
  private readonly weight: Float32Array;
  private readonly skeletons: THREE.Skeleton[] = [];
  private readonly skeletonOf: Uint8Array;

  /** `skipBones`: skin mostly driven by these bones is left out (the tail is never a lick target). */
  constructor(meshes: readonly THREE.Mesh[], skipBones: ReadonlySet<string>) {
    const skinned = meshes.filter((m): m is THREE.SkinnedMesh => m instanceof THREE.SkinnedMesh);
    let total = 0;
    for (const m of skinned) total += m.geometry.attributes.position.count;
    const stride = Math.max(1, Math.floor(total / SURFACE_SAMPLES));
    const bind: number[] = [];
    const boneIdx: number[] = [];
    const weight: number[] = [];
    const skeletonOf: number[] = [];
    const v = new THREE.Vector3();
    skinned.forEach((mesh, si) => {
      this.skeletons.push(mesh.skeleton);
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i += stride) {
        let skip = 0;
        let sum = 0;
        for (let k = 0; k < 4; k++) {
          const w = skinWeight.getComponent(i, k);
          sum += w;
          if (skipBones.has(mesh.skeleton.bones[skinIndex.getComponent(i, k)]?.name ?? '')) skip += w;
        }
        if (sum < 1e-4 || skip > sum * 0.4) continue;
        v.fromBufferAttribute(position as THREE.BufferAttribute, i).applyMatrix4(mesh.bindMatrix);
        bind.push(v.x, v.y, v.z);
        skeletonOf.push(si);
        for (let k = 0; k < 4; k++) {
          boneIdx.push(skinIndex.getComponent(i, k));
          weight.push(skinWeight.getComponent(i, k) / sum);
        }
      }
    });
    this.count = skeletonOf.length;
    this.bind = new Float32Array(bind);
    this.boneIdx = new Uint16Array(boneIdx);
    this.weight = new Float32Array(weight);
    this.skeletonOf = new Uint8Array(skeletonOf);
    this.points = new Float32Array(this.count * 3);
  }

  /** Re-skin the tracked points with the bone matrices of the last drawn frame. */
  refresh(): void {
    const { bind, boneIdx, weight, points } = this;
    for (let i = 0; i < this.count; i++) {
      const m = this.skeletons[this.skeletonOf[i]].boneMatrices;
      if (!m) continue;
      const x = bind[i * 3];
      const y = bind[i * 3 + 1];
      const z = bind[i * 3 + 2];
      let px = 0;
      let py = 0;
      let pz = 0;
      for (let k = 0; k < 4; k++) {
        const w = weight[i * 4 + k];
        if (w < 1e-4) continue;
        const o = boneIdx[i * 4 + k] * 16;
        px += w * (m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12]);
        py += w * (m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13]);
        pz += w * (m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14]);
      }
      points[i * 3] = px;
      points[i * 3 + 1] = py;
      points[i * 3 + 2] = pz;
    }
  }
}

export interface LickQuery {
  /** World -> licker model space (+X forward, +Y up, +Z right). */
  toModel: THREE.Matrix4;
  /** The licker's neck root, model space. */
  from: THREE.Vector3;
  /** Direction the muzzle comes in along (model space, unit length). */
  approach: THREE.Vector3;
  /** Half width of the strip of fur the muzzle has to stay clear of. */
  halfWidth: number;
  /** Only fur between these heights counts. */
  minY: number;
  maxY: number;
  /** Furthest fur that counts, from the neck root. */
  reach: number;
  /** Front of the licker's chest and planted paws (model X). */
  bodyFront: number;
  /** Result: highest fur within reach. */
  top: number;
  /** Result: room between `bodyFront` and the other cat's body (negative = overlapping). */
  room: number;
}

const scratchS: Float32Array = new Float32Array(4096);
const scratchP: Float32Array = new Float32Array(4096 * 3);

/**
 * First fur the muzzle touches when it comes in along `approach`: everything else inside the strip
 * lies behind the plane through `out`, so a muzzle kept in front of it can't clip into the cat.
 * Returns false if there is no fur in front of the licker.
 */
export function findLickContact(surface: SkinSurface, q: LickQuery, out: THREE.Vector3): boolean {
  const e = q.toModel.elements;
  const a = q.approach;
  const flat = Math.hypot(a.x, a.z) || 1;
  const gx = a.x / flat;
  const gz = a.z / flat;
  const pts = surface.points;
  let n = 0;
  let best = Infinity;
  let top = 0;
  let nearest = Infinity;
  for (let i = 0; i < surface.count && n < scratchS.length; i++) {
    const wx = pts[i * 3];
    const wy = pts[i * 3 + 1];
    const wz = pts[i * 3 + 2];
    const x = e[0] * wx + e[4] * wy + e[8] * wz + e[12];
    const y = e[1] * wx + e[5] * wy + e[9] * wz + e[13];
    const z = e[2] * wx + e[6] * wy + e[10] * wz + e[14];
    // Chest and front legs are narrower than the cheeks and end below the neck
    if (Math.abs(z) < 0.09 && y < q.from.y - 0.08 && x > 0 && x < nearest) nearest = x;
    if (y < q.minY || y > q.maxY) continue;
    const rx = x - q.from.x;
    const rz = z - q.from.z;
    const ahead = rx * gx + rz * gz;
    if (ahead < 0.02 || ahead > q.reach || Math.abs(rx * gz - rz * gx) > q.halfWidth) continue;
    if (y > top) top = y;
    const s = x * a.x + y * a.y + z * a.z;
    scratchS[n] = s;
    scratchP[n * 3] = x;
    scratchP[n * 3 + 1] = y;
    scratchP[n * 3 + 2] = z;
    if (s < best) best = s;
    n++;
  }
  q.top = top;
  q.room = nearest - q.bodyFront;
  if (n === 0) return false;
  // Average the frontmost fur (so the spot doesn't hop between samples), then put it back on the
  // touching plane
  let sum = 0;
  out.set(0, 0, 0);
  for (let i = 0; i < n; i++) {
    const w = Math.exp((best - scratchS[i]) / 0.012);
    if (w < 1e-3) continue;
    sum += w;
    out.x += scratchP[i * 3] * w;
    out.y += scratchP[i * 3 + 1] * w;
    out.z += scratchP[i * 3 + 2] * w;
  }
  out.divideScalar(sum);
  out.addScaledVector(a, best - out.dot(a));
  return true;
}

/** One lick: the tongue lands low, the whole head drags it up through the fur, then swings back. */
export interface LickBeat {
  /** -1 (start of the stroke) .. 1 (end): position along the fur. */
  stroke: number;
  /** 0..1 muzzle lifted off the fur while it swings back for the next lick. */
  lift: number;
  /** 0..1 tongue out. */
  tongue: number;
}

const ease = (u: number): number => {
  const t = u < 0 ? 0 : u > 1 ? 1 : u;
  return t * t * (3 - 2 * t);
};

export function lickBeat(phase: number, out: LickBeat): LickBeat {
  const u = ((phase % 1) + 1) % 1;
  out.stroke = u < 0.58 ? -1 + 2 * ease((u - 0.06) / 0.52) : 1 - 2 * ease((u - 0.58) / 0.42);
  out.lift = u < 0.58 ? 0 : Math.sin(Math.PI * ease((u - 0.58) / 0.42));
  out.tongue = u < 0.58 ? ease(u / 0.12) : 1 - ease((u - 0.58) / 0.2);
  return out;
}
