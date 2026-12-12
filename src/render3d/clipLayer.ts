import * as THREE from 'three';

/**
 * Keyframed-clip pose layer for a GLB rig whose procedural pose is computed first.
 *
 * Clips are sampled directly with their track interpolants (no AnimationMixer, so nothing writes to the
 * bones behind the procedural rig's back) and blended onto the current bone pose by weight, optionally
 * through a per-bone mask. Bones are matched by name; tracks for unknown bones are ignored.
 */

interface BoneTracks {
  bone: THREE.Bone;
  quat: THREE.Interpolant | null;
  pos: THREE.Interpolant | null;
}

interface SampledClip {
  duration: number;
  tracks: BoneTracks[];
}

/** One pose slot per bone (quaternion + position). */
export class BonePose {
  readonly q: THREE.Quaternion[];
  readonly p: THREE.Vector3[];
  /** Whether this slot holds a position (bones without position tracks keep their own). */
  readonly hasP: boolean[];
  constructor(n: number) {
    this.q = Array.from({ length: n }, () => new THREE.Quaternion());
    this.p = Array.from({ length: n }, () => new THREE.Vector3());
    this.hasP = new Array<boolean>(n).fill(false);
  }
}

export type BoneMask = (boneName: string) => number;

export class BoneClipLayer {
  private readonly clips = new Map<string, SampledClip>();
  /** Every bone any clip touches, in a fixed order (pose slot index). */
  private readonly bones: THREE.Bone[] = [];
  private readonly slot = new Map<THREE.Bone, number>();
  private readonly restPos: THREE.Vector3[] = [];
  private readonly mix: BonePose;
  private readonly tmp: BonePose;
  private readonly qTmp = new THREE.Quaternion();

  constructor(bonesByName: Map<string, THREE.Bone>, animations: readonly THREE.AnimationClip[]) {
    for (const clip of animations) {
      const perBone = new Map<THREE.Bone, BoneTracks>();
      for (const track of clip.tracks) {
        const dot = track.name.lastIndexOf('.');
        const node = track.name.slice(0, dot);
        const prop = track.name.slice(dot + 1);
        const bone = bonesByName.get(node);
        if (!bone || (prop !== 'quaternion' && prop !== 'position')) continue;
        let bt = perBone.get(bone);
        if (!bt) {
          bt = { bone, quat: null, pos: null };
          perBone.set(bone, bt);
        }
        // `createInterpolant` is assigned at runtime by `setInterpolation` (missing from the typings)
        const interp = (track as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant();
        if (prop === 'quaternion') bt.quat = interp;
        else bt.pos = interp;
        if (!this.slot.has(bone)) {
          this.slot.set(bone, this.bones.length);
          this.bones.push(bone);
          this.restPos.push(bone.position.clone());
        }
      }
      this.clips.set(clip.name, { duration: clip.duration, tracks: [...perBone.values()] });
    }
    this.mix = new BonePose(this.bones.length);
    this.tmp = new BonePose(this.bones.length);
  }

  has(name: string): boolean {
    return this.clips.has(name);
  }

  duration(name: string): number {
    return this.clips.get(name)?.duration ?? 0;
  }

  /** Restore every clip-driven bone's rest position (the procedural rig only resets rotations). */
  resetPositions(): void {
    for (let i = 0; i < this.bones.length; i++) this.bones[i].position.copy(this.restPos[i]);
  }

  /** Sample `name` at time `t` (seconds; wrapped for loops, clamped otherwise) into `out`. */
  private sample(name: string, t: number, loop: boolean, out: BonePose): boolean {
    const clip = this.clips.get(name);
    if (!clip) return false;
    const d = clip.duration;
    const tt = d <= 0 ? 0 : loop ? ((t % d) + d) % d : THREE.MathUtils.clamp(t, 0, d);
    // Bones without tracks in this clip keep their current pose
    for (let i = 0; i < this.bones.length; i++) {
      out.q[i].copy(this.bones[i].quaternion);
      out.p[i].copy(this.bones[i].position);
      out.hasP[i] = false;
    }
    for (const bt of clip.tracks) {
      const i = this.slot.get(bt.bone)!;
      if (bt.quat) {
        const r = bt.quat.evaluate(tt);
        out.q[i].set(r[0], r[1], r[2], r[3]).normalize();
      }
      if (bt.pos) {
        const r = bt.pos.evaluate(tt);
        out.p[i].set(r[0], r[1], r[2]);
        out.hasP[i] = true;
      }
    }
    return true;
  }

  /**
   * Blend several clips (each sampled at its own time) into one pose by relative weight, then blend that
   * pose onto the bones by `weight` (x the optional per-bone `mask`).
   */
  apply(
    entries: readonly { name: string; t: number; w: number; loop: boolean }[],
    weight: number,
    mask?: BoneMask
  ): void {
    if (weight <= 1e-4) return;
    let acc = 0;
    for (const e of entries) {
      if (e.w <= 1e-4) continue;
      if (acc === 0) {
        if (!this.sample(e.name, e.t, e.loop, this.mix)) continue;
        acc = e.w;
        continue;
      }
      if (!this.sample(e.name, e.t, e.loop, this.tmp)) continue;
      const k = e.w / (acc + e.w);
      for (let i = 0; i < this.bones.length; i++) {
        this.mix.q[i].slerp(this.tmp.q[i], k);
        this.mix.p[i].lerp(this.tmp.p[i], k);
        this.mix.hasP[i] = this.mix.hasP[i] || this.tmp.hasP[i];
      }
      acc += e.w;
    }
    if (acc === 0) return;
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      const w = weight * (mask ? mask(bone.name) : 1);
      if (w <= 1e-4) continue;
      if (w >= 0.9999) {
        bone.quaternion.copy(this.mix.q[i]);
        if (this.mix.hasP[i]) bone.position.copy(this.mix.p[i]);
      } else {
        this.qTmp.copy(this.mix.q[i]);
        bone.quaternion.slerp(this.qTmp, w);
        if (this.mix.hasP[i]) bone.position.lerp(this.mix.p[i], w);
      }
    }
  }
}
