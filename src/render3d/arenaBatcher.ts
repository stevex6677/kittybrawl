import * as THREE from 'three';

/** Sharing one draw between fewer meshes than this is not worth a batch. */
const MIN_MESHES = 3;

interface Source {
  mesh: THREE.Mesh;
  material: THREE.Material;
  geometry: THREE.BufferGeometry;
  positionVersion: number;
  batch: THREE.BatchedMesh;
  slot: number;
  /** Place in `nodes`. */
  node: number;
  shown: boolean;
  /** It changed in a way a batch can't follow, so it is drawn by itself again. */
  ejected: boolean;
}

/** three.js skips anything without this flag, but still visits its children and keeps its position current. */
const setDrawn = (mesh: THREE.Mesh, drawn: boolean): void => {
  (mesh as { isMesh: boolean }).isMesh = drawn;
};

const isCustomShader = (material: THREE.Material): boolean =>
  // The occlusion fader's own shader knows about batches; whatever it was put on top of may not
  (material.userData.customShader as boolean | undefined) ??
  material.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;

function canBatch(mesh: THREE.Mesh): boolean {
  const { material, geometry } = mesh;
  if (Array.isArray(material) || mesh instanceof THREE.InstancedMesh || mesh instanceof THREE.SkinnedMesh) return false;
  // Blending depends on the order things are drawn in. The fader's overlays are the exception: they look the same in any.
  if (material.transparent && !mesh.userData.__occOverlay) return false;
  if (material instanceof THREE.ShaderMaterial || isCustomShader(material)) return false;
  if (mesh.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return false;
  if (Object.keys(geometry.morphAttributes).length > 0 || geometry.drawRange.count !== Infinity) return false;
  return geometry.attributes.position !== undefined && mesh.matrixWorld.determinant() > 0;
}

/** Only geometry with the same layout fits in one buffer. */
function layoutOf(geometry: THREE.BufferGeometry): string {
  const parts = Object.entries(geometry.attributes).map(
    ([name, a]) => `${name}${a.itemSize}${a.normalized}${a.array.constructor.name}`
  );
  return parts.sort().join() + (geometry.index ? 'i' : '');
}

/**
 * Draws a room's many small props (planks, rails, cushions) in one go per material. A room is 500-1800
 * separate meshes, and asking the graphics driver for each of them is most of a frame's work on a phone.
 * The room's code doesn't need to know: props it moves, hides or repaints are followed every frame.
 */
export class ArenaBatcher {
  public readonly root = new THREE.Group();
  /** The room's objects, parents before children. */
  private readonly nodes: THREE.Object3D[] = [];
  private readonly parents: number[] = [];
  private readonly visible: Uint8Array;
  private readonly sources: Source[] = [];
  private readonly matrices: Float64Array;

  constructor(arena: THREE.Object3D, cullOffscreen: boolean) {
    arena.updateWorldMatrix(true, true);
    const byMaterial = new Map<THREE.Material, { mesh: THREE.Mesh; node: number }[]>();
    const unfit = new Set<THREE.Material>();
    const walk = (object: THREE.Object3D, parent: number): void => {
      const node = this.nodes.push(object) - 1;
      this.parents.push(parent);
      if (object instanceof THREE.Mesh) {
        if (canBatch(object)) {
          const meshes = byMaterial.get(object.material as THREE.Material) ?? [];
          meshes.push({ mesh: object, node });
          byMaterial.set(object.material as THREE.Material, meshes);
        } else {
          // Drawn both ways, a material would switch shaders twice per frame
          for (const material of [object.material].flat()) unfit.add(material);
        }
      }
      for (const child of object.children) walk(child, node);
    };
    walk(arena, -1);

    for (const [material, meshes] of byMaterial) {
      if (unfit.has(material) || meshes.length < MIN_MESHES) continue;
      const groups = new Map<string, typeof meshes>();
      for (const entry of meshes) {
        const key = `${entry.mesh.renderOrder}|${layoutOf(entry.mesh.geometry)}`;
        groups.set(key, [...(groups.get(key) ?? []), entry]);
      }
      for (const group of groups.values()) this.addBatch(material, group, cullOffscreen);
    }
    this.visible = new Uint8Array(this.nodes.length);
    this.matrices = new Float64Array(this.sources.length * 16);
    this.root.matrixAutoUpdate = false;
    this.sync();
  }

  private addBatch(material: THREE.Material, group: { mesh: THREE.Mesh; node: number }[], cullOffscreen: boolean): void {
    const geometries = new Set(group.map(({ mesh }) => mesh.geometry));
    let vertices = 0;
    let indices = 0;
    for (const geometry of geometries) {
      vertices += geometry.attributes.position.count;
      indices += geometry.index?.count ?? 0;
    }
    const batch = new THREE.BatchedMesh(group.length, vertices, indices, material);
    batch.renderOrder = group[0].mesh.renderOrder;
    batch.perObjectFrustumCulled = cullOffscreen;
    batch.frustumCulled = false;
    batch.sortObjects = false;
    batch.matrixAutoUpdate = false;
    const ids = new Map([...geometries].map((geometry) => [geometry, batch.addGeometry(geometry)]));
    for (const { mesh, node } of group) {
      const slot = batch.addInstance(ids.get(mesh.geometry)!);
      batch.setVisibleAt(slot, false);
      setDrawn(mesh, false);
      this.sources.push({
        mesh, material, node, batch, slot,
        geometry: mesh.geometry,
        positionVersion: this.positionVersion(mesh.geometry),
        shown: false,
        ejected: false,
      });
    }
    this.root.add(batch);
  }

  private positionVersion({ attributes: { position } }: THREE.BufferGeometry): number {
    return position instanceof THREE.InterleavedBufferAttribute ? position.data.version : position.version;
  }

  /** Copies what the room changed since the last frame. World matrices must be up to date. */
  public sync(): void {
    const { nodes, parents, visible, matrices } = this;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      const parent = parents[i];
      visible[i] = node.visible && (parent < 0 || (visible[parent] === 1 && node.parent === nodes[parent])) ? 1 : 0;
    }
    for (const { batch } of this.sources) batch.visible = false;
    this.sources.forEach((s, i) => {
      const { mesh } = s;
      const ejected =
        mesh.material !== s.material ||
        mesh.geometry !== s.geometry ||
        this.positionVersion(s.geometry) !== s.positionVersion;
      if (ejected !== s.ejected) {
        s.ejected = ejected;
        setDrawn(mesh, ejected);
      }
      const shown = visible[s.node] === 1 && !ejected;
      if (shown !== s.shown) {
        s.shown = shown;
        s.batch.setVisibleAt(s.slot, shown);
      }
      if (!shown) return;
      s.batch.visible = true;
      const { elements } = mesh.matrixWorld;
      const at = i * 16;
      for (let k = 0; k < 16; k++) {
        if (matrices[at + k] === elements[k]) continue;
        matrices.set(elements, at);
        s.batch.setMatrixAt(s.slot, mesh.matrixWorld);
        break;
      }
    });
  }

  /** Gives every mesh back to the room. Materials belong to the room and stay. */
  public dispose(): void {
    for (const { mesh } of this.sources) setDrawn(mesh, true);
    for (const batch of this.root.children) (batch as THREE.BatchedMesh).dispose();
    this.root.removeFromParent();
  }
}
