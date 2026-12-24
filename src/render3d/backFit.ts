import * as THREE from 'three';

/**
 * Fits the Healing Pack to a breed's real body: how the back falls away under the bag, and the path
 * of the two straps that go all the way around the torso.
 *
 * Everything is measured once on the rest pose, in "accessory space": the frame of the rig's back
 * anchor (origin on top of the back, +X toward the head, +Y up out of the fur, +Z the cat's right),
 * in poseRoot-local units. The strap path is then rebuilt every frame: rings around the torso move
 * with the bones of the fur they lie on, the straps are read off those rings right under the bag, and
 * wherever the posed body bulges past them (a sitting cat's thighs) they are pushed out to lie on top.
 */

/** Where the front and rear strap cross the spine by default, along +X from the middle of the bag. */
export const STRAP_X: readonly [number, number] = [3.4, -3.2];
export const STRAP_HALF_WIDTH = 0.95;
/** Points around the body per strap line, starting on the spine and going down the cat's right. */
export const STRAP_POINTS = 48;
/** Lines per strap: rear edge, middle, front edge. */
export const STRAP_LINES = 3;
/** Floats in a strap path: 2 straps x 3 lines x points x xyz. */
export const STRAP_PATH_SIZE = STRAP_X.length * STRAP_LINES * STRAP_POINTS * 3;

/** Back height grid: -8..8 in both directions. */
const GRID_HALF = 8;
const GRID_STEP = 2;
const GRID_N = (GRID_HALF * 2) / GRID_STEP + 1;
/** Rings measured around the rest-pose torso, along +X; the straps are interpolated between them. */
const RING_X = [-4.6, -2.8, -1, 0.8, 2.6, 4.4, 6.2];
/** Bones blended per ring point. */
const BLEND = 4;
/** How far a strap may lean along the body on its way around. */
const STRAP_LEAN = 2.6;
/** Skin points watched for bulging past the straps. */
const SKIN_SAMPLES = 1000;
/** Hind legs only push a strap out on the flanks (radians from the spine), not from under the belly. */
const LEG_PUSH_ANGLE = 2.05;
/** Farthest a bulge can push a strap out. */
const PUSH_MAX = 5;
/** Height one strap line may drop to the next: webbing stays flat across its width. */
const STRAP_TILT = 0.45;
/** Seconds for a strap to settle on a bulge. */
const PUSH_TIME = 0.09;

/** Rest-pose skin of one mesh, in the rig's model space. */
export interface RestSkin {
  mesh: THREE.Mesh;
  /** xyz triples, one per vertex. */
  pos: Float32Array;
}

/**
 * Rest-pose vertex positions. Goes through the bones, because compressed models store normalized
 * positions and keep their real size in the bind matrices.
 */
export function restSkin(meshes: readonly THREE.Mesh[]): RestSkin[] {
  const v = new THREE.Vector3();
  return meshes.map((mesh) => {
    const count = mesh.geometry.attributes.position?.count ?? 0;
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).toArray(pos, i * 3);
    }
    return { mesh, pos };
  });
}

/** Strap path around a plain round body (the fallback plush cat has no skin to measure). */
export function roundStrapPath(halfWidth: number): Float32Array {
  const path = new Float32Array(STRAP_PATH_SIZE);
  let n = 0;
  for (const strapX of STRAP_X) {
    for (let line = 0; line < STRAP_LINES; line++) {
      for (let k = 0; k < STRAP_POINTS; k++, n += 3) {
        const a = (k / STRAP_POINTS) * Math.PI * 2;
        path[n] = strapX + (line - 1) * STRAP_HALF_WIDTH;
        path[n + 1] = halfWidth * (Math.cos(a) - 1);
        path[n + 2] = halfWidth * Math.sin(a);
      }
    }
  }
  return path;
}

/** Counter-clockwise convex hull of (y, z) pairs. */
function convexHull(points: [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const q of list) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half(p.reverse())];
}

/**
 * Samples the convex hull of `points` at even angles around (cy, cz): a strap pulled tight bridges
 * hollows. Writes the radius per angle.
 */
