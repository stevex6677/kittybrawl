import * as THREE from 'three';
import { GameEngine } from '../engine';
import { HISSTERIA } from '../skills';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Maodie's Hissteria visuals: a 120-degree sound-wave cone on the floor.
 *
 * - A hot flash fills the whole cone the instant he hisses (so you can see exactly who got caught).
 * - Three jagged "))) " sound arcs sweep out to the edge, followed by a softer echo.
 * - The cone's two edges flicker like a cartoon shout.
 *
 * At most two waves exist at once (one per cat), so it's two pooled meshes.
 */

const MAX_WAVES = 10;

function createWaveMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      /** 0..1 how far the front has swept */
      uWave: { value: 0 },
      /** 0..1 overall fade */
      uAlpha: { value: 1 },
      /** Half-angle of the cone (radians) */
      uHalf: { value: (HISSTERIA.coneDeg / 2) * (Math.PI / 180) },
      /** 1 = it hit someone (hotter colors) */
      uHit: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uWave;
      uniform float uAlpha;
      uniform float uHalf;
      uniform float uHit;
      varying vec2 vUv;
      void main() {
        // Plane is rotated so +X points along the cone's center line
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        float ang = atan(p.y, p.x);
        float inCone = smoothstep(uHalf + 0.04, uHalf - 0.02, abs(ang)) * step(d, 1.0);
        if (inCone < 0.003 || d < 0.08) discard;

        // Jagged, shouty arc fronts (zig-zag along the arc, wobbling over time)
        float zig = 0.018 * sin(ang * 34.0 + uTime * 30.0) + 0.012 * sin(ang * 13.0 - uTime * 17.0);
        float arcs = 0.0;
        for (int i = 0; i < 3; i++) {
          float r = uWave - float(i) * 0.14;
          if (r <= 0.05) continue;
          float w = 0.035 - float(i) * 0.008;
          arcs = max(arcs, smoothstep(w, 0.0, abs(d - r + zig)) * (1.0 - float(i) * 0.25));
        }
        // Soft echo trailing far behind the front
        float echo = smoothstep(0.05, 0.0, abs(d - uWave * 0.55 + zig)) * 0.35 * step(0.2, uWave);

        // Hot flash filling the cone, strongest near the mouth and right after the blast
        float flash = (1.0 - uWave * 0.75) * (0.42 - 0.22 * d) * step(d, max(uWave, 0.15) + 0.04);

        // Flickering cone edges
        float edge = smoothstep(0.03, 0.0, abs(abs(ang) - uHalf) * d) * step(d, uWave + 0.02)
          * (0.55 + 0.45 * sin(uTime * 45.0 + d * 20.0));

        vec3 hot = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.32, 0.18), uHit);
        vec3 white = vec3(1.0, 0.96, 0.86);
        vec3 col = mix(hot, white, clamp(arcs * 0.8 + edge * 0.5, 0.0, 1.0));
        float a = max(max(arcs, echo), max(flash, edge * 0.7)) * inCone * uAlpha;
        // Fade a little toward the far rim
        a *= 1.0 - smoothstep(0.85, 1.0, d) * 0.5;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

export class Hissteria3D {
  public readonly root = new THREE.Group();
  private readonly geo: THREE.PlaneGeometry;
  private readonly meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];

  constructor() {
    this.root.name = 'hissteria';
    this.geo = new THREE.PlaneGeometry(2, 2);
    this.geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_WAVES; i++) {
      const mesh = new THREE.Mesh(this.geo, createWaveMaterial());
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.root.add(mesh);
      this.meshes.push(mesh);
    }
  }

  public update(engine: GameEngine, time: number): void {
    const waves = engine.hissWaves.slice(-MAX_WAVES);
    this.meshes.forEach((mesh, i) => {
      const w = waves[i];
      if (!w) {
        mesh.visible = false;
        return;
      }
      const u = Math.min(1, w.timer / HISSTERIA.waveTime);
      // Fast out of the mouth, easing as it reaches the edge
      const sweep = 1 - Math.pow(1 - u, 2.2);
      const fade = 1 - Math.max(0, (w.timer - HISSTERIA.waveTime) / Math.max(0.01, w.duration - HISSTERIA.waveTime));
      const y = Math.max(w.z, getArenaSurfaceY(engine.arena.id, w.pos.x, w.pos.y)) + 1.2;
      mesh.visible = true;
      mesh.position.set(w.pos.x, y, w.pos.y);
      // Floor y maps to world +Z; turn the plane's +X onto the facing direction
      mesh.rotation.set(0, -w.angle, 0);
      mesh.scale.setScalar(w.radius);
      const uni = mesh.material.uniforms;
      uni.uTime.value = time;
      uni.uWave.value = sweep;
      uni.uAlpha.value = fade;
      uni.uHit.value = w.hit ? 1 : 0;
    });
  }

  public dispose(): void {
    this.geo.dispose();
    for (const m of this.meshes) m.material.dispose();
  }
}
