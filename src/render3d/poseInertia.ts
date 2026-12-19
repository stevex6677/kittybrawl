import * as THREE from 'three';

/**
 * Motion-preserving pose transitions ("inertialization").
 *
 * When the rig switches to another action, its target pose jumps. Instead of freezing the old pose
 * and fading it out (which stops the body dead and then rushes it into the new pose), the jump is
 * recorded as an offset per bone, together with how fast that bone was moving, and the offset decays
 * on a critically damped spring. The new motion plays from its first frame, and no bone ever jumps
 * or stops abruptly.
 */

/** Fastest carried-over bone spin (rad/s) and slide (local units/s, relative to the offset's decay). */
const MAX_CARRY_SPIN = 14;

const qScratch = new THREE.Quaternion();
const qInv = new THREE.Quaternion();

/** Rotation vector (axis * angle, shortest way round) taking `from` to `to`, in the parent's frame. */
function rotationBetween(from: THREE.Quaternion, to: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  qScratch.copy(to).multiply(qInv.copy(from).invert());
  if (qScratch.w < 0) qScratch.set(-qScratch.x, -qScratch.y, -qScratch.z, -qScratch.w);
  const s = Math.hypot(qScratch.x, qScratch.y, qScratch.z);
  if (s < 1e-7) return out.set(0, 0, 0);
  const k = (2 * Math.atan2(s, qScratch.w)) / s;
  return out.set(qScratch.x * k, qScratch.y * k, qScratch.z * k);
}

/** Apply rotation vector `r` on the parent's side of `q`. */
function rotateBy(q: THREE.Quaternion, r: THREE.Vector3): void {
  const a = r.length();
  if (a < 1e-7) return;
  const s = Math.sin(a / 2) / a;
  q.premultiply(qScratch.set(r.x * s, r.y * s, r.z * s, Math.cos(a / 2)));
}

/** One critically damped step of offset `x` with velocity `v` toward zero. */
function decay(x: THREE.Vector3, v: THREE.Vector3, y: number, dt: number, e: number): void {
  const jx = v.x + x.x * y;
  const jy = v.y + x.y * y;
  const jz = v.z + x.z * y;
  x.set((x.x + jx * dt) * e, (x.y + jy * dt) * e, (x.z + jz * dt) * e);
  v.set((v.x - jx * y * dt) * e, (v.y - jy * y * dt) * e, (v.z - jz * y * dt) * e);
}

interface BoneState {
  bone: THREE.Bone;
  outQ: THREE.Quaternion;
  outP: THREE.Vector3;
  targetQ: THREE.Quaternion;
  targetP: THREE.Vector3;
  /** Velocity of the shown pose (rotation vector / s, local units / s). */
  spin: THREE.Vector3;
  slide: THREE.Vector3;
  offR: THREE.Vector3;
  offP: THREE.Vector3;
  velR: THREE.Vector3;
  velP: THREE.Vector3;
}

export class PoseInertia {
  private readonly states: BoneState[];
  private primed = false;
  private active = false;
  /** The new motion's own speed is only known from its second frame on. */
  private needVelocity = false;
  private y = 1;
  private readonly tmp = new THREE.Vector3();

  constructor(bones: readonly THREE.Bone[]) {
    this.states = bones.map((bone) => ({
      bone,
      outQ: new THREE.Quaternion(),
      outP: new THREE.Vector3(),
      targetQ: new THREE.Quaternion(),
      targetP: new THREE.Vector3(),
      spin: new THREE.Vector3(),
      slide: new THREE.Vector3(),
      offR: new THREE.Vector3(),
      offP: new THREE.Vector3(),
      velR: new THREE.Vector3(),
      velP: new THREE.Vector3(),
    }));
  }

  /** Forget everything (respawn, new round): the next pose is shown as is. */
  reset(): void {
    this.primed = false;
    this.active = false;
  }

  /** Drop any running transition so the target pose shows exactly (KO impact frames). */
  snap(): void {
    this.active = false;
  }

  /**
   * Call once per frame after the bones hold the target pose. `startDur` > 0 starts a transition
   * that has 95% settled after that many seconds. Returns true if any bone was changed.
   */
  update(dt: number, startDur: number): boolean {
    const start = startDur > 0 && this.primed;
    if (start) {
      this.y = 4.74 / startDur;
      this.active = true;
      this.needVelocity = true;
    }
    const y = this.y;
    const e = Math.exp(-y * dt);
    const maxSpin = Math.min(MAX_CARRY_SPIN, y * 0.5);
    let biggest = 0;
    for (const s of this.states) {
      const { bone } = s;
      const tq = bone.quaternion;
      const tp = bone.position;
      if (start) {
        // Keep going from where the body is, at the speed it has
        const shownQ = s.outQ;
        rotateBy(shownQ, this.tmp.copy(s.spin).clampLength(0, maxSpin).multiplyScalar(dt));
        rotationBetween(tq, shownQ, s.offR);
        s.offP.copy(s.outP).sub(tp);
        s.velR.set(0, 0, 0);
        s.velP.set(0, 0, 0);
      } else if (this.active && dt > 0) {
        if (this.needVelocity) {
          rotationBetween(s.targetQ, tq, this.tmp).divideScalar(dt);
          s.velR.copy(s.spin).sub(this.tmp).clampLength(0, maxSpin);
          s.velP.copy(s.slide).sub(this.tmp.copy(tp).sub(s.targetP).divideScalar(dt));
          s.velP.clampLength(0, s.offP.length() * y);
        }
        decay(s.offR, s.velR, y, dt, e);
        decay(s.offP, s.velP, y, dt, e);
      }
      s.targetQ.copy(tq);
      s.targetP.copy(tp);
      if (this.active) {
        rotateBy(tq, s.offR);
        tp.add(s.offP);
        biggest = Math.max(biggest, s.offR.lengthSq() + s.velR.lengthSq() * 1e-4, s.offP.lengthSq());
      }
      if (dt > 0) {
        if (this.primed) {
          if (!start) rotationBetween(s.outQ, tq, s.spin).divideScalar(dt);
          if (!start) s.slide.copy(tp).sub(s.outP).divideScalar(dt);
        } else {
          s.spin.set(0, 0, 0);
          s.slide.set(0, 0, 0);
        }
      }
      s.outQ.copy(tq);
      s.outP.copy(tp);
    }
    const changed = this.active;
    if (!start && dt > 0) this.needVelocity = false;
    if (this.active && !start && biggest < 1e-6) this.active = false;
    this.primed = true;
    return changed;
  }
}

/**
 * Follow-through for a bone chain (the tail): small motions pass through untouched, while a large
 * jump of the target is swept through over a few frames, later toward the tip, like a real tail
 * trailing the body.
 */
export class ChainFollow {
  private readonly shown: THREE.Quaternion[];
  private primed = false;

  constructor(private readonly bones: readonly THREE.Bone[]) {
    this.shown = bones.map(() => new THREE.Quaternion());
  }

  reset(): void {
    this.primed = false;
  }

  update(dt: number): void {
    const n = this.bones.length;
    for (let i = 0; i < n; i++) {
      const q = this.bones[i].quaternion;
      const shown = this.shown[i];
      if (this.primed) {
        const angle = shown.angleTo(q);
        const u = THREE.MathUtils.smoothstep(angle, 0.1, 0.6);
        const slow = THREE.MathUtils.lerp(17, 11, n > 1 ? i / (n - 1) : 0);
        shown.slerp(q, 1 - Math.exp(-dt * THREE.MathUtils.lerp(70, slow, u)));
        q.copy(shown);
      } else {
        shown.copy(q);
      }
    }
    this.primed = true;
  }
}
