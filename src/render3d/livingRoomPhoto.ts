import type { SceneState } from './prefs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

type Furnishing = 'Sofa' | 'Chair' | 'Curtains' | 'Vase' | 'Palm' | 'Pothos' | 'Shelf'
  | 'Lamp' | 'Tower' | 'Console' | 'Rails' | 'Post' | 'Planter' | 'Tonearm' | 'Sash' | 'Door';

const path = import.meta.env.BASE_URL + 'textures/living-room/';
type Surface = 'oak' | 'plaster' | 'linen' | 'wool' | 'walnut';

/** One set per room, including materials cloned by the occlusion fader. */
export class LivingRoomPhoto {
  private readonly textures: THREE.Texture[] = [];
  private readonly loader = new THREE.ImageLoader().setPath(path);
  private disposed = false;
  private pending = 0;
  private failed = false;

  get loadState(): SceneState {
    return this.failed ? 'failed' : this.pending ? 'loading' : 'ready';
  }

  // Track the actual install work, not just the network requests. The counter
  // belongs to this room so a late response cannot unlock a different map.
  private track(task: Promise<void>) {
    this.pending++;
    task.catch(error => {
      if (this.disposed) return;
      this.failed = true;
      console.error('Could not prepare the living room', error);
    }).finally(() => this.pending--);
  }

  readonly linen = this.surface('linen', 4, 3, 0.7);
  readonly walnut = this.surface('walnut', 1, 1, 0.38);
  environment?: THREE.Texture;
  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material>();
  private readonly interior: Promise<THREE.Group | null>;

  constructor() {
    this.interior = new GLTFLoader()
      .loadAsync(import.meta.env.BASE_URL + 'models/living-room/interior.glb')
      .then(({ scene }) => {
        scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          this.resources.add(node.geometry);
          const material: THREE.MeshStandardMaterial = node.material;
          this.resources.add(material);
          material.color.set(0xffffff); // The Blender mesh carries the dyes in COLOR_0.
          switch (material.name) {
            case 'Voile':
              Object.assign(material, this.linen);
              material.transparent = true;
              material.depthWrite = false;
              material.opacity = .28;
              material.side = THREE.DoubleSide;
              material.forceSinglePass = true;
              node.receiveShadow = true;
              node.castShadow = false;
              return;
            case 'Enamel':
              material.roughness = .42;
              break;
            case 'Linen':
            case 'Pile':
              Object.assign(material, this.linen);
              material.roughness = 1;
              break;
            case 'Walnut':
              Object.assign(material, this.walnut);
              material.color.setScalar(1.52);
              material.roughness = 0.83;
              break;
            case 'Shade':
              material.emissive.set('#ffb763');
              material.emissiveIntensity = 0.63;
              material.roughness = 0.85;
              break;
            case 'Brass':
              material.metalness = 0.77;
              material.roughness = 0.32;
              break;
            default:
              material.roughness = material.name === 'Glaze' ? 0.28 : material.name === 'Weave' ? 0.85 : 0.56;
          }
          node.castShadow = node.receiveShadow = true;
        });
        if (!this.disposed) return scene;
        this.disposeInterior();
        return null;
      }).catch((err) => {
        if (!this.disposed) {
          this.failed = true;
          console.error('Could not load the living room furniture', err);
        }
        return null;
      });

    this.track(new HDRLoader().loadAsync(path + 'reading_room_1k.hdr').then(texture => {
      if (this.disposed) return texture.dispose();
      texture.mapping = THREE.EquirectangularReflectionMapping;
      this.environment = texture;
      this.textures.push(texture);
    }));
  }

  /** Swap only the named section, leaving the room's existing legs, lamps,
   * shadow pads and colliders in place. All instances share one GLB. */
  replace(name: Furnishing, parent: THREE.Group, start: number,
          prepare?: (model: THREE.Object3D) => void) {
    const fallback = parent.children.slice(start);
    this.track(this.interior.then((scene) => {
      if (!scene || this.disposed) return;
      const model = scene.getObjectByName(name)?.clone();
      if (!model) throw new Error('Missing furniture model: ' + name);
      prepare?.(model);
      if (fallback.length) parent.remove(...fallback);
      parent.add(model);
      model.updateMatrixWorld(true);
    }));
  }

  private disposeInterior() {
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
  }

  private texture(file: string, x: number, y: number) {
    const tex = new THREE.Texture();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(x, y);
    tex.anisotropy = 4;
    this.textures.push(tex);
    this.track(this.loader.loadAsync(file).then(image => {
      if (this.disposed) return;
      tex.image = image;
      tex.needsUpdate = true;
    }));
    return tex;
  }

  picture(name: 'garden-west' | 'garden-east' | 'television') {
    const map = this.texture(name + '.webp', 1, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  surface(name: Surface, x: number, y: number, strength: number) {
    // The wool albedo includes the woven border; only the pile tiles.
    const map = name === 'wool'
      ? this.texture('wool-color.webp', 1, 1)
      : this.texture(name + '-color.webp', x, y);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      normalMap: this.texture(name + '-normal.webp', x, y),
      normalScale: new THREE.Vector2(strength, strength),
      roughnessMap: this.texture(name + '-roughness.webp', x, y),
    };
  }

  dispose() {
    this.disposed = true;
    this.disposeInterior();
    for (const texture of this.textures) texture.dispose();
  }
}

/** Project the actual six panes onto the lit geometry (including moving cats).
 * A distant source approximates parallel sun rays. Projecting the corners into
 * light space compensates for the oblique angle of the window. */
export function windowSun(x: number, y: number, z: number, w: number, h: number) {
  const light = new THREE.SpotLight(0xffbb65, 6.6, 3000, 0.095, 0.12, 0);
  light.target.position.set(x, y, z);
  light.position.set(x - 625, y + 540, z - 1170);
  light.updateMatrixWorld();
  light.target.updateMatrixWorld();
  light.shadow.updateMatrices(light);

  const mask = document.createElement('canvas');
  mask.width = mask.height = 512;
  const ctx = mask.getContext('2d')!;
  ctx.fillStyle = 'black';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = 'white';
  ctx.filter = 'blur(4px)';
  for (const col of [-1, 0]) {
    for (const row of [-1, 0, 1]) {
      ctx.beginPath();
      for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
        const p = new THREE.Vector3(
          x + (col + u) * w / 2 + (u ? -2.3 : 2.3),
          y + (row + v - 0.5) * h / 3 + (v ? -1.5 : 1.5),
          z
        ).project(light.shadow.camera);
        ctx.lineTo((1 + p.x) * 256, (1 - p.y) * 256);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  light.map = new THREE.CanvasTexture(mask);
  return light;
}
