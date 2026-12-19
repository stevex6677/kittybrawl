import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';

import type { DetailKit, DetailMaterialSet } from './waterDetail3d';

const base = import.meta.env.BASE_URL;
type Model = 'Crown' | 'Trunk' | 'Reef' | 'Jetty' | 'Parasol' | 'Flume'
  | 'Duck' | 'Rotunda' | 'Amphora' | 'Rotor' | 'Intake';

/** One library per match. Copies share buffers and textures, including the
 * materials cloned by the gameplay occlusion pass. */
export class WaterParkAssets {
  private readonly resources = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture | THREE.InstancedMesh>();
  private readonly pending: Promise<void>[] = [];
  private readonly loader = new THREE.ImageLoader().setPath(base + 'textures/');
  private readonly plants: THREE.Matrix4[] = [];
  private readonly runoutTime = { value: 0 };
  private readonly library = new THREE.Group();
  environment?: THREE.Texture;
  disposed = false;

  private texture(name: string) {
    const tex = new THREE.Texture();
    this.resources.add(tex);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    if (name.endsWith('-color')) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.pending.push(this.loader.loadAsync(name + '.webp').then(image => {
      if (this.disposed) return;
      tex.image = image;
      tex.needsUpdate = true;
    }));
    return tex;
  }

  readonly ripples = this.texture('waterpark/ripples');
  sand: THREE.Texture | null = null;
  readonly rock = {
    map: this.texture('waterpark/rock-color'),
    normalMap: this.texture('waterpark/rock-normal'),
    normalScale: new THREE.Vector2(.78, .78),
    roughnessMap: this.texture('waterpark/rock-roughness'),
  };
  readonly cedar = {
    map: this.texture('treehouse/cedar-color'),
    normalMap: this.texture('treehouse/cedar-normal'),
    normalScale: new THREE.Vector2(.6, .6),
    roughnessMap: this.texture('treehouse/cedar-roughness'),
  };

  applyMaterials(detail: DetailMaterialSet) {
    Object.assign(detail.mats.rock, this.rock, { bumpMap: null, color: new THREE.Color().setScalar(1.58) });
    Object.assign(detail.mats.wood, this.cedar, { bumpMap: null, roughness: 1, color: new THREE.Color(2.04, 1.86, 1.67) });
  }

  flush(kit: DetailKit, parent: THREE.Object3D, detail: DetailMaterialSet, opts?: { castShadow?: boolean; receiveShadow?: boolean }) {
    const meshes = kit.flush(parent, detail.mats, g => this.resources.add(g), opts);
    for (const mesh of meshes) {
      const stone = mesh.material === detail.mats.rock;
      if (!stone && mesh.material !== detail.mats.wood) continue;
      const { position, uv } = mesh.geometry.attributes;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
        // Project continuously across the cliff, including the bevels.
        if (stone) uv.setXY(i, (x + z * .37) / 77, (y - z * .7) / 77);
        else uv.setXY(i, x / 165, (z + y) / 122);
      }
    }
    return meshes;
  }

  async load(park: 'waterpark' | 'whirlpool' = 'waterpark') {
    const sky = new HDRLoader().loadAsync(base + 'textures/waterpark/beach.hdr').then(tex => {
      if (this.disposed) return tex.dispose();
      tex.mapping = THREE.EquirectangularReflectionMapping;
      this.environment = tex;
      this.resources.add(tex);
    });
    const files = ['waterpark/resort.glb'];
    if (park === 'whirlpool') files.push('whirlpool/riviera.glb');
    else this.sand = this.texture('waterpark/sand-color');
    await Promise.all([sky, ...files.map(file => this.loadModels(file)), ...this.pending]);
  }

  private async loadModels(file: string) {
    const { scene } = await new GLTFLoader().loadAsync(base + 'models/' + file);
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
      if (mat.name === 'Runout') {
        node.castShadow = false;
        node.material = this.stream();
        this.resources.add(node.material);
      }
      if (mat.name === 'Bloom' || (mat.name === 'Steel' && file.startsWith('whirlpool/')) || mat.name === 'Limewash') {
        mat.side = THREE.DoubleSide;
      }
      if (mat.name === 'Karst') Object.assign(mat, this.rock);
      if (mat.name === 'Leaf' || mat.name === 'Canvas' || mat.name === 'Stripe' || mat.name === 'Gelcoat') {
        mat.side = THREE.DoubleSide;
      }
    });
    if (!this.disposed) this.library.add(scene);
  }

  update(time: number) {
    this.runoutTime.value = time;
  }

  private stream() {
    return new THREE.ShaderMaterial({
      uniforms: { uTime: this.runoutTime, uRipple: { value: this.ripples } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D uRipple;
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec4 wave = texture2D(uRipple, vec2(vUv.x * .13, vUv.y * .84 - uTime * .31));
          float edge = abs(vUv.x - .5) * 2.;
          float foam = smoothstep(.48, .93, wave.a + .3 * wave.b + .21 * edge);
          vec3 col = mix(vec3(.098, .54, .67), vec3(1.28), foam);
          gl_FragColor = vec4(col, (.38 + .56 * foam) * (1. - smoothstep(.74, 1., edge)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  plant(x: number, y: number, z: number, size: number, yaw: number) {
    const matrix = new THREE.Matrix4().makeRotationY(yaw);
    matrix.scale(new THREE.Vector3(size, size, size)).setPosition(x, y, z);
    this.plants.push(matrix);
  }

  buildPlants(root: THREE.Group) {
    const model = this.library.getObjectByName('Heliconia');
    if (!(model instanceof THREE.Mesh)) throw new Error('Missing Blender plant mesh');
    const batch = new THREE.InstancedMesh(model.geometry, model.material, this.plants.length);
    this.plants.forEach((matrix, i) => batch.setMatrixAt(i, matrix));
    batch.castShadow = batch.receiveShadow = true;
    root.add(batch);
    this.resources.add(batch);
    this.plants.length = 0;
  }

  place(parent: THREE.Object3D, part: Model, x: number, y: number, z: number, scale = 1, yaw = 0, tint?: number) {
    const model = this.library.getObjectByName(part);
    if (!model) throw new Error('Missing Blender water park model ' + part);
    const obj = model.clone();
    obj.position.set(x, y, z);
    obj.rotation.y = yaw;
    obj.scale.setScalar(scale);
    if (tint !== undefined) obj.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material.name !== 'Stripe' && node.material.name !== 'Gelcoat') return;
      node.material = node.material.clone();
      node.material.color.setHex(tint);
      this.resources.add(node.material);
    });
    parent.add(obj);
    return obj;
  }

  dispose() {
    this.disposed = true;
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
    this.library.clear();
  }
}
