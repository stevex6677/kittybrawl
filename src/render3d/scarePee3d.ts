import * as THREE from 'three';
import { GameEngine } from '../engine';
import { peePuddleSize, SCARE_PEE } from '../skills';
import { ArenaMap, PeePuddle, PlayerState } from '../types';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Maki's Scaredy Pee visuals.
 *
 * - Aura: a jittery pale-yellow "nervous" ring under Maki and sweat drops flicking off his head.
 * - Every scare: a wobbly yellow stream arcs out behind him (it stretches if he gets knocked
 *   away mid-pee), splashing where it lands.
 * - Puddles: glossy amber blobs with ripples while they fill, shimmering caustics, little popping
 *   bubbles and a pulsing rim (the danger zone). They shrink and fade as they dry.
 *
 * Everything is instanced; the whole effect is five draw calls at most.
 */

const MAX_PUDDLES = 128;
const STREAM_SEGMENTS = 22;
const MAX_STREAMS = 10;
const SPLASHES_PER_STREAM = 7;
const MAX_SWEAT = 48;
/** Where the stream leaves Maki: this far behind his center, this high */
const REAR_BACK = 27;
const REAR_UP = 12;

/** Radius of the puddle's visible edge in quad space (the shader's blob edge sits near 0.8) */
const PUDDLE_EDGE = 0.82;

