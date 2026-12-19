import type { SceneState } from './prefs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

export type PlaygroundFurnishing =
  | 'SkyPerchWest'
  | 'SkyPerchEast'
  | 'CatTreeTopWest'
  | 'CatTreeTopEast'
  | 'CatTreeMid'
  | 'CatTreeStep'
  | 'CastleSmall'
  | 'CastleLarge'
  | 'CastleStep'
  | 'LoftDeckNorth'
  | 'LoftDeckSouth'
  | 'LoftStep'
  | 'PlushBedSmall'
  | 'PlushBedLarge'
  | 'PawCushion'
  | 'PlayBox'
  | 'HammockFrame'
  | 'TunnelStilt'
  | 'BaySash'
  | 'BayCurtains'
  | 'HexCubbies'
  | 'Pegboard'
  | 'BuntingSmall'
  | 'BuntingLarge'
  | 'PetGate'
  | 'CatGrassCoral'
  | 'CatGrassMint'
  | 'HallPalm'
  | 'WallSconce';

const sharedTexPath = import.meta.env.BASE_URL + 'textures/living-room/';
type Surface = 'oak' | 'plaster' | 'linen' | 'walnut' | 'wool';

/**
 * Async PBR texture, HDRI environment & Blender GLB furniture manager for Purr Playground.
 * Shares Poly Haven CC0 material scans from `public/textures/living-room` alongside
 * bespoke sculpted playroom assets in `public/models/playground/interior.glb`.
 */
export class PlaygroundPhoto {
  private readonly textures: THREE.Texture[] = [];
  private readonly loader = new THREE.ImageLoader().setPath(sharedTexPath);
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
        console.error('Could not prepare the playground scene', error);
      })
      .finally(() => this.pending--);
  }

  readonly linen = this.surface('linen', 4, 3, 0.72);
  readonly pile = this.surface('linen', 6.5, 5, 0.94);
  readonly weave = this.surface('linen', 9, 7, 0.85);
  readonly walnut = this.surface('walnut', 1, 1, 0.42);
  readonly woolDetail = this.detailMaps('wool', 5, 4, 0.58);
  environment?: THREE.Texture;

  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material>();
  private readonly interior: Promise<THREE.Group | null>;

  constructor() {
    this.interior = new GLTFLoader()
      .loadAsync(import.meta.env.BASE_URL + 'models/playground/interior.glb')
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
              material.roughness = 0.97;
              break;
            case 'Pile':
              Object.assign(material, this.pile);
              material.roughness = 1.0;
              break;
            case 'Birch':
              Object.assign(material, this.walnut);
              material.color.setRGB(1.68, 1.56, 1.40);
              material.roughness = 0.74;
              material.metalness = 0.0;
              break;
            case 'Walnut':
              Object.assign(material, this.walnut);
              material.color.setScalar(1.46);
              material.roughness = 0.8;
              material.metalness = 0.0;
              break;
            case 'Cardboard':
              material.normalMap = this.weave.normalMap;
              material.normalScale = new THREE.Vector2(0.42, 0.42);
              material.roughnessMap = this.weave.roughnessMap;
              material.roughness = 0.92;
              material.metalness = 0.0;
              break;
            case 'Tape':
              material.roughness = 0.54;
              material.metalness = 0.0;
              material.envMapIntensity = 0.55;
              break;
            case 'Sisal':
              material.normalMap = this.weave.normalMap;
              material.normalScale = new THREE.Vector2(1.05, 1.05);
              material.roughnessMap = this.weave.roughnessMap;
              material.roughness = 0.96;
              break;
            case 'Weave':
              material.normalMap = this.weave.normalMap;
              material.normalScale = this.weave.normalScale;
              material.roughnessMap = this.weave.roughnessMap;
              material.roughness = 0.88;
              break;
            case 'Glaze':
              material.roughness = 0.24;
              material.metalness = 0.03;
              material.envMapIntensity = 1.15;
              break;
            case 'Foliage':
              material.roughness = 0.54;
              material.side = THREE.DoubleSide;
              break;
            case 'Brass':
              material.metalness = 0.82;
              material.roughness = 0.28;
              material.envMapIntensity = 1.18;
              break;
            case 'Shade':
              material.emissive.set('#ffb866');
              material.emissiveIntensity = 0.66;
              material.roughness = 0.84;
              break;
            case 'Enamel':
              material.roughness = 0.4;
              material.envMapIntensity = 0.62;
              break;
            default:
              material.roughness = 0.64;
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
          console.error('Could not load the playground furniture GLB', err);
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
    name: PlaygroundFurnishing,
    parent: THREE.Group,
    start: number,
    prepare?: (model: THREE.Object3D) => void
  ) {
    const fallback = parent.children.slice(start);
    this.track(
      this.interior.then((scene) => {
        if (!scene || this.disposed) return;
        const model = scene.getObjectByName(name)?.clone();
        if (!model) throw new Error('Missing playground model: ' + name);
        prepare?.(model);
        if (fallback.length) parent.remove(...fallback);
        parent.add(model);
        model.updateMatrixWorld(true);
      })
    );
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
    this.track(
      this.loader.loadAsync(file).then((image) => {
        if (this.disposed) return;
        tex.image = image;
        tex.needsUpdate = true;
      })
    );
    return tex;
  }

  picture(name: 'garden-west' | 'garden-east') {
    const map = this.texture(name + '.webp', 1, 1);
    map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }

  surface(name: Surface, x: number, y: number, strength: number) {
    const map = this.texture(name + '-color.webp', x, y);
    map.colorSpace = THREE.SRGBColorSpace;
    return {
      map,
      normalMap: this.texture(name + '-normal.webp', x, y),
      normalScale: new THREE.Vector2(strength, strength),
      roughnessMap: this.texture(name + '-roughness.webp', x, y),
    };
  }

  detailMaps(name: Surface, x: number, y: number, strength: number) {
    return {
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

/**
 * Projects a multi-pane (e.g. 3x3 = 9-lite) architectural bay window gobo light diagonally
 * across the playroom floor, play-mat, cardboard castle, tunnels, and moving cats.
 */
export function bayWindowSun(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  cols = 3,
  rows = 3,
  intensity = 6.2
): THREE.SpotLight {
  const light = new THREE.SpotLight(0xffbe68, intensity, 3400, 0.145, 0.14, 0);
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
  ctx.filter = 'blur(3.5px)';

  const cellW = w / cols;
  const cellH = h / rows;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) {
      const x0 = x - w / 2 + c * cellW + 3.0;
      const x1 = x - w / 2 + (c + 1) * cellW - 3.0;
      const y0 = y - h / 2 + r * cellH + 2.2;
      const y1 = y - h / 2 + (r + 1) * cellH - 2.2;
      ctx.beginPath();
      for (const [px, py] of [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ]) {
        const p = new THREE.Vector3(px, py, z).project(light.shadow.camera);
        ctx.lineTo((1 + p.x) * 256, (1 - p.y) * 256);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  const map = new THREE.CanvasTexture(mask);
  light.map = map;
  return light;
}