function tautRadii(points: [number, number][], cy: number, cz: number, out: Float32Array): void {
  const hull = convexHull(points);
  for (let k = 0; k < STRAP_POINTS; k++) {
    const a = (k / STRAP_POINTS) * Math.PI * 2;
    const dy = Math.cos(a);
    const dz = Math.sin(a);
    let r = 0;
    for (let i = 0; i < hull.length; i++) {
      const [y0, z0] = hull[i];
      const [y1, z1] = hull[(i + 1) % hull.length];
      const ey = y1 - y0;
      const ez = z1 - z0;
      const den = dy * ez - dz * ey;
      if (Math.abs(den) < 1e-9) continue;
      const s = ((y0 - cy) * ez - (z0 - cz) * ey) / den;
      const u = ((y0 - cy) * dz - (z0 - cz) * dy) / den;
      if (s > r && u >= -1e-6 && u <= 1 + 1e-6) r = s;
    }
    out[k] = r;
  }
}

/** Model-space points that move with the skeleton (and with body morphs, if the model has any). */
class SkinnedPoints {
  public readonly now: Float32Array;
  private readonly rest: number[] = [];
  private readonly slots: number[] = [];
  private readonly weights: number[] = [];
  private readonly morphs: { mesh: THREE.Mesh; target: number; at: number; delta: THREE.Vector3 }[] = [];

  constructor(private readonly rig: BoneTable, build: (add: SkinnedPoints['add']) => void) {
    build((...args) => this.add(...args));
    this.now = new Float32Array(this.rest.length);
  }

  public get count(): number {
    return this.now.length / 3;
  }

