import * as THREE from 'three';
import type { GameEngine } from '../engine';
import type { RectObstacle, Vec2 } from '../types';

// Matches the 46.5° oblique camera pitch in `camera.ts` (`cot(46.5°) ≈ 0.94896`).
const COT_PITCH = 1 / Math.tan(THREE.MathUtils.degToRad(46.5));

interface FadeMaterialEntry {
  mat: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
  owned: boolean;
}

interface BoxZone {
  kind: 'box';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  padX: number;
}

export interface CurveSlice {
  x: number;
  y: number;
  z: number;
  r: number;
}

interface CurveZone {
  kind: 'curve';
  slices: CurveSlice[];
  ignoreTunnelId?: string;
}

interface OccluderEntry {
  zone: BoxZone | CurveZone;
  mats: FadeMaterialEntry[];
  alpha: number;
  minAlpha: number;
}

/**
 * Shared 46.5° camera-occlusion auto-fader for 3D arena props & structures.
 * Whenever any alive cat is visually hidden behind or underneath a registered
 * structure (such as Playground's rising cat tunnels, tall castles, room dividers,
 * sofa backrests, privacy screens, trellises, or elevated treehouse platforms),
 * ONLY that structure smoothly eases translucent so the cat remains clearly visible.
 */
export class OcclusionFader {
  private readonly entries: OccluderEntry[] = [];

  /**
   * Registers an obstacle/structure whose bounding volume covers `[obs.x..obs.x+obs.w]`,
   * `[minY..maxY]` (vertical height), and `[obs.y..obs.y+obs.h]` (floor Z).
   */
  public addBox(
    objects: THREE.Object3D | THREE.Object3D[],
    obs: Pick<RectObstacle, 'x' | 'y' | 'w' | 'h'>,
    maxY: number,
    options?: {
      minY?: number;
      minAlpha?: number;
      padX?: number;
    }
  ): void {
    const mats = this.collectMaterials(Array.isArray(objects) ? objects : [objects]);
    if (mats.length === 0) return;
    this.entries.push({
      zone: {
        kind: 'box',
        minX: obs.x,
        maxX: obs.x + obs.w,
        minY: options?.minY ?? 0,
        maxY,
        minZ: obs.y,
        maxZ: obs.y + obs.h,
        padX: options?.padX ?? 18,
      },
      mats,
      alpha: 1,
      minAlpha: options?.minAlpha ?? 0.3,
    });
  }

  /**
   * Registers a curved 3D tube/tunnel sampled along its centerline so any cat
   * occluded behind or under any segment smoothly fades the tunnel.
   */
  public addCurve(
    objects: THREE.Object3D | THREE.Object3D[],
    slices: CurveSlice[],
    options?: {
      minAlpha?: number;
      ignoreTunnelId?: string;
    }
  ): void {
    const mats = this.collectMaterials(Array.isArray(objects) ? objects : [objects]);
    if (mats.length === 0 || slices.length === 0) return;
    this.entries.push({
      zone: {
        kind: 'curve',
        slices,
        ignoreTunnelId: options?.ignoreTunnelId,
      },
      mats,
      alpha: 1,
      minAlpha: options?.minAlpha ?? 0.28,
    });
  }

