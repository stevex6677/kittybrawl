import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Short-range occlusion and glass reflections share one depth resolve. */
export function makeRoomAoPass(camera: THREE.PerspectiveCamera) {
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      depthMap: { value: null },
      projection: { value: null },
      cameraWorld: { value: null },
      glassMin: { value: new THREE.Vector3() },
      glassMax: { value: new THREE.Vector3() },
      glassReflect: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D tDiffuse;
      uniform sampler2D depthMap;
      uniform mat4 projection;
      uniform mat4 cameraWorld;
      uniform vec3 glassMin;
      uniform vec3 glassMax;
      uniform float glassReflect;

      vec3 viewPoint(vec2 uv) {
        float z = texture2D(depthMap, uv).x * 2.0 - 1.0;
        float distanceToEye = projection[3][2] / (z + projection[2][2]);
        return distanceToEye * vec3((2.0 * uv - 1.0) /
          vec2(projection[0][0], projection[1][1]), -1.0);
      }

      // Trace only near-field objects above the tabletop. Where the ray leaves
      // the screen or fails the thickness test, keep the HDR reflection.
      vec3 glassReflection(vec3 p, vec3 base) {
        vec3 up = vec3(cameraWorld[0].y, cameraWorld[1].y, cameraWorld[2].y);
        vec3 incident = normalize(p);
        vec3 ray = reflect(incident, up);
        float fresnel = .13 + .87 * pow(1.0 - clamp(-dot(incident, up), 0., 1.), 5.);
        float bestGap = 18.;
        float weight = 0.;
        vec2 hit = vUv;
        for (int i = 1; i <= 24; ++i) {
          float t = float(i) * (1.2 + float(i) * .14);
          vec3 q = p + ray * t;
          vec4 clip = projection * vec4(q, 1.);
          vec2 uv = .5 + .5 * clip.xy / clip.w;
          vec2 edge = min(uv, 1. - uv);
          if (min(edge.x, edge.y) < .001) break;
          float gap = viewPoint(uv).z - q.z;
          // The first silhouette can be far in front of the ray. Follow the
          // visible surface until its depth actually meets the ray.
          if (gap < 0. || gap >= bestGap) continue;
          bestGap = gap;
          hit = uv;
          weight = (1. - smoothstep(6., 18., gap)) *
            (1. - smoothstep(70., 110., t)) * smoothstep(0., .04, min(edge.x, edge.y));
          if (gap < 1.5) break;
        }
        return mix(base, texture2D(tDiffuse, hit).rgb, fresnel * weight * glassReflect);
      }

      void main() {
        vec4 color = texture2D(tDiffuse, vUv);
        vec3 p = viewPoint(vUv);
        vec3 n = normalize(cross(dFdx(p), dFdy(p)));
        vec2 cm = vec2(projection[0][0], projection[1][1]) * (-0.5 / p.z);
        // A spiral with tighter spacing near the centre picks up small seams.
        vec2 direction = vec2(0.8, 0.6);
        float obscurance = 0.;
        for (int i = 0; i < 16; ++i) {
          float radius = 2.0 + 22.0 * pow((float(i) + 0.5) / 16.0, 1.6);
          vec3 delta = viewPoint(vUv + direction * cm * radius) - p;
          float dist = max(0.01, length(delta));
          float horizon = max(0., dot(n, delta) / dist - 0.085 - 0.24 / dist);
          obscurance += horizon * (1.0 - smoothstep(12.0, 42.0, dist));
          direction = mat2(-0.73737, 0.67549, -0.67549, -0.73737) * direction;
        }
        float ao = min(0.52, obscurance * (2.6 / 16.0));
        vec3 world = (cameraWorld * vec4(p, 1.)).xyz;
        if (all(greaterThan(world, glassMin)) && all(lessThan(world, glassMax))) {
          color.rgb = glassReflection(p, color.rgb);
        }
        gl_FragColor = vec4(color.rgb * (1.0 - ao), color.a);
      }
    `,
  });
  pass.uniforms.projection.value = camera.projectionMatrix;
  pass.uniforms.cameraWorld.value = camera.matrixWorld;
  pass.material.depthWrite = false;
  pass.material.depthTest = false;
  return pass;
}
