import * as THREE from 'three';
import { GameEngine } from '../engine';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Pico's Zoomies Yowl ("老吴老吴") 3D VFX:
 * - Beat 1 ("老吴~"): a crisp golden-amber vocal ripple ring expanding around Pico.
 * - Beat 2 ("老吴——!!"): a blazing 360° fiery team-rally shockwave with jagged sonic arcs,
 *   warm golden floor flash, and a rising vertical halo ring around Pico as Zoomies Fury ignites!
 */

const MAX_WAVES = 10;

function createYowlFloorMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uAlpha: { value: 1 },
      uRally: { value: 0 },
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
      uniform float uProgress;
      uniform float uAlpha;
      uniform float uRally;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0 || d < 0.06) discard;
        float ang = atan(p.y, p.x);

        // Wobbly feline yowl vibrato ripples around the 360° ring
        float vib = 0.022 * sin(ang * 14.0 + uTime * 26.0) + 0.012 * sin(ang * 27.0 - uTime * 19.0);
        float front = 0.14 + 0.84 * uProgress;

        float ring1 = smoothstep(0.065, 0.0, abs(d - front + vib));
        float ring2 = smoothstep(0.05, 0.0, abs(d - (front - 0.17) + vib * 0.8)) * step(0.22, front) * 0.72;
        float ring3 = smoothstep(0.045, 0.0, abs(d - (front - 0.34) - vib * 0.6)) * step(0.4, front) * 0.5 * uRally;

        // Radial fiery rays on the big team-rally burst
        float rays = pow(max(0.0, 0.5 + 0.5 * sin(ang * 18.0 + uTime * 10.0)), 3.0)
          * step(d, front) * (1.0 - d) * 0.45 * uRally;

        // Warm core glow right at the outburst
        float glow = (1.0 - uProgress) * (1.0 - d) * (0.28 + 0.32 * uRally);

        vec3 orange = vec3(1.0, 0.46, 0.08);
        vec3 gold = vec3(1.0, 0.84, 0.28);
        vec3 cream = vec3(1.0, 0.97, 0.84);
        float intensity = max(max(ring1, ring2), max(ring3, rays));
        vec3 col = mix(orange, gold, clamp(intensity * 0.75 + uRally * 0.25, 0.0, 1.0));
        col = mix(col, cream, clamp(ring1 * 0.75, 0.0, 1.0));

        float a = clamp(intensity * 0.92 + glow, 0.0, 1.0) * uAlpha;
        a *= 1.0 - smoothstep(0.86, 1.0, d);
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

export class ZoomiesYowl3D {
  public readonly root = new THREE.Group();
  private readonly floorGeo: THREE.PlaneGeometry;
  private readonly haloGeo: THREE.TorusGeometry;
  private readonly floorMeshes: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = [];
  private readonly haloMeshes: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>[] = [];

  constructor() {
    this.root.name = 'zoomies-yowl';
    this.floorGeo = new THREE.PlaneGeometry(2, 2);
    this.floorGeo.rotateX(-Math.PI / 2);
    this.haloGeo = new THREE.TorusGeometry(1, 0.065, 10, 40);
    this.haloGeo.rotateX(Math.PI / 2);

    for (let i = 0; i < MAX_WAVES; i++) {
      const floor = new THREE.Mesh(this.floorGeo, createYowlFloorMaterial());
      floor.visible = false;
      floor.frustumCulled = false;
      floor.renderOrder = 3;
      this.root.add(floor);
      this.floorMeshes.push(floor);

      const halo = new THREE.Mesh(
        this.haloGeo,
        new THREE.MeshBasicMaterial({
          color: '#ffbe3d',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      halo.visible = false;
      halo.frustumCulled = false;
      halo.renderOrder = 4;
      this.root.add(halo);
      this.haloMeshes.push(halo);
    }
  }

  public update(engine: GameEngine, time: number): void {
    const waves = engine.yowlWaves.slice(-MAX_WAVES);
    for (let i = 0; i < MAX_WAVES; i++) {
      const w = waves[i];
      const floor = this.floorMeshes[i];
      const halo = this.haloMeshes[i];
      if (!w) {
        floor.visible = false;
        halo.visible = false;
        continue;
      }
      const u = Math.min(1, w.timer / Math.max(0.01, w.duration));
      const ease = 1 - Math.pow(1 - u, 2.3);
      const fade = 1 - Math.pow(u, 1.5);
      const surfY = Math.max(w.z, getArenaSurfaceY(engine.arena.id, w.pos.x, w.pos.y));

      floor.visible = true;
      floor.position.set(w.pos.x, surfY + 1.4, w.pos.y);
      floor.scale.setScalar(w.radius);
      const uni = floor.material.uniforms;
      uni.uTime.value = time;
      uni.uProgress.value = ease;
      uni.uAlpha.value = fade;
      uni.uRally.value = w.rally ? 1 : 0;

      // Rising 3D vocal shockwave halo ring starting around Pico's head height and expanding up
      halo.visible = true;
      const haloR = (w.rally ? 26 : 18) + ease * (w.rally ? 118 : 68);
      halo.position.set(w.pos.x, surfY + 26 + ease * (w.rally ? 42 : 22), w.pos.y);
      halo.scale.set(haloR, haloR * 0.85, haloR);
      halo.material.color.set(w.rally ? '#ff8c1a' : '#ffd166');
      halo.material.opacity = fade * (w.rally ? 0.78 : 0.55);
    }
  }

  public dispose(): void {
    this.floorGeo.dispose();
    this.haloGeo.dispose();
    for (const m of this.floorMeshes) m.material.dispose();
    for (const m of this.haloMeshes) m.material.dispose();
  }
}
