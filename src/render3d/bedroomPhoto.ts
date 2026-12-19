import type { SceneState } from './prefs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export type BedroomFurnishing =
  | 'BedSmall'
  | 'BedLarge'
  | 'Nightstand'
  | 'LampSage'
  | 'LampRose'
  | 'BedsideLeft'
  | 'BedsideRight'
  | 'Wardrobe'
  | 'Vanity'
  | 'VanityStool'
  | 'Dresser'
  | 'FloorPlantLamp'
  | 'Screen'
  | 'BedBench'
  | 'BlanketTrunk'
  | 'CatLounger'
  | 'Ottoman'
  | 'WindowSeat'
  | 'Pouf'
  | 'SideBench'
  | 'TeaTable'
  | 'FloorCushionSage'
  | 'FloorCushionRose'
  | 'BedroomTower'
  | 'Bookcase'
  | 'Curtains'
  | 'Sash'
  | 'Door'
  | 'Palm'
  | 'Pothos';

const sharedTexPath = import.meta.env.BASE_URL + 'textures/living-room/';
const bedroomTexPath = import.meta.env.BASE_URL + 'textures/bedroom/';
type Surface = 'oak' | 'plaster' | 'linen' | 'walnut';

/** Async PBR texture, HDRI environment & Blender GLB furniture manager for the bedroom arena. */
export class BedroomPhoto {
  private readonly textures: THREE.Texture[] = [];
  private readonly sharedLoader = new THREE.ImageLoader().setPath(sharedTexPath);
  private readonly bedroomLoader = new THREE.ImageLoader().setPath(bedroomTexPath);
  private disposed = false;
  private pending = 0;
  private failed = false;

  get loadState(): SceneState {
    return this.failed ? 'failed' : this.pending ? 'loading' : 'ready';
  }

  private track(task: Promise<void>) {
    this.pending++;
    task
      .catch((error) => {
        if (this.disposed) return;
        this.failed = true;
        console.error('Could not prepare the bedroom scene', error);
      })
      .finally(() => this.pending--);
  }

  readonly linen = this.surface('linen', 4, 3, 0.72);
  readonly pile = this.surface('linen', 6.5, 5, 0.96);
  readonly weave = this.surface('linen', 9, 7, 0.85);
  readonly walnut = this.surface('walnut', 1, 1, 0.42);
  environment?: THREE.Texture;
  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material>();
  private readonly interior: Promise<THREE.Group | null>;

