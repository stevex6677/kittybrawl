import * as THREE from 'three';
import type { WaterParkAssets } from './waterparkAssets';

// Same sun direction for the shadow camera, the glints and the waterfall.
const SUN = new THREE.Vector3(-.59, .93, -.67).normalize();

export function waterUniforms(assets: WaterParkAssets) {
  return {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    uTime: { value: 0 },
    uSun: { value: SUN },
    uSky: { value: assets.environment },
    uRipple: { value: assets.ripples },
  };
}

export const shadowVertex = /* glsl */ `
  vec3 transformedNormal = normalMatrix * normal;
  vec4 worldPosition = wp;
  #include <shadowmap_vertex>
  gl_Position = projectionMatrix * viewMatrix * wp;
`;

export const waterOptics = /* glsl */ `
  #include <common>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  uniform sampler2D uRipple;
  uniform sampler2D uSky;
  uniform vec3 uSun;
  uniform float uTime;

  float hash1(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash1(i);
    float b = hash1(i + vec2(1.0, 0.0));
    float c = hash1(i + vec2(0.0, 1.0));
    float d = hash1(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      v += amp * vnoise(p);
      p = p * 2.03 + vec2(13.7, 7.1);
      amp *= 0.5;
    }
    return v;
  }
  // Two wave trains, each warping the other's refracted light footprint.
  // RG = surface slopes, B = focused sunlight, A = turbulent foam breakup.
  vec4 waves(vec2 p) {
    vec2 drift = vec2(.024, -.031) * uTime;
    vec4 a = texture2D(uRipple, p / 435.0 + drift);
    vec4 b = texture2D(uRipple, p / 267.0 - drift + a.rg * .022);
    vec2 slope = (a.rg - .5) * .43 + (b.rg - .5) * .32;
    float focus = texture2D(uRipple, p / 676.0 + drift * .5 + slope * .13).b;
    return vec4(slope, focus + b.b * .56, a.a * .4 + b.a * .6);
  }

  vec3 lightWater(vec3 pigment, vec3 pos, vec3 N, float foam) {
    vec3 V = normalize(cameraPosition - pos);
    vec3 R = reflect(-V, N);
    float sun = getShadowMask();
    float fresnel = .021 + .979 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
    vec3 sky = min(texture2D(uSky, equirectUv(R)).rgb, vec3(5.0));
    vec3 light = mix(vec3(.19, .32, .43), vec3(1.0), sun);
    vec3 color = mix(pigment * light, sky, fresnel);
    float spec = clamp(dot(N, normalize(V + uSun)), 0.0, 1.0);
    float glint = pow(spec, 540.0) * 1.65 + pow(spec, 46.0) * .066;
    color += sun * glint * vec3(1.0, .88, .65);
    return mix(color, vec3(1.07, 1.29, 1.31) * light, foam);
  }
`;

export function addResortLighting(root: THREE.Group, w: number, h: number) {
  const hemi = new THREE.HemisphereLight(0xbeeaff, 0x4dbbad, .47);
  root.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe6bf, 3.45);
  const center = sun.target.position.set(w * .5, 0, h * .5);
  sun.position.copy(center).addScaledVector(SUN, 1950);
  sun.castShadow = true;
  const shadow = sun.shadow;
  shadow.bias = -.00012;
  shadow.normalBias = 1.05;
  shadow.radius = 2;
  const half = w * .77;
  Object.assign(shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 50, far: 3900 });
  shadow.camera.updateProjectionMatrix();
  root.add(sun, sun.target);
  return sun;
}
