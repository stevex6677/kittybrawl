import * as THREE from 'three';
import { GameEngine } from '../engine';
import { SCRATCHER_RAMPAGE } from '../skills';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Mocha's finale ground slam: a floor shockwave where the scratcher hits.
 *
 * - A bright impact flash and a jagged crack star at the center (cartoon floor cracks).
 * - A thick dusty ring rolling out to the full slam radius, with a thinner echo ring behind it.
 *
 * At most two exist at once (one per cat), so it's two pooled meshes.
 */

const MAX_WAVES = 10;

function createSlamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      /** 0..1 how far the ring has rolled out */
      uWave: { value: 0 },
      uAlpha: { value: 1 },
      uHit: { value: 0 },
      uSeed: { value: 0 },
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
      uniform float uHit;
      uniform float uSeed;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);

        // Rolling dust ring (lumpy), plus a thin echo
        float lump = 0.025 * sin(ang * 9.0 + uSeed * 6.0) + 0.015 * sin(ang * 23.0 - uTime * 6.0);
        float ring = smoothstep(0.1, 0.0, abs(d - uWave + lump)) * (1.0 - uWave * 0.55);
        float echo = smoothstep(0.03, 0.0, abs(d - uWave * 0.62)) * 0.45 * step(0.15, uWave);

        // Crack star: thin jagged spokes out from the impact, fading with distance
        float spokes = 7.0;
        float a = ang + uSeed * 3.0 + 0.08 * sin(d * 30.0 + uSeed * 10.0);
        float spoke = abs(fract(a / 6.2831853 * spokes) - 0.5) * 2.0;
        float crack = smoothstep(0.06 + 0.04 * d, 0.0, (1.0 - spoke) * d * 6.0)
          * smoothstep(0.45, 0.05, d) * step(d, uWave + 0.05);

        // Impact flash right where it hit
        float flash = smoothstep(0.32, 0.0, d) * (1.0 - smoothstep(0.0, 0.35, uWave)) * 0.9;

        vec3 dust = vec3(0.93, 0.86, 0.74);
        vec3 hot = mix(vec3(1.0, 0.82, 0.45), vec3(1.0, 0.6, 0.3), uHit);
        vec3 crackCol = vec3(0.28, 0.17, 0.08);
        vec3 col = dust;
        col = mix(col, hot, clamp(flash * 1.4, 0.0, 1.0));
        float aDust = max(ring * 0.85, echo);
        float aCrack = crack * 0.75;
        col = mix(col, crackCol, aCrack / max(0.001, aCrack + aDust + flash));
        float alpha = max(max(aDust, aCrack), flash) * uAlpha;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

export class RampageSlam3D {
  public readonly root = new THREE.Group();
  private readonly geo: THREE.PlaneGeometry;
  private readonly meshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];

  constructor() {
    this.root.name = 'rampage-slam';
    this.geo = new THREE.PlaneGeometry(2, 2);
    this.geo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_WAVES; i++) {
      const mesh = new THREE.Mesh(this.geo, createSlamMaterial());
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      this.root.add(mesh);
      this.meshes.push(mesh);
    }
  }

  public update(engine: GameEngine, time: number): void {
    const waves = engine.slamWaves.slice(-MAX_WAVES);
    this.meshes.forEach((mesh, i) => {
      const w = waves[i];
      if (!w) {
        mesh.visible = false;
        return;
      }
      const T = SCRATCHER_RAMPAGE.slamWaveTime;
      const u = Math.min(1, w.timer / T);
      const roll = 1 - Math.pow(1 - u, 2.4);
      const fade = 1 - Math.max(0, (w.timer - T * 0.6) / Math.max(0.01, w.duration - T * 0.6));
      const y = Math.max(w.z, getArenaSurfaceY(engine.arena.id, w.pos.x, w.pos.y)) + 1.2;
      mesh.visible = true;
      mesh.position.set(w.pos.x, y, w.pos.y);
      mesh.rotation.set(0, -w.angle, 0);
      mesh.scale.setScalar(w.radius);
      const uni = mesh.material.uniforms;
      uni.uTime.value = time;
      uni.uWave.value = roll;
      uni.uAlpha.value = Math.max(0, fade);
      uni.uHit.value = w.hit ? 1 : 0;
      uni.uSeed.value = (w.id % 97) / 97;
    });
  }

  public dispose(): void {
    this.geo.dispose();
    for (const m of this.meshes) m.material.dispose();
  }
}