function createDecalMaterial(mode: 'puddle' | 'aura'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    defines: mode === 'puddle' ? { PUDDLE: 1 } : { AURA: 1 },
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      attribute float aFresh;
      attribute float aSeed;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vFresh;
      varying float vSeed;
      void main() {
        vUv = uv;
        vAlpha = aAlpha;
        vFresh = aFresh;
        vSeed = aSeed;
        vec4 p = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          p = instanceMatrix * p;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vFresh;
      varying float vSeed;

      float hash(float n) { return fract(sin(n) * 43758.5453); }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        float ang = atan(p.y, p.x);
        float s = vSeed * 40.0;
        #ifdef PUDDLE
          // Wobbly liquid edge that slowly breathes
          float r = 0.8 + 0.06 * sin(ang * 3.0 + s) + 0.035 * sin(ang * 5.0 + s * 1.3)
            + 0.02 * sin(ang * 9.0 + uTime * 1.4 + s) + 0.012 * sin(ang * 17.0 - uTime * 2.1);
          float body = smoothstep(r, r - 0.045, d);
          // Satellite droplets from the splash
          for (int i = 0; i < 3; i++) {
            float a = s * 0.7 + float(i) * 2.2;
            vec2 c = vec2(cos(a), sin(a)) * (r + 0.07 + 0.05 * hash(s + float(i)));
            body = max(body, smoothstep(0.06, 0.035, length(p - c)));
          }
          if (body < 0.003) discard;

          vec3 deep = vec3(0.86, 0.6, 0.08);
          vec3 mid = vec3(0.98, 0.8, 0.18);
          vec3 lite = vec3(1.0, 0.94, 0.55);
          vec3 col = mix(mid, lite, smoothstep(r, 0.0, d) * 0.55);
          // Darker meniscus rim
          float rim = smoothstep(r - 0.16, r - 0.02, d);
          col = mix(col, deep, rim * 0.7);

          // Caustic shimmer
          float caus = sin(p.x * 9.0 + uTime * 1.9 + s) * sin(p.y * 11.0 - uTime * 1.6 + s * 0.5);
          col += vec3(0.08, 0.07, 0.02) * caus;

          // Ripples spreading out while the stream is still filling it, plus a slow idle one
          float rip = sin(d * 26.0 - uTime * 9.0) * exp(-d * 1.4) * vFresh;
          rip += sin(d * 14.0 - uTime * 2.2 + s) * 0.25;
          col += vec3(0.16, 0.14, 0.05) * max(rip, 0.0) * (1.0 - rim);

          // Glossy highlight (light comes from the top-left of the room)
          vec2 hp = p - vec2(-0.28, -0.32);
          float hl = smoothstep(0.32, 0.0, length(hp * vec2(1.0, 1.7)));
          col += vec3(0.45) * hl;

          // Little bubbles popping now and then
          float bub = 0.0;
          for (int i = 0; i < 5; i++) {
            float fi = float(i);
            float ph = fract(uTime * (0.35 + 0.15 * hash(s + fi * 3.1)) + hash(s + fi));
            float cycle = floor(uTime * (0.35 + 0.15 * hash(s + fi * 3.1)) + hash(s + fi));
            float ba = hash(s + fi * 7.3 + cycle) * 6.283;
            float br = sqrt(hash(s + fi * 1.7 + cycle * 1.3)) * r * 0.65;
            vec2 bc = vec2(cos(ba), sin(ba)) * br;
            float rad = 0.015 + 0.045 * ph;
            bub = max(bub, smoothstep(0.014, 0.0, abs(length(p - bc) - rad)) * (1.0 - ph * ph));
          }
          col = mix(col, vec3(1.0, 0.98, 0.85), bub * 0.8);

          // Danger rim: a soft pulsing glow right at the edge, so the damage zone reads
          float edge = smoothstep(0.07, 0.0, abs(d - (r - 0.02)));
          float pulse = 0.55 + 0.45 * sin(uTime * 5.0 + s);
          col = mix(col, vec3(0.75, 0.95, 0.25), edge * 0.45 * pulse);

          float a = body * (0.74 + 0.16 * hl) * vAlpha;
          gl_FragColor = vec4(col, a);
        #else
          // Nervous aura: jittery dashed ring + faint inner glow, trembling all the time
          float jit = 0.025 * sin(ang * 7.0 + uTime * 23.0) + 0.018 * sin(ang * 13.0 - uTime * 31.0);
          float rr = 0.86 + jit;
          float ring = smoothstep(0.07, 0.0, abs(d - rr));
          float dash = step(0.35, fract(ang * 2.2 + uTime * 0.9));
          ring *= 0.55 + 0.45 * dash;
          float inner = smoothstep(rr, 0.0, d) * 0.14;
          // A second, smaller wobbly ring shivering out of phase
          float r2 = 0.62 + 0.03 * sin(ang * 5.0 - uTime * 27.0);
          float ring2 = smoothstep(0.035, 0.0, abs(d - r2)) * 0.45;
          vec3 col = mix(vec3(1.0, 0.93, 0.5), vec3(0.7, 0.92, 1.0), ring2 / max(0.001, ring + ring2 + inner));
          float a = max(max(ring, ring2), inner) * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        #endif
      }
    `,
  });
}

/** A teardrop (point up, radius ~1) for sweat drops. */
function buildDropGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 10, 8);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Pinch the top into a point
    const pinch = y > 0 ? 1 - 0.85 * Math.pow(y, 1.5) : 1;
    pos.setXYZ(i, pos.getX(i) * pinch, y > 0 ? y * 1.6 : y, pos.getZ(i) * pinch);
  }
  g.computeVertexNormals();
  return g;
}

interface SweatDrop {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
}

export class ScarePee3D {
  public readonly root = new THREE.Group();

  private readonly decalGeo: THREE.PlaneGeometry;
  private readonly puddleMat: THREE.ShaderMaterial;
  private readonly puddles: THREE.InstancedMesh;
  private readonly pAlpha: THREE.InstancedBufferAttribute;
  private readonly pFresh: THREE.InstancedBufferAttribute;
  private readonly pSeed: THREE.InstancedBufferAttribute;
  private readonly auraMat: THREE.ShaderMaterial;
  private readonly auras: THREE.InstancedMesh;
  private readonly aAlpha: THREE.InstancedBufferAttribute;
  private readonly aSeed: THREE.InstancedBufferAttribute;

  private readonly beadGeo: THREE.SphereGeometry;
  private readonly peeMat: THREE.MeshStandardMaterial;
  private readonly stream: THREE.InstancedMesh;
  private readonly dropGeo: THREE.BufferGeometry;
  private readonly sweatMat: THREE.MeshStandardMaterial;
  private readonly sweat: THREE.InstancedMesh;

  private sweatDrops: SweatDrop[] = [];
  private sweatTimer: number[] = Array.from({ length: 10 }, () => 0);
  private lastPeeCount: number[] = Array.from({ length: 10 }, () => 0);
  private arena!: ArenaMap;

  private readonly dummy = new THREE.Object3D();
  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vC = new THREE.Vector3();
  private readonly vT = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor() {
    this.root.name = 'scare-pee';

    this.decalGeo = new THREE.PlaneGeometry(2, 2);
    this.decalGeo.rotateX(-Math.PI / 2);

    this.puddleMat = createDecalMaterial('puddle');
    this.puddles = new THREE.InstancedMesh(this.decalGeo.clone(), this.puddleMat, MAX_PUDDLES);
    this.pAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUDDLES), 1);
    this.pFresh = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUDDLES), 1);
    this.pSeed = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PUDDLES), 1);
    this.puddles.geometry.setAttribute('aAlpha', this.pAlpha);
    this.puddles.geometry.setAttribute('aFresh', this.pFresh);
    this.puddles.geometry.setAttribute('aSeed', this.pSeed);
    this.puddles.frustumCulled = false;
    this.puddles.count = 0;
    this.puddles.renderOrder = 1;
    this.root.add(this.puddles);

    this.auraMat = createDecalMaterial('aura');
    this.auras = new THREE.InstancedMesh(this.decalGeo.clone(), this.auraMat, 10);
    this.aAlpha = new THREE.InstancedBufferAttribute(new Float32Array(10), 1);
    this.aSeed = new THREE.InstancedBufferAttribute(new Float32Array(10), 1);
    this.auras.geometry.setAttribute('aAlpha', this.aAlpha);
    this.auras.geometry.setAttribute('aFresh', new THREE.InstancedBufferAttribute(new Float32Array(10), 1));
    this.auras.geometry.setAttribute('aSeed', this.aSeed);
    this.auras.frustumCulled = false;
    this.auras.count = 0;
    this.auras.renderOrder = 2;
    this.root.add(this.auras);

    this.beadGeo = new THREE.SphereGeometry(1, 8, 6);
    this.peeMat = new THREE.MeshStandardMaterial({
      color: '#ffd23f',
      emissive: '#8a6400',
      emissiveIntensity: 0.35,
      roughness: 0.12,
      metalness: 0,
      transparent: true,
      opacity: 0.88,
    });
    this.stream = new THREE.InstancedMesh(
      this.beadGeo,
      this.peeMat,
      MAX_STREAMS * (STREAM_SEGMENTS + SPLASHES_PER_STREAM)
    );
    this.stream.frustumCulled = false;
    this.stream.count = 0;
    this.root.add(this.stream);

    this.dropGeo = buildDropGeometry();
    this.sweatMat = new THREE.MeshStandardMaterial({
      color: '#a9e6ff',
      emissive: '#2a6f9a',
      emissiveIntensity: 0.35,
      roughness: 0.1,
      transparent: true,
      opacity: 0.92,
    });
    this.sweat = new THREE.InstancedMesh(this.dropGeo, this.sweatMat, MAX_SWEAT);
    this.sweat.frustumCulled = false;
    this.sweat.count = 0;
    this.root.add(this.sweat);
  }

  public clearTransient(engine: GameEngine): void {
    this.sweatDrops = [];
    this.sweatTimer = Array.from({ length: 10 }, () => 0);
    this.lastPeeCount = Array.from({ length: 10 }, (_, i) => engine.players[i]?.peeCount ?? 0);
  }

  private surfaceY(x: number, y: number, z: number): number {
    return Math.max(z, getArenaSurfaceY(this.arena, x, y));
  }

  public update(engine: GameEngine, simDt: number, time: number): void {
    this.arena = engine.arena;
    this.puddleMat.uniforms.uTime.value = time;
    this.auraMat.uniforms.uTime.value = time;

    this.updatePuddles(engine);
    this.updateAuras(engine, time);
    this.updateStreams(engine, time);
    this.updateSweat(engine, simDt);
  }

  private updatePuddles(engine: GameEngine): void {
    let n = 0;
    for (const pd of engine.peePuddles) {
      if (n >= MAX_PUDDLES) break;
      const size = peePuddleSize(pd.timer, pd.duration);
      if (size <= 0.001) continue;
      // Older puddles sit a hair lower so overlapping ones don't z-fight
      const y = this.surfaceY(pd.pos.x, pd.pos.y, pd.z) + 0.5 + (n % 8) * 0.03;
      this.dummy.position.set(pd.pos.x, y, pd.pos.y);
      this.dummy.quaternion.setFromAxisAngle(this.up, pd.seed * Math.PI * 2);
      this.dummy.scale.setScalar((pd.radius * size) / PUDDLE_EDGE);
      this.dummy.updateMatrix();
      this.puddles.setMatrixAt(n, this.dummy.matrix);
      const dryLeft = pd.duration - pd.timer;
      this.pAlpha.setX(n, Math.min(1, dryLeft / (SCARE_PEE.dryTime * 0.8)));
      const fresh = pd.timer < SCARE_PEE.streamEnd ? 1 : Math.max(0, 1 - (pd.timer - SCARE_PEE.streamEnd) / 0.8);
      this.pFresh.setX(n, fresh);
      this.pSeed.setX(n, pd.seed);
      n++;
    }
    this.puddles.count = n;
    this.puddles.instanceMatrix.needsUpdate = true;
    this.pAlpha.needsUpdate = true;
    this.pFresh.needsUpdate = true;
    this.pSeed.needsUpdate = true;
  }

  private updateAuras(engine: GameEngine, time: number): void {
    let n = 0;
    for (const p of engine.players) {
      if (p.skillActive !== 'scare-pee' || p.hp <= 0) continue;
      const left = p.skillDuration - p.skillTimer;
      // Pops in with the activation jolt; blinks during the last 3 seconds
      const intro = Math.min(1, p.skillTimer / 0.25);
      const blink = left < 3 ? 0.45 + 0.55 * Math.abs(Math.cos(time * (6 + (3 - left) * 3))) : 1;
      const y = this.surfaceY(p.pos.x, p.pos.y, p.groundZ) + 0.9;
      this.dummy.position.set(p.pos.x, y, p.pos.y);
      this.dummy.quaternion.identity();
      // Shrinks a little and shudders when he's actually peeing
      const peeShrink = p.peeTimer < SCARE_PEE.poseDuration ? 0.88 : 1;
      this.dummy.scale.setScalar((p.radius + 18) * (0.6 + 0.4 * intro) * peeShrink);
      this.dummy.updateMatrix();
      this.auras.setMatrixAt(n, this.dummy.matrix);
      this.aAlpha.setX(n, 0.85 * intro * blink);
      this.aSeed.setX(n, p.id * 0.37);
      n++;
    }
    this.auras.count = n;
    this.auras.instanceMatrix.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
    this.aSeed.needsUpdate = true;
  }

  /** The newest puddle a cat is still filling, if it's mid-stream. */
  private activePuddle(engine: GameEngine, p: PlayerState): PeePuddle | null {
    if (p.peeTimer < SCARE_PEE.streamStart || p.peeTimer > SCARE_PEE.streamEnd) return null;
    let best: PeePuddle | null = null;
    for (const pd of engine.peePuddles) {
      if (pd.ownerId !== p.id || pd.timer > SCARE_PEE.streamEnd + 0.05) continue;
      if (!best || pd.timer < best.timer) best = pd;
    }
    return best;
  }

  private updateStreams(engine: GameEngine, time: number): void {
    let n = 0;
    let streams = 0;
    for (const p of engine.players) {
      if (streams >= MAX_STREAMS || p.hp <= 0) continue;
      const pd = this.activePuddle(engine, p);
      if (!pd) continue;
      streams++;
      const t = p.peeTimer;
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      // From Maki's rear (live position, so the stream stretches if he's knocked away)...
      this.vA.set(
        p.pos.x - fx * REAR_BACK,
        Math.max(p.z, this.surfaceY(p.pos.x, p.pos.y, p.groundZ)) + REAR_UP,
        p.pos.y - fy * REAR_BACK
      );
      // ...in a little fountain arc to a spot inside the puddle behind his rear
      const wander = 6;
      const streamBack = Math.min(38, pd.radius * 0.65);
      const ex = pd.pos.x + Math.sin(time * 7.3 + pd.seed * 10) * wander - fx * streamBack;
      const ez = pd.pos.y + Math.cos(time * 5.9 + pd.seed * 7) * wander - fy * streamBack;
      this.vB.set(ex, this.surfaceY(ex, ez, pd.z) + 0.6, ez);
      const dist = Math.hypot(this.vB.x - this.vA.x, this.vB.z - this.vA.z);
      this.vC.set(
        (this.vA.x + this.vB.x) / 2 - fx * 4,
        Math.max(this.vA.y, this.vB.y) + 7 + dist * 0.18,
        (this.vA.z + this.vB.z) / 2 - fy * 4
      );

      // Strong at first, then it sputters out
      const u0 = (t - SCARE_PEE.streamStart) / (SCARE_PEE.streamEnd - SCARE_PEE.streamStart);
      const strength = Math.min(1, u0 * 8) * (u0 > 0.75 ? Math.max(0.15, 1 - (u0 - 0.75) * 3.4) : 1);
      const sputter = u0 > 0.75 ? 0.5 + 0.5 * Math.sin(time * 40) : 1;
      // The leading edge shoots out over the first few frames
      const reach = Math.min(1, u0 * 6);
      const thick = 3.1 * strength * (0.85 + 0.15 * Math.sin(time * 31));

      for (let i = 0; i < STREAM_SEGMENTS; i++) {
        const flow = (time * 3.2) % 1;
        const u = ((i + flow) / STREAM_SEGMENTS) * reach;
        if (sputter < 0.3 && i % 3 === 0) continue;
        this.bezier(u, this.vT);
        const x = this.vT.x;
        const y = this.vT.y;
        const z = this.vT.z;
        this.bezier(Math.min(1, u + 0.03), this.vT);
        this.vT.set(this.vT.x - x, this.vT.y - y, this.vT.z - z);
        const segLen = (dist + 12) / STREAM_SEGMENTS;
        this.dummy.position.set(x, y, z);
        if (this.vT.lengthSq() > 1e-6) this.dummy.quaternion.setFromUnitVectors(this.up, this.vT.normalize());
        // Beads squeezed along the flow, slightly thicker as they fall
        const w = thick * (0.8 + 0.4 * u) * (0.85 + 0.15 * Math.sin(i * 2.3 + time * 20));
        this.dummy.scale.set(w, segLen * 1.05, w);
        this.dummy.updateMatrix();
        this.stream.setMatrixAt(n++, this.dummy.matrix);
      }

      // Splash droplets hopping up where it lands
      if (reach >= 1) {
        for (let i = 0; i < SPLASHES_PER_STREAM; i++) {
          const ph = (time * 2.6 + i / SPLASHES_PER_STREAM) % 1;
          const ang = i * 2.39996 + Math.floor(time * 2.6 + i / SPLASHES_PER_STREAM) * 1.3;
          const r = 3 + ph * 11;
          const hop = Math.sin(ph * Math.PI) * 9 * strength;
          this.dummy.position.set(this.vB.x + Math.cos(ang) * r, this.vB.y + hop, this.vB.z + Math.sin(ang) * r);
          this.dummy.quaternion.identity();
          this.dummy.scale.setScalar(1.3 * (1 - ph * 0.6) * strength);
          this.dummy.updateMatrix();
          this.stream.setMatrixAt(n++, this.dummy.matrix);
        }
      }
    }
    this.stream.count = n;
    this.stream.instanceMatrix.needsUpdate = true;
  }

  private bezier(u: number, out: THREE.Vector3): THREE.Vector3 {
    const a = (1 - u) * (1 - u);
    const b = 2 * u * (1 - u);
    const c = u * u;
    return out.set(
      a * this.vA.x + b * this.vC.x + c * this.vB.x,
      a * this.vA.y + b * this.vC.y + c * this.vB.y,
      a * this.vA.z + b * this.vC.z + c * this.vB.z
    );
  }

  /** Nervous sweat drops flick off Maki's head during the aura, plus a burst on every scare. */
  private updateSweat(engine: GameEngine, simDt: number): void {
    for (const p of engine.players) {
      const fresh = p.peeCount > (this.lastPeeCount[p.id] ?? 0);
      this.lastPeeCount[p.id] = p.peeCount;
      if (p.skillActive !== 'scare-pee' || p.hp <= 0) continue;
      const startBurst = p.skillTimer < 0.05 && this.sweatTimer[p.id] <= 0;
      this.sweatTimer[p.id] -= simDt;
      let count = 0;
      if (fresh || startBurst) count = 5;
      else if (this.sweatTimer[p.id] <= 0) count = 1;
      if (count > 0) this.sweatTimer[p.id] = 0.32 + Math.random() * 0.3;
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      for (let i = 0; i < count; i++) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const spread = 40 + Math.random() * 50;
        this.sweatDrops.push({
          x: p.pos.x + fx * 12,
          y: p.z + 42,
          z: p.pos.y + fy * 12,
          vx: -fy * side * spread + fx * (Math.random() - 0.3) * 30,
          vy: 70 + Math.random() * 60,
          vz: fx * side * spread + fy * (Math.random() - 0.3) * 30,
          age: 0,
          life: 0.55 + Math.random() * 0.2,
          size: (fresh ? 2.3 : 1.8) * (0.8 + Math.random() * 0.4),
        });
      }
    }
    if (this.sweatDrops.length > MAX_SWEAT) this.sweatDrops.splice(0, this.sweatDrops.length - MAX_SWEAT);

    let n = 0;
    for (const d of this.sweatDrops) {
      d.age += simDt;
      d.vy -= 420 * simDt;
      d.x += d.vx * simDt;
      d.y += d.vy * simDt;
      d.z += d.vz * simDt;
      const u = d.age / d.life;
      this.dummy.position.set(d.x, d.y, d.z);
      // Point trails the motion, like a cartoon sweat drop
      this.vT.set(-d.vx, -d.vy, -d.vz);
      if (this.vT.lengthSq() > 1e-6) this.dummy.quaternion.setFromUnitVectors(this.up, this.vT.normalize());
      this.dummy.scale.setScalar(d.size * (u < 0.15 ? u / 0.15 : 1 - Math.max(0, (u - 0.7) / 0.3)));
      this.dummy.updateMatrix();
      this.sweat.setMatrixAt(n++, this.dummy.matrix);
    }
    this.sweatDrops = this.sweatDrops.filter((d) => d.age < d.life);
    this.sweat.count = n;
    this.sweat.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.decalGeo.dispose();
    this.puddles.geometry.dispose();
    this.auras.geometry.dispose();
    this.puddleMat.dispose();
    this.auraMat.dispose();
    this.beadGeo.dispose();
    this.peeMat.dispose();
    this.dropGeo.dispose();
    this.sweatMat.dispose();
    this.puddles.dispose();
    this.auras.dispose();
    this.stream.dispose();
    this.sweat.dispose();
  }
}
