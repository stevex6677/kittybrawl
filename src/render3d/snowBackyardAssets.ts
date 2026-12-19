import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export type SnowBackyardPart =
  | 'WinterPineTrunk'
  | 'WinterPineCrown'
  | 'WinterShed'
  | 'PorchBench'
  | 'SnowTrellis'
  | 'FrostLanternPillar'
  | 'SnowStump'
  | 'SnowPicnicTable'
  | 'SnowLogBench'
  | 'WinterPatioDoor'
  | 'WinterWindow'
  | 'WinterLantern'
  | 'EdisonBulb'
  | 'SnowRoofSection'
  | 'SnowPorchGable'
  | 'WinterFenceSection'
  | 'WinterFencePost'
  | 'WinterLanternPost'
  | 'FirewoodShelter'
  | 'Snowman'
  | 'FrostedBoulder'
  | 'WinterShrub'
  | 'SnowBerm'
  | 'SnowFlagstoneA'
  | 'SnowFlagstoneB';

const base = import.meta.env.BASE_URL;

/**
 * Owns one shared copy of the Snowy Backyard Blender meshes, scanned PBR maps,
 * and winter-sky HDRI environment per match.
 */
export class SnowBackyardAssets {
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
    normalScale: new THREE.Vector2(0.58, 0.58),
  };

  readonly linen = {
    map: this.texture('living-room/linen-color.webp', true),
    normalMap: this.texture('living-room/linen-normal.webp'),
    roughnessMap: this.texture('living-room/linen-roughness.webp'),
    normalScale: new THREE.Vector2(0.65, 0.65),
  };

  readonly plasterNormal = this.texture('living-room/plaster-normal.webp');
  readonly plasterRoughness = this.texture('living-room/plaster-roughness.webp');

  /** Shared glowing lantern/bulb material for gentle warm flicker. */
  lanternGlowMat?: THREE.MeshStandardMaterial;

  async load(extras: {
    heartwood: THREE.Texture;
    plaid: THREE.Texture;
    snowBump: THREE.Texture;
  }): Promise<void> {
    const glbTask = new GLTFLoader()
      .loadAsync(base + 'models/snow-backyard/winter_yard.glb')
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
              mat.color.setRGB(1.36, 1.18, 0.98);
              mat.roughness = 0.90;
              break;
            case 'Bark':
              Object.assign(mat, this.bark);
              mat.roughness = 0.95;
              break;
            case 'Birch':
              mat.normalMap = this.bark.normalMap;
              mat.normalScale.set(0.35, 0.35);
              mat.roughness = 0.84;
              break;
            case 'Heartwood':
              mat.map = extras.heartwood;
              mat.roughness = 0.78;
              break;
            case 'Stone':
              Object.assign(mat, this.stone);
              mat.color.setScalar(1.34);
              mat.roughness = 0.92;
              break;
            case 'PaintedWood':
              mat.normalMap = this.cedar.normalMap;
              mat.normalScale.set(0.22, 0.22);
              mat.roughnessMap = this.cedar.roughnessMap;
              mat.roughness = 0.70;
              break;
            case 'Snow':
              mat.normalMap = this.plasterNormal;
              mat.normalScale.set(0.32, 0.32);
              mat.bumpMap = extras.snowBump;
              mat.bumpScale = 1.2;
              mat.roughness = 0.76;
              mat.metalness = 0.02;
              break;
            case 'Ice':
              mat.transparent = true;
              mat.opacity = 0.78;
              mat.roughness = 0.06;
              mat.metalness = 0.12;
              mat.envMapIntensity = 1.85;
              node.castShadow = false;
              break;
            case 'Plaid':
              mat.map = extras.plaid;
              mat.normalMap = this.linen.normalMap;
              mat.normalScale.set(0.68, 0.68);
              mat.roughnessMap = this.linen.roughnessMap;
              mat.roughness = 0.94;
              mat.side = THREE.DoubleSide;
              break;
            case 'Fabric':
              Object.assign(mat, this.linen);
              mat.color.setScalar(1.15);
              mat.roughness = 0.94;
              mat.side = THREE.DoubleSide;
              break;
            case 'Iron':
              mat.metalness = 0.72;
              mat.roughness = 0.40;
              break;
            case 'Brass':
              mat.metalness = 0.84;
              mat.roughness = 0.26;
              break;
            case 'PaintMetal':
              mat.metalness = 0.24;
              mat.roughness = 0.34;
              break;
            case 'Glass':
              mat.transparent = true;
              mat.opacity = 0.20;
              mat.roughness = 0.08;
              mat.metalness = 0.16;
              mat.envMapIntensity = 0.85;
              node.castShadow = false;
              node.receiveShadow = false;
              break;
            case 'GlassWarm':
              mat.color.set('#ffc570');
              mat.emissive.set('#ff922b');
              mat.emissiveIntensity = 1.45;
              mat.roughness = 0.50;
              node.castShadow = false;
              break;
            case 'LanternGlow':
              mat.emissive.set('#ffa834');
              mat.emissiveIntensity = 1.75;
              mat.roughness = 0.16;
              node.castShadow = false;
              this.lanternGlowMat = mat;
              break;
            case 'Pine':
              mat.side = THREE.DoubleSide;
              mat.roughness = 0.82;
              break;
            case 'Berry':
              mat.roughness = 0.32;
              break;
          }
        });
        if (!this.disposed) this.library = scene;
      });

    // Crisp sunny blue-sky HDRI gives natural winter sky reflections on snow, ice, and glass
    const hdrTask = new HDRLoader()
      .loadAsync(base + 'textures/waterpark/beach.hdr')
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

  part(name: SnowBackyardPart): THREE.Object3D {
    const found = this.library?.getObjectByName(name);
    if (!found) throw new Error('Missing Blender snow backyard model: ' + name);
    return found;
  }

  place(
    parent: THREE.Object3D,
    name: SnowBackyardPart,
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
