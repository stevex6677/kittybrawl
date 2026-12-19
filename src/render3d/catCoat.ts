import * as THREE from 'three';
import { sampleBristles, type RaisedFurOptions } from './raisedFur';
import { mulberry32 } from '../render/view';

// All cats share the bristling shader. Milky also uses the same skinned
// layer for everyday short hair and follows the SitRelax pose correction.
const HIGH = 42000;
const MEDIUM = 16000;
const BRISTLES = 8000;

// Instances share immutable root data but have their own skeleton, wetness,
// draw budget and pose weights. Release GPU buffers with the last cat.
const rootCache = new WeakMap<THREE.BufferGeometry, { geometry: THREE.BufferGeometry; users: number }>();

function makeRoots(skin: THREE.SkinnedMesh, rest: THREE.Matrix4, options?: RaisedFurOptions) {
  const source = skin.geometry;
  const position = source.attributes.position;
  const p = new THREE.Vector3();
  const sampled = options && sampleBristles(skin, options);
  const count = sampled ? BRISTLES : HIGH;
  const roots = sampled?.roots ?? [];
  if (!sampled) {
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(rest);
      if (p.y < .10 || p.x > .435 || p.y > .81) continue;
      roots.push(i);
    }
  }
  if (!roots.length) return null;
  // Shuffle a full pass at a time. The shorter Medium draw still samples the
  // entire animal. Extra passes scatter within the local tangent plane on GPU.
  const rng = mulberry32(0x4d696c6b);
  const picks = new Uint32Array(count);
  for (let start = 0; start < count; start += roots.length) {
    for (let j = roots.length - 1; j > 0; j--) {
      const k = Math.floor(rng() * (j + 1));
      [roots[j], roots[k]] = [roots[k], roots[j]];
    }
    picks.set(roots.slice(0, count - start), start);
  }

  // The three vertices of each tapered hair start at the same root. Preserve
  // the GLB's compact integer attributes and normalized decoding.
  function repeat(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
    const n = a.itemSize;
    const out = new THREE.BufferAttribute(
      new (a.array.constructor as THREE.TypedArrayConstructor)(count * 3 * n), n, a.normalized
    );
    const stride = 'data' in a ? a.data.stride : n;
    const offset = 'offset' in a ? a.offset : 0;
    for (let j = 0; j < count; j++) {
      const src = picks[j] * stride + offset;
      for (let k = 0; k < n; k++) {
        const dst = j * 3 * n + k;
        out.array[dst] = out.array[dst + n] = out.array[dst + 2 * n] = a.array[src + k];
      }
    }
    return out;
  }
  const geometry = new THREE.BufferGeometry();
  for (const key of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
    geometry.setAttribute(key, repeat(source.attributes[key]));
  }
  if (sampled) {
    geometry.setAttribute('furFlow', repeat(sampled.flow));
    geometry.setAttribute('furRegions', repeat(sampled.regions));
  }
  const sit = skin.morphTargetDictionary?.SitRelax;
  if (sit !== undefined) {
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [repeat(source.morphAttributes.position![sit])];
  }
  return geometry;
}

// Position is measured in the standing +X-forward rest frame. Slide down the
// ruff and legs, sweep back on the saddle and follow the tail to its tip.
const milkyGroom = /* glsl */ `
  vec3 p = (coatRest * vec4(position, 1.)).xyz;
  float ruff = smoothstep(.08, .34, p.x) * smoothstep(.31, .52, p.y);
  float leg = 1. - smoothstep(.22, .49, p.y);
  float tail = 1. - smoothstep(-.61, -.50, p.x);
  float coat = smoothstep(.10, .24, p.y) * (1. - smoothstep(.325, .435, p.x))
             * (1. - smoothstep(.755, .81, p.y));
  vec3 sweep = vec3(-1., -.22 - .6 * abs(normal.z), .17 * normal.z);
  sweep = mix(sweep, vec3(-.21,-1.,.19 * normal.z), max(leg, ruff));
  sweep = mix(sweep, vec3(-1., .09, .08), tail);
  vec3 tangent = sweep - normal * dot(normal, sweep);
  tangent = normalize(tangent + vec3(.001, .002, .003));
  float gear = smoothstep(.59,.72,p.y) * (1. - smoothstep(.13,.24,abs(p.x+.09)));
`;

const sampledGroom = /* glsl */ `
  vec3 tangent = furFlow.xyz;
  float ruff = furRegions.x;
  float leg = furRegions.y;
  float tail = furRegions.z;
  float gear = furRegions.w;
  float coat = furFlow.w * smoothstep(0., .32, coatState.y);
`;

const skinnedFlow = /* glsl */ `
  vCoat = vec4(normalMatrix * mat3(skinMatrix) * tangent, coat);
  vCoat.xyz = normalize(vCoat.xyz);
`;