  private add(x: number, y: number, z: number, bones: Map<THREE.Bone, number>, morph?: { mesh: THREE.Mesh; vertex: number }): void {
    const best = [...bones].sort((a, b) => b[1] - a[1]).slice(0, BLEND);
    const total = best.reduce((s, [, w]) => s + w, 0) || 1;
    for (let k = 0; k < BLEND; k++) {
      this.slots.push(best[k] ? this.rig.slot(best[k][0]) : 0);
      this.weights.push(best[k] ? best[k][1] / total : 0);
    }
    morph?.mesh.geometry.morphAttributes.position?.forEach((attr, target) => {
      // Morph deltas live in the mesh's own (possibly compressed) space: measure them through the rig
      const { mesh, vertex } = morph;
      const influences = mesh.morphTargetInfluences;
      if (!influences || (!attr.getX(vertex) && !attr.getY(vertex) && !attr.getZ(vertex))) return;
      const was = influences[target];
      influences[target] = 1;
      const on = mesh.getVertexPosition(vertex, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
      influences[target] = 0;
      const off = mesh.getVertexPosition(vertex, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
      influences[target] = was;
      const delta = on.sub(off);
      if (delta.lengthSq() > 1e-8) this.morphs.push({ mesh, target, at: this.rest.length, delta });
    });
    this.rest.push(x, y, z);
  }

  /** Re-poses the points with the bone matrices of `rig.refresh()`. */
  public pose(): void {
    const { rest, slots, weights, now } = this;
    const mats = this.rig.now;
    now.set(rest);
    for (const { mesh, target, at, delta } of this.morphs) {
      const w = mesh.morphTargetInfluences![target];
      if (w === 0) continue;
      now[at] += delta.x * w;
      now[at + 1] += delta.y * w;
      now[at + 2] += delta.z * w;
    }
    for (let n = 0; n < now.length / 3; n++) {
      const x = now[n * 3];
      const y = now[n * 3 + 1];
      const z = now[n * 3 + 2];
      let px = 0;
      let py = 0;
      let pz = 0;
      for (let k = 0; k < BLEND; k++) {
        const w = weights[n * BLEND + k];
        if (w === 0) continue;
        const e = mats[slots[n * BLEND + k]].elements;
        px += w * (e[0] * x + e[4] * y + e[8] * z + e[12]);
        py += w * (e[1] * x + e[5] * y + e[9] * z + e[13]);
        pz += w * (e[2] * x + e[6] * y + e[10] * z + e[14]);
      }
      now[n * 3] = px;
      now[n * 3 + 1] = py;
      now[n * 3 + 2] = pz;
    }
  }
}

/** Softens a closed ring of values in place. */
function smoothRing(ring: Float32Array, passes: number): void {
  const n = ring.length;
  for (let pass = 0; pass < passes; pass++) {
    const first = ring[0];
    let before = ring[n - 1];
    for (let k = 0; k < n; k++) {
      const own = ring[k];
      ring[k] = (before + 2 * own + (k + 1 < n ? ring[k + 1] : first)) / 4;
      before = own;
    }
  }
}

/** The bones the fit depends on, with their motion since the rest pose. */
class BoneTable {
  public readonly now: THREE.Matrix4[] = [];
  private readonly bones: THREE.Bone[] = [];
  private readonly restInverse: THREE.Matrix4[] = [];

  public slot(bone: THREE.Bone): number {
    const known = this.bones.indexOf(bone);
    if (known >= 0) return known;
    this.restInverse.push(bone.matrixWorld.clone().invert());
    this.now.push(new THREE.Matrix4());
    return this.bones.push(bone) - 1;
  }

  public refresh(toAccessory: THREE.Matrix4): void {
    this.bones.forEach((bone, i) => {
      this.now[i].multiplyMatrices(toAccessory, bone.matrixWorld).multiply(this.restInverse[i]);
    });
  }
}

export interface FitBones {
  /** Tail: never under the pack. */
  tail: ReadonlySet<string>;
  /** Whole front legs: they swing past the straps. */
  frontLegs: ReadonlySet<string>;
  hindLegs: ReadonlySet<string>;
  /** Legs below the first joint: not part of the girth. */
  lowerLegs: ReadonlySet<string>;
}

export class BackFit {
  private readonly heights = new Float32Array(GRID_N * GRID_N).fill(NaN);
  private readonly table = new BoneTable();
  private readonly rings: SkinnedPoints;
  private readonly skin: SkinnedPoints;
  private readonly skinIsLeg: boolean[] = [];
  private readonly path = new Float32Array(STRAP_PATH_SIZE);
  /** Smoothed outward push per strap point. */
  private readonly push = new Float32Array(STRAP_PATH_SIZE / 3);
  /** Scratch, per point around the body. */
  private readonly lean = new Float32Array(STRAP_POINTS);
  private readonly need = new Float32Array(STRAP_POINTS);
  private readonly reach = new Float32Array(STRAP_LINES * STRAP_POINTS);
  private fresh = true;

  /**
   * @param anchor top of the back in model space (the rig is in its rest pose, at the origin)
   */
  constructor(
    skins: readonly RestSkin[],
    anchor: THREE.Vector3,
    scale: number,
    part: FitBones,
    private readonly strapX: readonly [number, number] = STRAP_X
  ) {
    const nearX = (GRID_HALF + 4) / scale;
    // Torso triangles near the pack, in accessory space, and the vertices they are made of
    const tris: number[] = [];
    const near: { x: number; y: number; z: number; mesh: THREE.SkinnedMesh; i: number; torso: boolean; watch: boolean; leg: boolean }[] = [];
    for (const { mesh, pos } of skins) {
      if (!(mesh instanceof THREE.SkinnedMesh)) continue;
      const { skinIndex, skinWeight } = mesh.geometry.attributes;
      const bones = mesh.skeleton.bones;
      const count = pos.length / 3;
      const torso = new Uint8Array(count);
      const at = (i: number, axis: number) => (pos[i * 3 + axis] - anchor.getComponent(axis)) * scale;
      const share = (i: number, names: ReadonlySet<string>) => {
        let w = 0;
        for (let k = 0; k < 4; k++) {
          if (names.has(bones[skinIndex.getComponent(i, k)]?.name ?? '')) w += skinWeight.getComponent(i, k);
        }
        return w;
      };
      for (let i = 0; i < count; i++) {
        if (Math.abs(pos[i * 3] - anchor.x) > nearX || share(i, part.tail) > 0.5) continue;
        torso[i] = share(i, part.lowerLegs) > 0.5 ? 0 : 1;
        near.push({
          x: at(i, 0), y: at(i, 1), z: at(i, 2), mesh, i,
          torso: torso[i] === 1,
          watch: share(i, part.frontLegs) < 0.3,
          leg: share(i, part.hindLegs) > 0.3,
        });
      }
      const index = mesh.geometry.index;
      const corners = index ? index.count : count;
      for (let c = 0; c + 2 < corners; c += 3) {
        const tri = [c, c + 1, c + 2].map((n) => (index ? index.getX(n) : n));
        if (tri.every((i) => torso[i])) for (const i of tri) tris.push(at(i, 0), at(i, 1), at(i, 2));
      }
    }
    this.measureBack(tris);

    const bonesAt = (p: (typeof near)[number], into: Map<THREE.Bone, number>, gain: number, skip?: ReadonlySet<string>) => {
      const { skinIndex, skinWeight } = p.mesh.geometry.attributes;
      for (let k = 0; k < 4; k++) {
        const bone = p.mesh.skeleton.bones[skinIndex.getComponent(p.i, k)];
        const w = skinWeight.getComponent(p.i, k) * gain;
        if (bone && w > 0 && !skip?.has(bone.name)) into.set(bone, (into.get(bone) ?? 0) + w);
      }
      return into;
    };
    const model = (x: number, y: number, z: number) =>
      [anchor.x + x / scale, anchor.y + y / scale, anchor.z + z / scale] as const;

    this.rings = new SkinnedPoints(this.table, (add) => {
      for (const x of RING_X) {
        const band = near.filter((p) => p.torso && Math.abs(p.x - x) < 2);
        for (const [y, z] of this.girth(tris, x)) {
          // Follow the same bones as the fur around this point
          const bones = new Map<THREE.Bone, number>();
          for (const p of band) {
            const d2 = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
            bonesAt(p, bones, 1 / (d2 + 0.8) ** 2, part.lowerLegs);
          }
          add(...model(x, y, z), bones);
        }
      }
    });
    const watched = near.filter((p) => p.watch);
    const stride = Math.max(1, Math.floor(watched.length / SKIN_SAMPLES));
    this.skin = new SkinnedPoints(this.table, (add) => {
      for (let n = 0; n < watched.length; n += stride) {
        const p = watched[n];
        add(...model(p.x, p.y, p.z), bonesAt(p, new Map(), 1), { mesh: p.mesh, vertex: p.i });
        this.skinIsLeg.push(p.leg);
      }
    });
  }

  /** Height of the bare back at (x, z), relative to the anchor; negative down the flanks. */
  public backHeight(x: number, z: number): number {
    const gx = THREE.MathUtils.clamp((x + GRID_HALF) / GRID_STEP, 0, GRID_N - 1.001);
    const gz = THREE.MathUtils.clamp((z + GRID_HALF) / GRID_STEP, 0, GRID_N - 1.001);
    const ix = Math.floor(gx);
    const iz = Math.floor(gz);
    const h = this.heights;
    const row = (i: number) => THREE.MathUtils.lerp(h[i * GRID_N + iz], h[i * GRID_N + iz + 1], gz - iz);
    return THREE.MathUtils.lerp(row(ix), row(ix + 1), gx - ix);
  }

  /** Start the straps settled on the current pose (the pack was just put on). */
  public resetStraps(): void {
    this.fresh = true;
  }

  public get strapsSettled(): boolean {
    return !this.fresh;
  }

  /** Strap path for the current pose, in accessory space (see STRAP_PATH_SIZE for the layout). */
  public strapPath(toAccessory: THREE.Matrix4, dt: number): Float32Array {
    this.table.refresh(toAccessory);
    this.rings.pose();
    this.skin.pose();
    const ease = this.fresh ? 1 : 1 - Math.exp(-dt / PUSH_TIME);
    this.fresh = false;
    for (let strap = 0; strap < this.strapX.length; strap++) {
      this.readStrap(strap);
      this.pushOut(strap, ease);
    }
    return this.path;
  }

  /**
   * Reads one strap off the measured rings, crossing the spine at its fixed place under the bag. The
   * spine stretches while a cat runs and curls when it sits, so the rings drift along the bag; a
   * strap follows them down the flanks only as far as webbing would give.
   */
  private readStrap(strap: number): void {
    const ring = this.rings.now;
    const { lean } = this;
    const last = RING_X.length - 1;
    const at = (i: number, k: number) => (i * STRAP_POINTS + k) * 3;
    const read = (f: number, k: number, axis: number) => {
      const n = THREE.MathUtils.clamp(Math.floor(f), 0, last - 1);
      const a = ring[at(n, k) + axis];
      return a + (ring[at(n + 1, k) + axis] - a) * (f - n);
    };
    const x = this.strapX[strap];
    // Ring index (fractional, may run past the ends) that crosses the spine at `x`
    let i = 0;
    while (i < last - 1 && ring[at(i + 1, 0)] < x) i++;
    const span = ring[at(i + 1, 0)] - ring[at(i, 0)];
    const top = i + (span > 0.05 ? THREE.MathUtils.clamp((x - ring[at(i, 0)]) / span, -1, 2) : 0.5);
    for (let k = 0; k < STRAP_POINTS; k++) lean[k] = STRAP_LEAN * Math.tanh((read(top, k, 0) - x) / STRAP_LEAN);
    smoothRing(lean, 3);
    for (let k = 0; k < STRAP_POINTS; k++) {
      // Skin bunches up on the belly of a sitting cat: go by the average ring spacing there
      const spacing = Math.max(0.7, (ring[at(last, k)] - ring[at(0, k)]) / last);
      const natural = read(top, k, 0);
      for (let line = 0; line < STRAP_LINES; line++) {
        const px = x + lean[k] + (line - 1) * STRAP_HALF_WIDTH;
        const f = THREE.MathUtils.clamp(top + (px - natural) / spacing, -1, last + 1);
        const out = ((strap * STRAP_LINES + line) * STRAP_POINTS + k) * 3;
        this.path[out] = px;
        this.path[out + 1] = read(f, k, 1);
        this.path[out + 2] = read(f, k, 2);
      }
    }
  }

  /** Lifts one strap over any skin that bulges past it. */
  private pushOut(strap: number, ease: number): void {
    const { path, push, reach } = this;
    const base = strap * STRAP_LINES * STRAP_POINTS;
    const count = STRAP_LINES * STRAP_POINTS;
    let cy = 0;
    let cz = 0;
    for (let n = base; n < base + count; n++) {
      cy += path[n * 3 + 1] / count;
      cz += path[n * 3 + 2] / count;
    }
    for (let line = 0; line < STRAP_LINES; line++) this.measureReach(base + line * STRAP_POINTS, line, cy, cz);
    for (let line = 0; line < STRAP_LINES; line++) {
      for (let k = 0; k < STRAP_POINTS; k++) {
        let r = 0;
        for (let l = 0; l < STRAP_LINES; l++) {
          r = Math.max(r, reach[l * STRAP_POINTS + k] - Math.abs(l - line) * STRAP_TILT);
        }
        this.need[k] = r;
      }
      smoothRing(this.need, 2);
      for (let k = 0; k < STRAP_POINTS; k++) {
        const r = this.need[k];
        const n = base + line * STRAP_POINTS + k;
        const y = path[n * 3 + 1] - cy;
        const z = path[n * 3 + 2] - cz;
        const own = Math.hypot(y, z) || 1;
        push[n] += (Math.max(0, r - own) - push[n]) * ease;
        path[n * 3 + 1] = cy + y * (1 + push[n] / own);
        path[n * 3 + 2] = cz + z * (1 + push[n] / own);
      }
    }
  }

  /** How far from (cy, cz) each point of one strap line has to be to lie on top of the skin. */
  private measureReach(base: number, line: number, cy: number, cz: number): void {
    const { path, need, reach } = this;
    need.fill(0);
    const pts = this.skin.now;
    for (let n = 0; n < pts.length; n += 3) {
      const y = pts[n + 1] - cy;
      const z = pts[n + 2] - cz;
      const angle = Math.atan2(z, y);
      if (Math.abs(angle) > LEG_PUSH_ANGLE && this.skinIsLeg[n / 3]) continue;
      const slot = (angle / (Math.PI * 2)) * STRAP_POINTS;
      const r = Math.hypot(y, z);
      for (const k0 of [Math.floor(slot), Math.ceil(slot)]) {
        const k = (k0 + STRAP_POINTS) % STRAP_POINTS;
        if (Math.abs(pts[n] - path[(base + k) * 3]) < 1.5 && r > need[k]) need[k] = r;
      }
    }
    const points: [number, number][] = [];
    for (let k = 0; k < STRAP_POINTS; k++) {
      const y = path[(base + k) * 3 + 1] - cy;
      const z = path[(base + k) * 3 + 2] - cz;
      const r = Math.hypot(y, z) || 1;
      const grow = 1 + THREE.MathUtils.clamp(need[k] - r, 0, PUSH_MAX) / r;
      points.push([cy + y * grow, cz + z * grow]);
    }
    tautRadii(points, cy, cz, need);
    for (let k = 0; k < STRAP_POINTS; k++) {
      // `need` is sampled at even angles; the strap's own points sit at slightly uneven ones
      const angle = Math.atan2(path[(base + k) * 3 + 2] - cz, path[(base + k) * 3 + 1] - cy);
      const slot = ((angle / (Math.PI * 2)) * STRAP_POINTS + STRAP_POINTS) % STRAP_POINTS;
      const k0 = Math.floor(slot) % STRAP_POINTS;
      reach[line * STRAP_POINTS + k] =
        need[k0] + (need[(k0 + 1) % STRAP_POINTS] - need[k0]) * (slot - Math.floor(slot));
    }
  }

  /** Drops every triangle onto the height grid and keeps the topmost hit per node. */
  private measureBack(tris: readonly number[]): void {
    const h = this.heights;
    for (let t = 0; t < tris.length; t += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = tris.slice(t, t + 9);
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-9) continue;
      const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) + GRID_HALF) / GRID_STEP));
      const i1 = Math.min(GRID_N - 1, Math.floor((Math.max(ax, bx, cx) + GRID_HALF) / GRID_STEP));
      const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) + GRID_HALF) / GRID_STEP));
      const j1 = Math.min(GRID_N - 1, Math.floor((Math.max(az, bz, cz) + GRID_HALF) / GRID_STEP));
      for (let i = i0; i <= i1; i++) {
        for (let j = j0; j <= j1; j++) {
          const x = i * GRID_STEP - GRID_HALF;
          const z = j * GRID_STEP - GRID_HALF;
          const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
          const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
          if (u < 0 || v < 0 || u + v > 1) continue;
          const y = ay + u * (by - ay) + v * (cy - ay);
          const at = i * GRID_N + j;
          if (!(h[at] >= y)) h[at] = y;
        }
      }
    }
    // Past the flank of a slim cat there is nothing below: keep falling away from the spine
    const mid = (GRID_N - 1) / 2;
    for (let i = 0; i < GRID_N; i++) {
      if (Number.isNaN(h[i * GRID_N + mid])) h[i * GRID_N + mid] = 0;
      for (const dir of [-1, 1]) {
        for (let j = mid + dir; j >= 0 && j < GRID_N; j += dir) {
          const inner = h[i * GRID_N + j - dir];
          if (!(h[i * GRID_N + j] > inner - 6)) h[i * GRID_N + j] = inner - 4;
        }
      }
    }
  }

  /**
   * Outline of the torso cut at `x` as a tight strap sees it: (y, z) points at even angles around the
   * middle of the body, starting on the spine.
   */
  private girth(tris: readonly number[], x: number): [number, number][] {
    const cut: [number, number][] = [];
    for (let t = 0; t < tris.length; t += 9) {
      for (let e = 0; e < 3; e++) {
        const a = t + e * 3;
        const b = t + ((e + 1) % 3) * 3;
        if (tris[a] > x === tris[b] > x) continue;
        const u = (x - tris[a]) / (tris[b] - tris[a]);
        cut.push([
          tris[a + 1] + u * (tris[b + 1] - tris[a + 1]),
          tris[a + 2] + u * (tris[b + 2] - tris[a + 2]),
        ]);
      }
    }
    // The belly line: inner legs reaching lower than the belly are not part of the girth
    let belly = Infinity;
    let top = -Infinity;
    for (const [y, z] of cut) {
      if (Math.abs(z) > 1.6) continue;
      belly = Math.min(belly, y);
      top = Math.max(top, y);
    }
    const out: [number, number][] = [];
    if (cut.length < 8 || top - belly < 4) {
      for (let k = 0; k < STRAP_POINTS; k++) {
        const a = (k / STRAP_POINTS) * Math.PI * 2;
        out.push([-9 + 9 * Math.cos(a), 9 * Math.sin(a)]);
      }
      return out;
    }
    const cy = (top + belly) / 2;
    const radii = new Float32Array(STRAP_POINTS);
    tautRadii(cut.filter(([y]) => y >= belly), cy, 0, radii);
    for (let k = 0; k < STRAP_POINTS; k++) {
      const a = (k / STRAP_POINTS) * Math.PI * 2;
      out.push([cy + radii[k] * Math.cos(a), radii[k] * Math.sin(a)]);
    }
    return out;
  }
}
