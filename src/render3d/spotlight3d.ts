import * as THREE from 'three';
import { GameEngine } from '../engine';
import { charmBeats } from '../skills';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Hana's Spotlight Charm visuals, following her around:
 *
 * - A soft volumetric light beam dropping from far above onto her, with drifting dust specks.
 * - A warm light pool on the floor under her, and the pink sparkly rim of the stage: that rim is
 *   exactly the charm radius, so everyone can see where not to stand.
 *
 * One beam + one stage per cat (pooled; hidden while not casting).
 */

const BEAM_HEIGHT = 420;

function createBeamMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uAlpha;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      void main() {
        // Soft edges: brightest where we look through the middle of the cone
        float facing = abs(dot(vN, vView));
        float body = pow(facing, 1.6);
        // Fade toward the top (uv.y = 1 at the top of the cylinder) and right at the floor
        float h = vUv.y;
        float vertical = (1.0 - smoothstep(0.35, 1.0, h)) * smoothstep(0.0, 0.05, h);
        // Drifting dust specks in the light
        vec2 g = vec2(vUv.x * 40.0, h * 26.0 - uTime * 0.6);
        vec2 cell = floor(g);
        float r = hash(cell);
        float speck = step(0.93, r) * smoothstep(0.35, 0.0, length(fract(g) - 0.5));
        float a = (body * 0.4 + speck * 0.6 * body) * vertical * uAlpha;
        vec3 col = mix(vec3(1.0, 0.93, 0.78), vec3(1.0, 0.82, 0.9), h);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
}

function createStageMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      /** Light pool radius as a fraction of the stage radius */
      uPool: { value: 0.42 },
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
      uniform float uAlpha;
      uniform float uPool;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);
        // Warm light pool right under her
        float pool = (1.0 - smoothstep(uPool * 0.55, uPool, d)) * 0.38;
        // Faint pink stage floor out to the rim
        float stage = (1.0 - smoothstep(0.85, 1.0, d)) * 0.07;
        // Rim: a solid line plus marching dots (rotating) so the edge reads clearly
        float rim = smoothstep(0.025, 0.0, abs(d - 0.965));
        float dots = smoothstep(0.035, 0.0, abs(d - 0.92))
          * step(0.55, fract(ang / 6.2831853 * 28.0 - uTime * 0.35));
        // Twinkling sparkles riding the rim
        float tw = pow(max(0.0, sin(ang * 9.0 + uTime * 2.0)), 18.0) * smoothstep(0.06, 0.0, abs(d - 0.965));
        vec3 warm = vec3(1.0, 0.95, 0.8);
        vec3 pink = vec3(1.0, 0.45, 0.72);
        vec3 col = mix(pink, warm, clamp(pool * 2.5 + tw, 0.0, 1.0));
        float a = (pool + stage + rim * 0.75 + dots * 0.55 + tw * 0.9) * uAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

interface SpotRig {
  beam: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  stage: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
}

export class Spotlight3D {
  public readonly root = new THREE.Group();
  private readonly beamGeo: THREE.CylinderGeometry;
  private readonly stageGeo: THREE.PlaneGeometry;
  private readonly rigs: SpotRig[] = [];

  constructor() {
    this.root.name = 'spotlight-charm';
    // Unit cone: narrow at the top (y = 1), wide at the floor (y = 0)
    this.beamGeo = new THREE.CylinderGeometry(0.16, 1, 1, 40, 1, true);
    this.beamGeo.translate(0, 0.5, 0);
    this.stageGeo = new THREE.PlaneGeometry(2, 2);
    this.stageGeo.rotateX(-Math.PI / 2);
  }

  private rigFor(i: number): SpotRig {
    while (this.rigs.length <= i) {
      const beam = new THREE.Mesh(this.beamGeo, createBeamMaterial());
      const stage = new THREE.Mesh(this.stageGeo, createStageMaterial());
      for (const m of [beam, stage]) {
        m.visible = false;
        m.frustumCulled = false;
        this.root.add(m);
      }
      beam.renderOrder = 6;
      stage.renderOrder = 3;
      this.rigs.push({ beam, stage });
    }
    return this.rigs[i];
  }

  public update(engine: GameEngine, time: number): void {
    const radius = Math.max(20, engine.config.charmRadius);
    engine.players.forEach((p, i) => {
      const rig = this.rigFor(i);
      const active = p.skillActive === 'spotlight-charm' && p.hp > 0;
      const b = charmBeats(active ? p.skillTimer : -1, p.skillDuration);
      if (!active || b.light <= 0.001) {
        rig.beam.visible = false;
        rig.stage.visible = false;
        return;
      }
      const floorY = Math.max(p.z, getArenaSurfaceY(engine.arena.id, p.pos.x, p.pos.y));
      // The light "drops" in: the beam slides down from the ceiling over the first moment
      const drop = Math.min(1, p.skillTimer / 0.12);
      rig.beam.visible = true;
      rig.beam.position.set(p.pos.x, floorY + (1 - drop) * BEAM_HEIGHT * 0.6, p.pos.y);
      rig.beam.scale.set(radius * 0.42, BEAM_HEIGHT, radius * 0.42);
      rig.beam.material.uniforms.uTime.value = time;
      rig.beam.material.uniforms.uAlpha.value = b.light;

      // The stage rim only appears once it's live (during the intro just the light pool)
      const live = b.live ? 1 : 0.35;
      rig.stage.visible = true;
      rig.stage.position.set(p.pos.x, floorY + 1.4, p.pos.y);
      rig.stage.scale.setScalar(radius);
      rig.stage.material.uniforms.uTime.value = time;
      rig.stage.material.uniforms.uAlpha.value = b.light * live;
    });
  }

  public dispose(): void {
    this.beamGeo.dispose();
    this.stageGeo.dispose();
    for (const r of this.rigs) {
      r.beam.material.dispose();
      r.stage.material.dispose();
    }
  }
}