const strands = /* glsl */ `
  // Integer hash keeps the groom stable under animation and camera movement.
  uint h = uint(gl_VertexID / 3) * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  vec4 seed = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.;
  float vertex = float(gl_VertexID % 3);
  float tip = step(1.5, vertex);
  float side = (vertex * 2. - 1.) * (1. - tip);
  vec3 across = cross(normal, tangent);
  float lengthScale = (.024 + .014 * ruff + .002 * tail) * (1. - .42 * leg);
  float height = .010 + .006 * ruff + .003 * tail;
  float puff = coatState.y * (1. - .85 * gear * coatState.z) * (1. - leg * .95);
  float loft = (1. - .61 * coatState.x) * (1. - .85 * gear * coatState.z);
  loft += 6.5 * puff;
  vec3 delta = (seed.x - .5) * .013 * tangent + (seed.y - .5) * .013 * across;
  delta += normal * mix(-.0018, height * loft, tip);
  delta += tip * lengthScale * (tangent * (1. - .42 * coatState.y) +
      across * ((seed.y - .5) * (.38 + .40 * coatState.y)));
  // The shuffled prefix survives every distance and quality reduction.
  // Fan these roots into broad, swept tufts near the silhouette. Keep the
  // face and the tabby pattern on the camera-facing flank readable.
  vec3 viewN = normalize(transformedNormal);
  float crest = (gl_VertexID < 3 * 420 ? 1. : 0.) * puff
      * (1. - smoothstep(.26, .79, abs(viewN.z)));
  float reach = (1. + .30 * coatState.w) * (1. + max(0., puff - 1.));
  vec3 spike = normal * mix(-.014, (.23 + .06 * ruff - .075 * tail) * reach, tip)
      + tip * (tangent * .105 + across * ((seed.y - .5) * .10));
  delta = mix(delta, spike, min(1., crest));
  transformed += mat3(skinMatrix) * delta * coat * (.75 + .67 * seed.z);
  vHair = vec4(tip, seed.w, side, crest);
`;

// Use the incident radiance after Three's attenuation, light masks and shadow
// tests. The longitudinal highlight turns with the skinned growth direction.
const scatter = /* glsl */ `
  void coatLight(const in IncidentLight light, const in vec3 pos, const in vec3 n,
      const in vec3 view, const in vec3 clearcoatNormal, const in PhysicalMaterial mat,
      inout ReflectedLight sum) {
    RE_Direct_Physical(light, pos, n, view, clearcoatNormal, mat, sum);
    float nv = saturate(dot(n, view));
    float nl = dot(n, light.direction);
    float grazing = pow(1. - nv, 2.4);
    float through = saturate(-dot(view, light.direction));
    vec3 halfDir = normalize(view + light.direction + vec3(1e-6));
    float along = dot(normalize(vCoat.xyz + vec3(1e-6)), halfDir);
    float glint = pow(max(0., 1. - along * along), 9.) * saturate(nl);
    float fuzz = grazing * (.06 + .36 * through * through) * smoothstep(-.72, .16, nl);
    vec3 fiber = sqrt(max(vec3(.012), mat.diffuseColor));
    sum.directSpecular += vCoat.w * light.color * fiber *
      (.045 * glint + fuzz * (1. - .72 * coatState.x));
  }
  #undef RE_Direct
  #define RE_Direct coatLight
`;

