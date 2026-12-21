import * as THREE from 'three';
import { GameEngine } from '../engine';
import { SHADOW_CLONES } from '../skills';
import { PlayerState } from '../types';
import { PlushCat3D, SharedCatGeometries } from './cat3d';
import type { SceneState } from './prefs';
import { getArenaSurfaceY } from './sceneBase3d';

interface PoofVisual {
  group: THREE.Group;
  ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  puffs: {
    mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
    dirX: number;
    dirY: number;
    dirZ: number;
    baseScale: number;
    phase: number;
  }[];
}

/**
 * Renders Yolo's Shadow Clones (暗影分身):
 * - Pools real `PlushCat3D` instances for active decoys so clones are 100% visually identical
 *   to real Yolo (same `YoloGlbRig`, walk/gallop IK, claw swipes, hurt flash, team ring, buffs).
 * - Renders 3D dark obsidian-violet smoke + golden spark poofs when Yolo splits or a clone pops.
 */
export class ShadowClones3D {
  public readonly root = new THREE.Group();
  private readonly catSlots: (PlushCat3D | null)[] = Array.from({ length: 12 }, () => null);
  private readonly slotCloneId: (number | null)[] = Array.from({ length: 12 }, () => null);
  private readonly sitAmounts = new Map<number, number>();
  private readonly poofPool: PoofVisual[] = [];
  private readonly puffGeo: THREE.SphereGeometry;
  private readonly ringGeo: THREE.RingGeometry;
  private shells = 16;
  private useAlphaToCov = true;

  constructor(
    private readonly sharedCatGeo: SharedCatGeometries,
    private readonly furTex: THREE.DataTexture,
    private readonly shadowTex: THREE.CanvasTexture
  ) {
    this.root.name = 'shadow-clones-3d';
    this.puffGeo = new THREE.SphereGeometry(1, 10, 8);
    this.ringGeo = new THREE.RingGeometry(0.68, 1.0, 32);
    this.ringGeo.rotateX(-Math.PI / 2);
    // Pre-allocate 1 hidden poof so prewarmAllShaders() compiles its shaders before first cast.
    this.getOrCreatePoof(0);
  }

  /**
   * Pre-allocates and loads pooled Yolo clone rigs before match start whenever Yolo is on the
   * roster, so the first Shadow Clones cast never stalls mid-match building PlushCat3D rigs.
   */
  public prepareForEngine(engine: GameEngine): { state: SceneState; allocated: boolean } {
    const yolos = engine.players.filter((p) => p.breed === 'yolo');
    const needed = Math.min(this.catSlots.length, yolos.length * SHADOW_CLONES.cloneCount);
    let state: SceneState = 'ready';
    let allocated = false;
    for (let i = 0; i < needed; i++) {
      const owner = yolos[Math.floor(i / SHADOW_CLONES.cloneCount)];
      if (!this.catSlots[i]) {
        const cat = this.getOrCreateSlot(i, owner);
        cat.root.visible = false;
        allocated = true;
      }
      const st = this.catSlots[i]!.prepareBreed('yolo');
      if (st === 'failed') return { state: 'failed', allocated };
      if (st === 'loading') state = 'loading';
    }
    return { state, allocated };
  }

  public setShellCount(shells: number, useAlphaToCov: boolean): void {
    this.shells = shells;
    this.useAlphaToCov = useAlphaToCov;
    for (const cat of this.catSlots) {
      if (cat) cat.setShellCount(shells, useAlphaToCov);
    }
  }

  public clearTransient(): void {
    for (let i = 0; i < this.catSlots.length; i++) {
      const cat = this.catSlots[i];
      if (cat) {
        cat.resetTransient();
        cat.root.visible = false;
      }
      this.slotCloneId[i] = null;
    }
    for (const p of this.poofPool) {
      p.group.visible = false;
    }
    this.sitAmounts.clear();
  }

  public getSitAmounts(): ReadonlyMap<number, number> {
    return this.sitAmounts;
  }

  private getOrCreateSlot(index: number, initialState: PlayerState): PlushCat3D {
    let cat = this.catSlots[index];
    if (!cat) {
      cat = new PlushCat3D(
        this.sharedCatGeo,
        this.furTex,
        this.shadowTex,
        initialState
      );
      cat.setShellCount(this.shells, this.useAlphaToCov);
      this.catSlots[index] = cat;
      this.root.add(cat.root);
    }
    return cat;
  }

