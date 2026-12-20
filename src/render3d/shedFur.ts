import * as THREE from 'three';
import { getJumpableSurfaceAt } from '../arena';
import type { MeleeImpact } from '../engine';
import { BREEDS } from '../render/cat';
import { mulberry32 } from '../render/view';
import type { ArenaMap, Vec2 } from '../types';
import { GROUND_FUR_FADE_SECONDS, groundFurSeconds } from './prefs';
import { getArenaSurfaceY } from './sceneBase3d';

const CAPACITY = 192;

// A loose 3D knot of down, with longer, more widely curled guard hairs.
// Store paired vertices on each centreline. The shader gives them a soft,
// camera-facing width even when a single fibre is smaller than a pixel.
function makeLockGeometry(): THREE.BufferGeometry {
  const random = mulberry32(371);
  const signed = () => random() * 2 - 1;
  const positions: number[] = [];
  const tangents: number[] = [];
  const fibres: number[] = [];
  const indices: number[] = [];
  const steps = 8;
  const p = new THREE.Vector3();
  const tangent = new THREE.Vector3();
  for (let i = 0; i < 72; i++) {
    const stray = i % 4 === 0;
    const length = (stray ? 0.78 : 0.42) + random() * 0.38;
    const radius = stray ? 0.54 : 0.26;
    const x = signed() * radius * 0.5;
    const y = signed() * 0.14;
    const z = signed() * radius * 0.5;
    const curve = new THREE.CubicBezierCurve3(
      new THREE.Vector3(x + signed() * radius, y - length / 2, z + signed() * radius),
      new THREE.Vector3(x - 0.18, y + signed() * 0.18, z + signed() * radius),
      new THREE.Vector3(x + 0.18, y + signed() * 0.18, z + signed() * radius),
      new THREE.Vector3(x + signed() * radius, y + length / 2, z + signed() * radius)
    );
    const shade = random();
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      curve.getPoint(t, p);
      curve.getTangent(t, tangent);
      const k = positions.length / 3;
      for (const side of [-1, 1]) {
        positions.push(p.x, p.y, p.z);
        tangents.push(tangent.x, tangent.y, tangent.z);
        fibres.push(side, t, shade);
      }
      if (j < steps) indices.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('axis', new THREE.Float32BufferAttribute(tangents, 3));
  geometry.setAttribute('fibre', new THREE.Float32BufferAttribute(fibres, 3));
  return geometry;
}

function makeFurMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    uniforms: { viewport: { value: new THREE.Vector4() } },
    vertexShader: /* glsl */ `
      attribute vec3 axis, fibre;
      attribute vec4 tint;
      attribute vec2 bend;
      uniform vec4 viewport;
      varying vec4 vTint;
      varying float vSide;
      void main() {
        // Air bends the loose ends more than the dense centre. Follow the
        // derivative of that bend so the ribbon stays normal to the hair.
        vec3 p = position;
        vec3 dir = axis;
        vec2 curl = bend * (0.55 + fibre.z);
        p.xz += curl * p.y * p.y;
        dir.xz += 2.0 * curl * p.y * dir.y;
        mat4 mv = modelViewMatrix * instanceMatrix;
        vec4 centre = mv * vec4(p, 1.);
        vec3 strand = normalize(mat3(mv) * dir);
        vec2 normal2D = normalize(vec2(-strand.y, strand.x) + 1e-5);
        float pixel = -2. * centre.z / (projectionMatrix[1][1] * viewport.w);
        float width = 0.035 * length(mv[0].xyz);
        float radius = max(width, 0.92 * pixel);
        centre.xy += normal2D * fibre.x * radius;
        gl_Position = projectionMatrix * centre;
        float taper = smoothstep(0., 0.31, min(fibre.y, 1. - fibre.y));
        float sheen = 1. - abs(dot(strand, vec3(-0.5, 0.8, 0.33)));
        vec3 rgb = tint.rgb * (0.65 + fibre.z * 0.65) + 0.045 * sheen * sheen;
        vTint = vec4(rgb, tint.a * taper * 0.38 * width / radius);
        vSide = fibre.x;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vTint;
      varying float vSide;
      void main() {
        gl_FragColor = vec4(vTint.rgb, vTint.a * (1. - smoothstep(0., 1., abs(vSide))));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

interface Lock {
  pos: Vec2;
  height: number;
  landing: number;
  vx: number;
  vy: number;
  lift: number;
  angle: number;
  spin: number;
  size: number;
  width: number;
  color: THREE.Color;
  airAge: number;
  groundAge: number;
  fine: boolean;
  life: number;
  phase: number;
  drag: number;
}

/** World-space locks and stray hairs, drawn together in one transparent pass. */
export class ShedFur3D {
  private readonly locks: Lock[] = [];
  private readonly rgba = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly dummy = new THREE.Object3D();
  private readonly bend = new THREE.InstancedBufferAttribute(new Float32Array(CAPACITY * 2), 2);
  readonly mesh = new THREE.InstancedMesh(makeLockGeometry(), makeFurMaterial(), CAPACITY);

  constructor() {
    this.mesh.geometry.setAttribute('tint', this.rgba);
    this.mesh.geometry.setAttribute('bend', this.bend);
    this.mesh.onBeforeRender = renderer => {
      renderer.getCurrentViewport(this.mesh.material.uniforms.viewport.value);
    };
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  burst(hit: MeleeImpact, side: -1 | 1): void {
    const { nx, ny, pos, z } = hit;
    const coat = BREEDS[hit.breed];
    const random = mulberry32((hit.time * 10000) ^ (pos.x * 31) ^ (pos.y * 137));
    const palette = [
      coat.furLight, coat.furMid, coat.furDark, coat.belly, coat.point ?? coat.stripe ?? coat.furDark,
    ];
    const count = 16 + Math.round(coat.fluff * 13);
    for (let i = 0; i < count; i++) {
      // One comically buoyant lock outlasts the spray of fine hairs.
      const puff = i === 0;
      const fine = !puff && i % 2 === 0;
      const length = puff ? 23 : fine ? 10 + random() * 9 : 11 + random() * 9;
      const size = length * (0.9 + coat.fluff * 0.42);
      const along = random() * 530 - 110;
      // Spread across the whole rake even on short-haired cats.
      const across = (puff ? 370 : ((i - random()) / (count - 1)) * 825 - 330) * side;
      if (this.locks.length >= CAPACITY) this.locks.shift();
      this.locks.push({
        pos: {
          x: pos.x + (random() - 0.5) * 22,
          y: pos.y + (random() - 0.5) * 22,
        },
        height: z + (random() - 0.3) * 20,
        landing: 0,
        vx: nx * along + ny * across,
        vy: ny * along - nx * across,
        lift: puff ? 445 : 135 + random() * 280,
        angle: random() * Math.PI * 2,
        spin: (random() - 0.5) * 15,
        size,
        width: size * (puff ? 1.25 : fine ? 0.45 : 0.78 + random() * 0.48),
        color: new THREE.Color(palette[i % palette.length]),
        airAge: 0,
        groundAge: 0,
        fine,
        life: puff ? 1.9 : (fine ? 0.48 : 0.9) + random() * 0.52,
        phase: random() * Math.PI * 2,
        drag: puff ? 5.6 : 3.9 + random() * 2.2,
      });
    }
  }

  private drift(f: Lock, arena: ArenaMap, dt: number): void {
    // Integrate linear air drag towards a fluttering crosswind and terminal fall speed.
    const drift = f.phase + f.airAge * (f.drag + 1.5);
    const airX = 39 * Math.sin(drift);
    const airY = 26 * Math.cos(drift * 0.72);
    const fall = 310 / f.drag;
    const decay = Math.exp(-dt * f.drag);
    const travel = (1 - decay) / f.drag;
    f.pos.x += airX * dt + (f.vx - airX) * travel;
    f.pos.y += airY * dt + (f.vy - airY) * travel;
    f.vx = airX + (f.vx - airX) * decay;
    f.vy = airY + (f.vy - airY) * decay;
    f.angle += f.spin * dt;
    f.spin *= Math.exp(-dt * 2.4);

    const prevHeight = f.height;
    f.height += (f.lift + fall) * travel - fall * dt;
    f.lift = (f.lift + fall) * decay - fall;
    if (f.lift >= 0) return;
    const floor = getArenaSurfaceY(arena, f.pos.x, f.pos.y);
    const top = getJumpableSurfaceAt(arena, f.pos, 0, prevHeight);
    // A lock that drifted under a table should settle on the floor below it.
    const ground = top <= prevHeight ? Math.max(floor, top) : floor;
    f.landing = 1 - THREE.MathUtils.smoothstep(f.height - ground, 1, f.size * 0.68);
    if (f.landing === 1) f.height = ground + 1;
  }

  update(arena: ArenaMap, dt: number): void {
    let n = 0;
    for (let i = this.locks.length - 1; i >= 0; i--) {
      const f = this.locks[i];
      // Freeze the pose on contact. Only substantial locks collect on dry surfaces.
      if (f.landing < 1) {
        f.airAge += dt;
        this.drift(f, arena, dt);
      } else {
        f.groundAge += dt;
      }
      const fade = f.fine || arena.waterpark
        ? THREE.MathUtils.smoothstep(f.life - f.airAge - f.groundAge, 0, 0.32)
        : 1 - THREE.MathUtils.smoothstep(f.groundAge - groundFurSeconds, 0, GROUND_FUR_FADE_SECONDS);
      if (fade <= 0) {
        this.locks.splice(i, 1);
        continue;
      }

      const phase = f.phase + f.airAge * (f.drag + 1.5);
      const flutter = Math.sin(phase);
      const flight = 1 - f.landing;
      // Compressed on impact, the down opens out as it loses speed.
      const loft = 0.57 + 0.43 * (1 - Math.exp(-f.airAge * 9));
      this.dummy.position.set(f.pos.x, f.height, f.pos.y);
      this.dummy.rotation.set(
        -Math.PI / 2 + flight * (Math.PI / 4 + 0.25 * Math.cos(phase)),
        flight * flutter * 0.65, f.angle + flight * 0.42 * flutter, 'XZY'
      );
      this.dummy.scale.set(f.width * loft, f.size, f.width * loft * (0.12 + 0.88 * flight));
      this.bend.setXY(n, 0.83 * Math.sin(phase - 0.8), 0.72 * Math.cos(phase * 1.2));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(n, this.dummy.matrix);
      this.rgba.setXYZW(n++, f.color.r, f.color.g, f.color.b, fade);
    }
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.rgba.needsUpdate = true;
      this.bend.needsUpdate = true;
    }
  }

  clear(): void {
    this.locks.length = this.mesh.count = 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
  }
}