  private collectMaterials(roots: THREE.Object3D[]): FadeMaterialEntry[] {
    const clonedByOrig = new Map<THREE.Material, THREE.Material>();
    const entries: FadeMaterialEntry[] = [];
    const seen = new Set<THREE.Material>();

    const wrapMaterial = (orig: THREE.Material): THREE.Material => {
      // Skip purely additive glow halos so they keep their subtle blend state intact
      if (orig.blending === THREE.AdditiveBlending) return orig;

      // Materials explicitly marked `fadeOwned` are already unique to this structure
      // (e.g. animated lantern/beacon materials) and can be modulated in place.
      if (orig.userData?.fadeOwned) {
        if (!seen.has(orig)) {
          seen.add(orig);
          entries.push({
            mat: orig,
            baseOpacity: orig.opacity,
            baseTransparent: orig.transparent,
            baseDepthWrite: orig.depthWrite,
            owned: false,
          });
        }
        return orig;
      }

      let cloned = clonedByOrig.get(orig);
      if (!cloned) {
        cloned = orig.clone();
        clonedByOrig.set(orig, cloned);
        entries.push({
          mat: cloned,
          baseOpacity: cloned.opacity,
          baseTransparent: cloned.transparent,
          baseDepthWrite: cloned.depthWrite,
          owned: true,
        });
      }
      return cloned;
    };

    for (const root of roots) {
      root.traverse((node) => {
        if (!(node instanceof THREE.Mesh)) return;
        if (Array.isArray(node.material)) {
          node.material = node.material.map(wrapMaterial);
        } else if (node.material) {
          node.material = wrapMaterial(node.material);
        }
      });
    }

    return entries;
  }

  private isCatOccludedByBox(pos: Vec2, z: number, box: BoxZone): boolean {
    // Cats standing on top of or above the structure are never hidden by it
    if (box.maxY <= z + 24) return false;
    if (pos.x < box.minX - box.padX || pos.x > box.maxX + box.padX) return false;

    const yRef = z + 20;
    const yLow = Math.max(box.minY, yRef);
    const zMin = box.minZ - (box.maxY - yRef) * COT_PITCH - 14;
    const zMax = box.maxZ - (yLow - yRef) * COT_PITCH - 6;
    return pos.y >= zMin && pos.y <= zMax;
  }

  private isCatOccludedByCurve(pos: Vec2, z: number, curve: CurveZone): boolean {
    const yRef = z + 20;
    for (const s of curve.slices) {
      const topY = s.y + s.r;
      if (topY <= z + 14) continue;
      if (Math.abs(pos.x - s.x) > s.r + 22) continue;
      const botY = Math.max(0, s.y - s.r);
      const yLow = Math.max(botY, yRef);
      const zMin = s.z - s.r - (topY - yRef) * COT_PITCH - 14;
      const zMax = s.z + s.r - (yLow - yRef) * COT_PITCH - 8;
      if (pos.y >= zMin && pos.y <= zMax) return true;
    }
    return false;
  }

  public update(engine?: GameEngine): void {
    if (!engine || this.entries.length === 0) return;

    for (const entry of this.entries) {
      let occluded = false;
      for (const p of engine.players) {
        if (p.hp <= 0) continue;
        if (entry.zone.kind === 'curve') {
          if (p.tunnelState && p.tunnelState.tunnelId === entry.zone.ignoreTunnelId) continue;
          if (this.isCatOccludedByCurve(p.pos, p.z, entry.zone)) {
            occluded = true;
            break;
          }
        } else {
          if (p.tunnelState) continue;
          if (this.isCatOccludedByBox(p.pos, p.z, entry.zone)) {
            occluded = true;
            break;
          }
        }
      }

      const target = occluded ? entry.minAlpha : 1.0;
      const prev = entry.alpha;
      if (Math.abs(target - prev) < 0.004) {
        entry.alpha = target;
      } else {
        entry.alpha = prev + (target - prev) * 0.18;
      }

      if (entry.alpha === prev) continue;

      const faded = entry.alpha < 0.995;
      for (const rec of entry.mats) {
        const m = rec.mat;
        const nextTransparent = faded || rec.baseTransparent;
        if (m.transparent !== nextTransparent) {
          m.transparent = nextTransparent;
          m.needsUpdate = true;
        }
        m.opacity = rec.baseOpacity * entry.alpha;
        m.depthWrite = faded ? entry.alpha > 0.82 && rec.baseDepthWrite : rec.baseDepthWrite;
      }
    }
  }

  public dispose(): void {
    for (const entry of this.entries) {
      for (const rec of entry.mats) {
        if (rec.owned) rec.mat.dispose();
      }
    }
    this.entries.length = 0;
  }
}