function finish(material: THREE.MeshStandardMaterial, rest: THREE.Matrix4, state: THREE.Vector4, hair: boolean, sampled = false) {
  material.customProgramCacheKey = () => sampled ? 'cat-bristles' : hair ? 'milky-guard' : 'milky-undercoat';
  material.onBeforeCompile = shader => {
    shader.uniforms.coatState = { value: state };
    shader.uniforms.coatRest = { value: rest };
    const shared = 'uniform vec4 coatState; varying vec4 vCoat; varying vec4 vHair;\n';
    const attributes = sampled ? 'attribute vec4 furFlow, furRegions;' : 'uniform mat4 coatRest;';
    const groom = sampled ? sampledGroom : milkyGroom;
    shader.vertexShader = shared + attributes + '\n' + shader.vertexShader
      .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n' + groom + skinnedFlow);
    shader.fragmentShader = shared + shader.fragmentShader
      .replace('#include <lights_physical_pars_fragment>', '#include <lights_physical_pars_fragment>\n' + scatter);
    if (!hair) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        // Matte undercoat on the torso. Keep the authored gloss on the face.
        roughnessFactor = mix(roughnessFactor, max(roughnessFactor, .84 - .45 * coatState.x), vCoat.w);
      `);
      return;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + strands)
      .replace('#include <project_vertex>', `
        #include <project_vertex>
        vec2 axis = mix(vCoat.xy, viewN.xy, min(1., crest));
        vec2 widthDir = normalize(vec2(-axis.y, axis.x) + vec2(.0001));
        float width = .00165 * (1. + 1.65 * puff) + crest * (.107 - .052 * tail) * (1. + .18 * coatState.w);
        mvPosition.xy += widthDir * side * width * coat * length(modelViewMatrix[0].xyz)
          * (.68 + seed.w * .55);
        gl_Position = projectionMatrix * mvPosition;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <map_fragment>', `
        diffuseColor.rgb *= textureLod(map, vMapUv, 1.7).rgb;
        diffuseColor.rgb *= (.88 + .32 * vHair.y) * (.97 + .28 * vHair.x);
        float silhouette = 1. - abs(dot(normalize(vNormal), normalize(vViewPosition)));
        diffuseColor.a *= (.31 + .36 * silhouette) * (1. - .55 * vHair.x);
        float taper = smoothstep(.0, .24, vHair.x);
        diffuseColor.a = mix(diffuseColor.a, .98 * taper, smoothstep(.05, .72, vHair.w));
      `)
      .replace('#include <opaque_fragment>', `
        // Dark roots and bright gold tips echo the speed ring on the floor.
        float edge = vHair.x + .52 * abs(vHair.z);
        vec3 gold = mix(vec3(.88,.24,.025), vec3(2.8,1.64,.40), smoothstep(.53,.90,edge));
        outgoingLight = mix(outgoingLight, gold, smoothstep(.32,.72,edge) * clamp(vHair.w, 0., 1.));
        #include <opaque_fragment>
      `)
      .replace('#include <normal_fragment_begin>', `
        vec3 normal = normalize(vNormal);
        vec3 nonPerturbedNormal = normal;
      `);
  };
}

export class CatCoat {
  // Wetness, spring extension, equipment compression, wide-camera boost.
  private readonly state = new THREE.Vector4(0, 0, 0, 0);
  private readonly rest = new THREE.Matrix4();
  private layer?: THREE.SkinnedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private budget = 0;

  constructor(
    private readonly skin: THREE.SkinnedMesh,
    private readonly base: THREE.MeshStandardMaterial,
    private readonly bristlesOnly?: RaisedFurOptions
  ) {
    if (bristlesOnly) {
      // Capture bone matrices now, while the rig is still in its aligned rest frame.
      this.layer = this.createLayer();
      return;
    }
    // Milky's inverse bind matrix includes Meshopt's uniform quantization scale.
    const { bones, boneInverses } = skin.skeleton;
    this.rest.multiplyMatrices(bones[0].matrixWorld, boneInverses[0]).multiply(skin.bindMatrix);
    finish(base, this.rest, this.state, false);
  }

  private createLayer() {
    const skin = this.skin;
    let shared = rootCache.get(skin.geometry);
    if (!shared) {
      const geometry = makeRoots(skin, this.rest, this.bristlesOnly);
      if (!geometry) return;
      shared = { geometry, users: 0 };
      rootCache.set(skin.geometry, shared);
    }
    shared.users++;
    const material = this.base.clone();
    material.name = this.bristlesOnly ? 'RaisedFur' : 'MilkyGuardHairs';
    material.normalMap = material.roughnessMap = null;
    material.side = THREE.DoubleSide;
    material.forceSinglePass = true;
    // Keep individual hairs out of the depth buffer used for contact shadows.
    material.transparent = true;
    material.depthWrite = false;
    finish(material, this.rest, this.state, true, !!this.bristlesOnly);
    const layer = new THREE.SkinnedMesh(shared.geometry, material);
    layer.name = material.name;
    layer.visible = false;
    layer.bind(skin.skeleton, skin.bindMatrix);
    layer.frustumCulled = false;
    layer.receiveShadow = true;
    const center = new THREE.Vector3();
    layer.onBeforeRender = (renderer, _scene, camera, geometry) => {
      // Select a stable prefix immediately before this instance draws. A wide
      // arena view needs fewer hairs than a close-up of one cat.
      center.setFromMatrixPosition(layer.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      const pixels = renderer.domElement.height * camera.projectionMatrix.elements[5] *
        layer.matrixWorld.getMaxScaleOnAxis() / Math.max(1, -2 * center.z);
      const density = THREE.MathUtils.clamp(pixels / 355, .30, 1);
      this.state.w = 1 - THREE.MathUtils.smoothstep(pixels, 50, 155);
      geometry.setDrawRange(0, 3 * Math.round(this.budget * density));
    };
    skin.add(layer);
    return layer;
  }

  update(shells: number, wet: number, raised: number, gear: boolean) {
    this.state.set(wet, raised, gear ? 1 : 0, 0);
    // Low skips everyday hairs but retains the temporary gameplay cue.
    this.budget = raised > .02 ? BRISTLES : 0;
    if (!this.bristlesOnly && shells > 8) this.budget = shells >= 24 ? HIGH : MEDIUM;
    if (this.budget && !this.layer && !this.bristlesOnly) this.layer = this.createLayer();
    const layer = this.layer;
    if (!layer) return;
    layer.visible = this.budget > 0;
    if (!layer.visible) return;
    const sit = this.skin.morphTargetDictionary?.SitRelax;
    if (sit !== undefined) layer.morphTargetInfluences![0] = this.skin.morphTargetInfluences![sit];
    layer.material.emissive.copy(this.base.emissive);
    layer.material.emissiveIntensity = this.base.emissiveIntensity;
    layer.material.roughness = this.base.roughness;
  }

  dispose() {
    if (!this.layer) return;
    const shared = rootCache.get(this.skin.geometry);
    if (shared && --shared.users === 0) {
      shared.geometry.dispose();
      rootCache.delete(this.skin.geometry);
    }
    this.layer.removeFromParent();
    this.layer.material.dispose();
    this.layer = undefined;
  }
}
