import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import { leafTexture } from './treehouseGrove';

export type BackyardPart =
  | 'YardTreeTrunk'
  | 'TreeCrown'
  | 'TreeStump'
  | 'GardenCabinet'
  | 'DeckBench'
  | 'PicnicTable'
  | 'GardenBed'
  | 'GardenTrellis'
  | 'TopiaryUrn'
  | 'Birdbath'
  | 'PatioDoor'
  | 'HouseWindow'
  | 'CoachLantern'
  | 'EdisonBulb'
  | 'RoofSection'
  | 'PorchGable'
  | 'FencePost'
  | 'FenceSection'
  | 'ExteriorPlanter'
  | 'ShrubBush'
  | 'FlagstoneA'
  | 'FlagstoneB'
  | 'FlagstoneC';

const base = import.meta.env.BASE_URL;

/**
 * Owns one shared copy of the Sunny Backyard Blender meshes, scanned PBR maps,
 * and outdoor HDRI environment per match. Cloned instances and occlusion passes
 * share the underlying geometries and textures cleanly.
 */
export class BackyardAssets {
  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  private readonly pending: Promise<void>[] = [];
  private readonly loader = new THREE.ImageLoader().setPath(base + 'textures/');
  private library?: THREE.Group;
  environment?: THREE.Texture;
  disposed = false;

  private texture(file: string, isColor = false): THREE.Texture {
    const tex = new THREE.Texture();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    this.resources.add(tex);
    this.pending.push(
      this.loader.loadAsync(file).then((image) => {
        if (this.disposed) return;
        tex.image = image;
        tex.needsUpdate = true;
      })
    );
    return tex;
  }

  readonly cedar = {
    map: this.texture('treehouse/cedar-color.webp', true),
    normalMap: this.texture('treehouse/cedar-normal.webp'),
    roughnessMap: this.texture('treehouse/cedar-roughness.webp'),
    normalScale: new THREE.Vector2(0.68, 0.68),
  };

  readonly bark = {
    map: this.texture('treehouse/bark-color.webp', true),
    normalMap: this.texture('treehouse/bark-normal.webp'),
    normalScale: new THREE.Vector2(0.88, 0.88),
  };

  readonly stone = {
    map: this.texture('waterpark/rock-color.webp', true),
    normalMap: this.texture('waterpark/rock-normal.webp'),
    roughnessMap: this.texture('waterpark/rock-roughness.webp'),
    normalScale: new THREE.Vector2(0.55, 0.55),
  };

  readonly linen = {
    map: this.texture('living-room/linen-color.webp', true),
    normalMap: this.texture('living-room/linen-normal.webp'),
    roughnessMap: this.texture('living-room/linen-roughness.webp'),
    normalScale: new THREE.Vector2(0.65, 0.65),
  };

  readonly plasterNormal = this.texture('living-room/plaster-normal.webp');
  readonly plasterRoughness = this.texture('living-room/plaster-roughness.webp');
  readonly grass = this.texture('treehouse/grass-color.webp', true);
  readonly grassNormal = this.texture('treehouse/grass-normal.webp');
  readonly dirt = this.texture('treehouse/path-color.webp', true);
  readonly leaf = leafTexture();

  /** Emissive bulb material shared by the porch string lights & coach lanterns. */
  glassGlowMat?: THREE.MeshStandardMaterial;

  constructor() {
    this.resources.add(this.leaf);
  }