  private getOrCreatePoof(index: number): PoofVisual {
    while (this.poofPool.length <= index) {
      const group = new THREE.Group();
      group.visible = false;
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#facc15',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ring = new THREE.Mesh(this.ringGeo, ringMat);
      ring.renderOrder = 5;
      group.add(ring);

      const puffs: PoofVisual['puffs'] = [];
      const count = 9;
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + (i % 2) * 0.25;
        const elev = 0.25 + (i % 3) * 0.35;
        const col = i % 3 === 0 ? '#12101d' : i % 3 === 1 ? '#2e1b4d' : '#1b1829';
        const mat = new THREE.MeshBasicMaterial({
          color: col,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const mesh = new THREE.Mesh(this.puffGeo, mat);
        mesh.renderOrder = 6;
        group.add(mesh);
        puffs.push({
          mesh,
          dirX: Math.cos(ang),
          dirY: elev,
          dirZ: Math.sin(ang),
          baseScale: 10 + (i % 3) * 4.5,
          phase: i * 0.7,
        });
      }
      this.root.add(group);
      this.poofPool.push({ group, ring, puffs });
    }
    return this.poofPool[index];
  }

  public update(engine: GameEngine, simDt: number, dt: number, time: number): void {
    // 1. Match active clones to pooled PlushCat3D instances by stable clone.id
    const activeClones = engine.shadowClones.filter((c) => c.alive);
    const activeIds = new Set(activeClones.map((c) => c.id));
    for (let i = 0; i < this.slotCloneId.length; i++) {
      if (this.slotCloneId[i] !== null && !activeIds.has(this.slotCloneId[i]!)) {
        this.slotCloneId[i] = null;
        if (this.catSlots[i]) {
          this.catSlots[i]!.root.visible = false;
        }
      }
    }

    this.sitAmounts.clear();
    for (const clone of activeClones) {
      let slotIdx = this.slotCloneId.indexOf(clone.id);
      if (slotIdx === -1) {
        slotIdx = this.slotCloneId.indexOf(null);
        if (slotIdx === -1) continue;
        this.slotCloneId[slotIdx] = clone.id;
        const cat = this.getOrCreateSlot(slotIdx, clone.state);
        cat.resetTransient();
      }
      const cat = this.getOrCreateSlot(slotIdx, clone.state);
      cat.root.visible = true;
      cat.update(clone.state, engine, simDt, dt, time, clone.id);
      this.sitAmounts.set(clone.id, cat.getSitAmount());
    }

    // 3. Render 3D dark-smoke + golden-ring poofs on split & clone pop
    const poofs = engine.shadowPoofs;
    for (let i = 0; i < poofs.length; i++) {
      const ev = poofs[i];
      const vis = this.getOrCreatePoof(i);
      const u = Math.min(1, Math.max(0, ev.timer / Math.max(0.05, ev.duration)));
      const easeOut = 1 - (1 - u) * (1 - u);
      const floorY = Math.max(ev.z, getArenaSurfaceY(engine.arena, ev.pos.x, ev.pos.y));

      vis.group.visible = true;
      vis.group.position.set(ev.pos.x, floorY + 2, ev.pos.y);

      const isPop = ev.kind === 'pop';
      const ringRadius = (isPop ? 18 : 14) + easeOut * (isPop ? 46 : 36);
      vis.ring.scale.setScalar(ringRadius);
      vis.ring.material.color.set(isPop ? '#a855f7' : '#facc15');
      vis.ring.material.opacity = (1 - u) * (1 - u) * (isPop ? 0.85 : 0.72);

      for (const puff of vis.puffs) {
        const spread = (isPop ? 36 : 28) * easeOut;
        const rise = (isPop ? 34 : 26) * easeOut;
        puff.mesh.position.set(
          puff.dirX * spread,
          12 + puff.dirY * rise,
          puff.dirZ * spread
        );
        const s = puff.baseScale * (0.55 + 0.95 * easeOut) * (1 - u * 0.45);
        puff.mesh.scale.setScalar(Math.max(0.1, s));
        puff.mesh.material.opacity = Math.sin(Math.min(1, u * 1.15) * Math.PI * 0.5) * (1 - u) * 0.88;
      }
    }
    for (let i = poofs.length; i < this.poofPool.length; i++) {
      this.poofPool[i].group.visible = false;
    }
  }

  public dispose(): void {
    for (const cat of this.catSlots) {
      if (cat) cat.dispose();
    }
    this.puffGeo.dispose();
    this.ringGeo.dispose();
    for (const p of this.poofPool) {
      p.ring.material.dispose();
      for (const puff of p.puffs) {
        puff.mesh.material.dispose();
      }
    }
  }
}
