import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

type Part = 'Lodge' | 'Gallery' | 'Lookout' | 'Terrace' | 'Perch' | 'Launch'
  | 'Awning' | 'Fern' | 'Oak' | 'Stump' | 'Tread' | 'Saddle' | 'Cage' | 'Crown' | 'Distant' | 'Pine';

const textures = import.meta.env.BASE_URL + 'textures/treehouse/';

/** Own one copy of the Blender meshes, maps and environment per arena.
 * Instances and the occlusion passes borrow the same buffers and maps.
 */
export class TreehouseAssets {
  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  private disposed = false;
  private readonly pending: Promise<void>[] = [];
  private readonly loader = new THREE.ImageLoader().setPath(textures);
  private library?: THREE.Group;
  environment?: THREE.Texture;

  private texture(file: string) {
    const tex = new THREE.Texture();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    if (file.endsWith('-color')) tex.colorSpace = THREE.SRGBColorSpace;
    this.resources.add(tex);
    this.pending.push(this.loader.loadAsync(file + '.webp').then(image => {
      if (this.disposed) return;
      tex.image = image;
      tex.needsUpdate = true;
    }));
    return tex;
  }

  readonly cedar = {
    map: this.texture('cedar-color'), normalMap: this.texture('cedar-normal'),
    roughnessMap: this.texture('cedar-roughness'), normalScale: new THREE.Vector2(.7, .7),
  };
  readonly bark = {
    map: this.texture('bark-color'), normalMap: this.texture('bark-normal'),
    normalScale: new THREE.Vector2(.9, .9),
  };
  readonly grass = this.texture('grass-color');
  readonly grassNormal = this.texture('grass-normal');
  readonly dirt = this.texture('path-color');

  async load(rings: THREE.Texture) {
    const library = new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'models/treehouse/park.glb')
      .then(({ scene }) => {
        scene.traverse(node => {
          if (!(node instanceof THREE.Mesh)) return;
          const mat: THREE.MeshStandardMaterial = node.material;
          if (this.disposed) {
            node.geometry.dispose();
            mat.dispose();
            return;
          }
          this.resources.add(node.geometry);
          this.resources.add(mat);
          node.castShadow = node.receiveShadow = true;
          switch (mat.name) {
            case 'Cedar':
              Object.assign(mat, this.cedar);
              mat.color.setScalar(1.35);
              break;
            case 'Bark':
              Object.assign(mat, this.bark);
              break;
            case 'Heartwood':
              mat.map = rings;
              break;
            case 'Slate':
              mat.map = this.cedar.map;
              mat.normalMap = this.cedar.normalMap;
              mat.normalScale.set(.36, .36);
              mat.color.setScalar(2.15);
              break;
            case 'Glass':
              mat.emissive.set(0xffac50);
              mat.emissiveIntensity = .59;
              node.castShadow = false;
              break;
            case 'Botany':
              mat.side = THREE.DoubleSide;
              node.castShadow = false;
              break;
          }
        });
        if (!this.disposed) this.library = scene;
      });
    const light = new HDRLoader().loadAsync(textures + 'forest.hdr').then(tex => {
      if (this.disposed) return tex.dispose();
      tex.mapping = THREE.EquirectangularReflectionMapping;
      this.environment = tex;
      this.resources.add(tex);
    });
    await Promise.all([library, light, ...this.pending]);
  }

  part(name: Part) {
    const part = this.library?.getObjectByName(name);
    if (!part) throw new Error('Missing Blender park model ' + name);
    return part;
  }

  mesh(name: 'Crown' | 'Distant' | 'Tread'): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> {
    const mesh = this.part(name);
    if (!(mesh instanceof THREE.Mesh)) throw new Error('Expected a single mesh for ' + name);
    return mesh;
  }

  place(parent: THREE.Object3D, name: Part, x: number, y: number, z: number,
        sx = 1, sy = 1, sz = 1) {
    const obj = this.part(name).clone();
    obj.position.set(x, y, z);
    obj.scale.set(sx, sy, sz);
    parent.add(obj);
    return obj;
  }

  dispose() {
    this.disposed = true;
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
    this.library = undefined;
  }
}