  constructor() {
    this.interior = new GLTFLoader()
      .loadAsync(import.meta.env.BASE_URL + 'models/bedroom/interior.glb')
      .then(({ scene }) => {
        scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          this.resources.add(node.geometry);
          const material: THREE.MeshStandardMaterial = node.material;
          this.resources.add(material);
          material.color.set(0xffffff); // Vertex dyes + baked crevice AO live in COLOR_0
          switch (material.name) {
            case 'Voile':
              Object.assign(material, this.linen);
              material.transparent = true;
              material.depthWrite = false;
              material.opacity = 0.29;
              material.side = THREE.DoubleSide;
              material.forceSinglePass = true;
              node.receiveShadow = true;
              node.castShadow = false;
              return;
            case 'Linen':
              Object.assign(material, this.linen);
              material.roughness = 0.98;
              break;
            case 'Pile':
              Object.assign(material, this.pile);
              material.roughness = 1.0;
              break;
            case 'Walnut':
              Object.assign(material, this.walnut);
              material.color.setScalar(1.48);
              material.roughness = 0.8;
              break;
            case 'Oak':
              Object.assign(material, this.walnut);
              material.color.setRGB(1.62, 1.54, 1.42);
              material.roughness = 0.76;
              break;
            case 'Weave':
              material.normalMap = this.weave.normalMap;
              material.normalScale = this.weave.normalScale;
              material.roughnessMap = this.weave.roughnessMap;
              material.roughness = 0.86;
              break;
            case 'Glaze':
              material.roughness = 0.22;
              material.metalness = 0.03;
              material.envMapIntensity = 1.15;
              break;
            case 'Foliage':
              material.roughness = 0.56;
              material.side = THREE.DoubleSide;
              break;
            case 'Brass':
              material.metalness = 0.8;
              material.roughness = 0.3;
              material.envMapIntensity = 1.15;
              break;
            case 'Shade':
              material.emissive.set('#ffb866');
              material.emissiveIntensity = 0.65;
              material.roughness = 0.85;
              break;
            case 'Enamel':
              material.roughness = 0.4;
              material.envMapIntensity = 0.65;
              break;
            case 'Mirror': {
              const refl = this.makeMirrorTexture();
              material.map = refl;
              material.emissiveMap = refl;
              material.emissive.set('#fff6ea');
              material.emissiveIntensity = 0.36;
              material.metalness = 0.52;
              material.roughness = 0.06;
              material.envMapIntensity = 2.6;
              break;
            }
            default:
              material.roughness = 0.6;
          }
          node.castShadow = node.receiveShadow = true;
        });
        if (!this.disposed) return scene;
        this.disposeInterior();
        return null;
      })
      .catch((err) => {
        if (!this.disposed) {
          this.failed = true;
          console.error('Could not load the bedroom furniture GLB', err);
        }
        return null;
      });

    this.track(
      new HDRLoader().loadAsync(sharedTexPath + 'reading_room_1k.hdr').then((texture) => {
        if (this.disposed) return texture.dispose();
        texture.mapping = THREE.EquirectangularReflectionMapping;
        this.environment = texture;
        this.textures.push(texture);
      })
    );
  }

  /** Swap fallback procedural meshes starting at `start` with the sculpted Blender GLB node. */
  replace(
    name: BedroomFurnishing,
    parent: THREE.Group,
    start: number,
    prepare?: (model: THREE.Object3D) => void
  ) {
    const fallback = parent.children.slice(start);
    this.track(
      this.interior.then((scene) => {
        if (!scene || this.disposed) return;
        const model = scene.getObjectByName(name)?.clone();
        if (!model) throw new Error('Missing bedroom furniture model: ' + name);
        prepare?.(model);
        if (fallback.length) parent.remove(...fallback);
        parent.add(model);
        model.updateMatrixWorld(true);
      })
    );
  }

  private makeMirrorTexture(): THREE.CanvasTexture {
    const W = 256;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;

    // Soft out-of-focus sunlit bedroom plaster, window sky & warm oak reflection
    const bg = g.createLinearGradient(0, 0, W * 0.4, H);
    bg.addColorStop(0, '#e3eef7');
    bg.addColorStop(0.45, '#f6efe4');
    bg.addColorStop(0.78, '#e6d3bc');
    bg.addColorStop(1, '#c9a684');
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);

    // Subtle soft-focus blush drape & warm lamp glow bokeh in the reflection
    const lampBokeh = g.createRadialGradient(74, 152, 4, 74, 152, 68);
    lampBokeh.addColorStop(0, 'rgba(255, 232, 184, 0.72)');
    lampBokeh.addColorStop(1, 'rgba(255, 224, 170, 0)');
    g.fillStyle = lampBokeh;
    g.fillRect(0, 0, W, H);

    // Crisp diagonal silvered-glass specular sheen streaks
    g.save();
    g.translate(W * 0.5, H * 0.5);
    g.rotate(-0.58);
    g.fillStyle = 'rgba(255, 255, 255, 0.34)';
    g.fillRect(-180, -26, 360, 22);
    g.fillStyle = 'rgba(255, 255, 255, 0.18)';
    g.fillRect(-180, 8, 360, 9);
    g.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  private disposeInterior() {
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
  }

  private loadTex(loader: THREE.ImageLoader, file: string, x: number, y: number) {
    const tex = new THREE.Texture();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(x, y);
    tex.anisotropy = 4;
    this.textures.push(tex);
    this.track(
      loader.loadAsync(file).then((image) => {
        if (this.disposed) return;
        tex.image = image;
        tex.needsUpdate = true;
      })
    );
    return tex;
  }

  picture(name: 'garden-west' | 'garden-east') {
    const map = this.loadTex(this.sharedLoader, name + '.webp', 1, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  surface(name: Surface, x: number, y: number, strength: number) {
    const map = this.loadTex(this.sharedLoader, name + '-color.webp', x, y);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      normalMap: this.loadTex(this.sharedLoader, name + '-normal.webp', x, y),
      normalScale: new THREE.Vector2(strength, strength),
      roughnessMap: this.loadTex(this.sharedLoader, name + '-roughness.webp', x, y),
    };
  }

  rug(x: number, y: number, strength: number) {
    const map = this.loadTex(this.bedroomLoader, 'rug-color.webp', 1, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      normalMap: this.loadTex(this.sharedLoader, 'wool-normal.webp', x, y),
      normalScale: new THREE.Vector2(strength, strength),
      roughnessMap: this.loadTex(this.sharedLoader, 'wool-roughness.webp', x, y),
    };
  }

  dispose() {
    this.disposed = true;
    this.disposeInterior();
    for (const texture of this.textures) texture.dispose();
  }
}