  async load(extras: {
    heartwood: THREE.Texture;
    gingham: THREE.Texture;
    soil: THREE.Texture;
  }): Promise<void> {
    const glbTask = new GLTFLoader()
      .loadAsync(base + 'models/backyard/yard.glb')
      .then(({ scene }) => {
        scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          const mat = node.material as THREE.MeshStandardMaterial;
          if (this.disposed) {
            node.geometry.dispose();
            mat.dispose();
            return;
          }
          this.resources.add(node.geometry);
          this.resources.add(mat);
          node.castShadow = true;
          node.receiveShadow = true;
          mat.color.setHex(0xffffff);

          switch (mat.name) {
            case 'Cedar':
              Object.assign(mat, this.cedar);
              mat.color.setRGB(1.42, 1.24, 1.02);
              mat.roughness = 0.90;
              break;
            case 'Bark':
              Object.assign(mat, this.bark);
              mat.roughness = 0.95;
              break;
            case 'Heartwood':
              mat.map = extras.heartwood;
              mat.roughness = 0.78;
              break;
            case 'Stone':
              Object.assign(mat, this.stone);
              mat.color.setScalar(1.42);
              mat.roughness = 0.92;
              break;
            case 'PaintedWood':
              mat.normalMap = this.cedar.normalMap;
              mat.normalScale.set(0.24, 0.24);
              mat.roughnessMap = this.cedar.roughnessMap;
              mat.roughness = 0.72;
              break;
            case 'Linen':
              Object.assign(mat, this.linen);
              mat.color.setScalar(1.18);
              mat.roughness = 0.96;
              break;
            case 'Gingham':
              mat.map = extras.gingham;
              mat.normalMap = this.linen.normalMap;
              mat.normalScale.set(0.62, 0.62);
              mat.roughnessMap = this.linen.roughnessMap;
              mat.roughness = 0.94;
              mat.side = THREE.DoubleSide;
              break;
            case 'Terracotta':
              mat.normalMap = this.plasterNormal;
              mat.normalScale.set(0.45, 0.45);
              mat.roughnessMap = this.plasterRoughness;
              mat.roughness = 0.80;
              break;
            case 'Soil':
              mat.map = extras.soil;
              mat.normalMap = this.stone.normalMap;
              mat.normalScale.set(0.55, 0.55);
              mat.roughness = 0.96;
              break;
            case 'Iron':
              mat.metalness = 0.70;
              mat.roughness = 0.42;
              break;
            case 'Brass':
              mat.metalness = 0.84;
              mat.roughness = 0.26;
              break;
            case 'Enamel':
              mat.metalness = 0.36;
              mat.roughness = 0.24;
              break;
            case 'Hose':
              mat.metalness = 0.05;
              mat.roughness = 0.46;
              break;
            case 'Glass':
              mat.transparent = true;
              mat.opacity = 0.46;
              mat.roughness = 0.07;
              mat.metalness = 0.22;
              mat.envMapIntensity = 1.65;
              node.castShadow = false;
              node.receiveShadow = false;
              break;
            case 'GlassGlow':
              mat.emissive.set('#ffbc52');
              mat.emissiveIntensity = 1.65;
              mat.roughness = 0.16;
              node.castShadow = false;
              this.glassGlowMat = mat;
              break;
            case 'Leaf':
              mat.map = this.leaf;
              mat.alphaTest = 0.32;
              mat.side = THREE.DoubleSide;
              mat.roughness = 0.80;
              break;
            case 'Botany':
              mat.side = THREE.DoubleSide;
              mat.roughness = 0.74;
              break;
          }
        });
        if (!this.disposed) this.library = scene;
      });

    const hdrTask = new HDRLoader()
      .loadAsync(base + 'textures/treehouse/forest.hdr')
      .then((tex) => {
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.mapping = THREE.EquirectangularReflectionMapping;
        this.environment = tex;
        this.resources.add(tex);
      });

    await Promise.all([glbTask, hdrTask, ...this.pending]);
  }

  part(name: BackyardPart): THREE.Object3D {
    const found = this.library?.getObjectByName(name);
    if (!found) throw new Error('Missing Blender backyard model: ' + name);
    return found;
  }

  place(
    parent: THREE.Object3D,
    name: BackyardPart,
    x: number,
    y: number,
    z: number,
    sx = 1,
    sy = 1,
    sz = 1,
    rotY = 0
  ): THREE.Object3D {
    const obj = this.part(name).clone();
    obj.position.set(x, y, z);
    obj.scale.set(sx, sy, sz);
    obj.rotation.y = rotY;
    parent.add(obj);
    return obj;
  }

  dispose(): void {
    this.disposed = true;
    for (const r of this.resources) r.dispose();
    this.resources.clear();
    this.library = undefined;
  }
}
