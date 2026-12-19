import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { IArenaScene3D } from './sceneBase3d';

/** Short-range occlusion and reflections in glass, wet floors and mirrors share one depth resolve. */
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
      floorMin: { value: new THREE.Vector3() },
      floorMax: { value: new THREE.Vector3() },
      floorFilm: { value: null },
      mirrorMin: { value: new THREE.Vector3() },
      mirrorMax: { value: new THREE.Vector3() },
      mirrorShelf: { value: new THREE.Vector2() },
      aoStrength: { value: 1.0 },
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
      uniform vec3 floorMin;
      uniform vec3 floorMax;
      uniform sampler2D floorFilm;
      uniform vec3 mirrorMin;
      uniform vec3 mirrorMax;
      uniform vec2 mirrorShelf;
      uniform float aoStrength;

      vec3 viewPoint(vec2 uv) {
        float z = texture2D(depthMap, uv).x * 2.0 - 1.0;
        float distanceToEye = projection[3][2] / (z + projection[2][2]);
        return distanceToEye * vec3((2.0 * uv - 1.0) /
          vec2(projection[0][0], projection[1][1]), -1.0);
      }

      bool inside(vec3 p, vec3 low, vec3 high) {
        return all(greaterThan(p, low)) && all(lessThan(p, high));
      }

      // Trace only near-field objects above the tabletop. Where the ray leaves
      // the screen or fails the thickness test, keep the HDR reflection.
      vec3 traceGlass(vec3 p, vec3 ray) {
        float bestGap = 18.;
        vec3 hit = vec3(vUv, 0.);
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
          hit = vec3(uv, (1. - smoothstep(6., 18., gap)) *
            (1. - smoothstep(70., 110., t)) * smoothstep(0., .04, min(edge.x, edge.y)));
          if (gap < 1.5) break;
        }
        return hit;
      }

      float depthGap(vec3 q, out vec2 uv) {
        vec4 clip = projection * vec4(q, 1.);
        uv = .5 + .5 * clip.xy / clip.w;
        return viewPoint(uv).z - q.z;
      }

      // Longer rays from floors and mirrors halve the step where they cross a
      // surface, so straight edges stay straight. "slack" is how far behind a surface
      // the ray may pass. Returns position, weight, distance.
      vec4 trace(vec3 p, vec3 ray, float reach, float slack) {
        float before = .6;
        vec2 uv;
        for (int i = 1; i <= 44; ++i) {
          float t = .6 + reach * pow(float(i) / 44., 1.5);
          float gap = depthGap(p + ray * t, uv);
          if (min(min(uv.x, uv.y), min(1. - uv.x, 1. - uv.y)) < .001) break;
          if (gap > 0. && gap < slack + (t - before) * 1.5) {
            float near = before;
            float far = t;
            for (int k = 0; k < 6; ++k) {
              float middle = .5 * (near + far);
              if (depthGap(p + ray * middle, uv) > 0.) far = middle;
              else near = middle;
            }
            gap = depthGap(p + ray * far, uv);
            vec2 edge = min(uv, 1. - uv);
            if (gap < slack) {
              return vec4(uv, (1. - smoothstep(slack * .3, slack, gap)) * (1. - smoothstep(reach * .7, reach, far)) * smoothstep(0., .04, min(edge.x, edge.y)), far);
            }
          }
          before = t;
        }
        return vec4(vUv, 0., 0.);
      }

      float fresnel(vec3 incident, vec3 n, float f0) {
        return f0 + (1. - f0) * pow(1.0 - clamp(-dot(incident, n), 0., 1.), 5.);
      }

      vec3 glassReflection(vec3 p, vec3 base) {
        vec3 up = vec3(cameraWorld[0].y, cameraWorld[1].y, cameraWorld[2].y);
        vec3 incident = normalize(p);
        vec3 hit = traceGlass(p, reflect(incident, up));
        return mix(base, texture2D(tDiffuse, hit.xy).rgb, fresnel(incident, up, .13) * hit.z * glassReflect);
      }

      // Honed stone spreads a reflection with distance. A film of water keeps it sharp.
      vec3 floorReflection(vec3 p, vec3 base, vec2 room, vec2 cm) {
        vec3 up = vec3(cameraWorld[0].y, cameraWorld[1].y, cameraWorld[2].y);
        vec3 incident = normalize(p);
        vec4 hit = trace(p, reflect(incident, up), 170., 5.);
        if (hit.z <= 0.) return base;
        float film = texture2D(floorFilm, room).r;
        vec2 spread = cm * hit.w * mix(.2, .035, film);
        vec3 seen = vec3(0.);
        vec2 direction = vec2(.8, .6);
        for (int i = 0; i < 12; ++i) {
          seen += min(texture2D(tDiffuse, hit.xy + direction * spread * sqrt((float(i) + .5) / 12.)).rgb, 2.);
          direction = mat2(-0.73737, 0.67549, -0.67549, -0.73737) * direction;
        }
        return mix(base, seen / 12., fresnel(incident, up, mix(.09, .42, film)) * hit.z);
      }

      // The pane already holds a picture of the shelf in front of it. Only rays
      // that clear the shelf are traced, to show the floor and the cats.
      vec3 mirrorReflection(vec3 p, vec3 world, vec3 base) {
        vec3 south = vec3(cameraWorld[0].z, cameraWorld[1].z, cameraWorld[2].z);
        vec3 ray = reflect(normalize(p), south);
        vec3 slope = mat3(cameraWorld) * ray;
        float edge = world.z + slope.z * (mirrorShelf.x - world.y) / min(slope.y, -.001);
        if (edge < mirrorShelf.y) return base;
        vec4 hit = trace(p, ray, 360., 2.5);
        return mix(base, texture2D(tDiffuse, hit.xy).rgb * vec3(.88, .93, .91), hit.z);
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
        float ao = min(0.52, obscurance * (2.6 / 16.0)) * aoStrength;
        vec3 world = (cameraWorld * vec4(p, 1.)).xyz;
        if (inside(world, glassMin, glassMax)) {
          color.rgb = glassReflection(p, color.rgb);
        } else if (inside(world, floorMin, floorMax)) {
          vec2 room = vec2(world.x / (floorMin.x + floorMax.x), 1. - world.z / (floorMin.z + floorMax.z));
          color.rgb = floorReflection(p, color.rgb, room, cm);
        } else if (inside(world, mirrorMin, mirrorMax)) {
          color.rgb = mirrorReflection(p, world, color.rgb);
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

const NOWHERE = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());

/** Points the pass at the reflective surfaces of the arena on screen. */
export function syncRoomReflections(pass: ShaderPass, arena: IArenaScene3D) {
  const { uniforms } = pass;
  const { floor, mirrors } = arena.reflections ?? {};
  for (const [name, box] of [['glass', arena.glassTop], ['floor', floor?.box], ['mirror', mirrors?.box]] as const) {
    // A switch between two HDR arenas reuses the pass, so absent surfaces are cleared.
    uniforms[name + 'Min'].value.copy((box ?? NOWHERE).min);
    uniforms[name + 'Max'].value.copy((box ?? NOWHERE).max);
  }
  uniforms.glassReflect.value = arena.glassReflectivity ?? 1;
  if (mirrors) uniforms.mirrorShelf.value.copy(mirrors.shelf);
  uniforms.floorFilm.value = floor?.film ?? null;
  uniforms.aoStrength.value = arena.aoStrength ?? 1;
}
