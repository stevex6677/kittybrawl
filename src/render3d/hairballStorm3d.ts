import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GameEngine } from '../engine';
import { HAIRBALL_STORM } from '../skills';
import { ArenaMap, HairballEntity, PlayerState } from '../types';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Milky's Hairball Storm visuals.
 *
 * - Each heave shoots a hairball up out of Milky's mouth and out of the room.
 * - The sky answers: fuzzy grey tabby hairballs tumble down, wobbling like jelly and trailing
 *   stray hairs. A shadow + ring on the floor grows and darkens until impact (the dodge cue).
 * - On impact a ball squashes, does one small bounce and leaves a damp grey splat that fades.
 * - Cats that get hit wear the hairball like a little hat for a moment.
 * - About 1 in 40 is a hair tie instead, because cats.
 *
 * Everything is instanced (one draw call per kind), so a full storm costs a handful of draws.
 */

const MAX_BALLS = 72;
const MAX_TIES = 6;
const MAX_SPLATS = 96;
const MAX_LAUNCHES = 8;
/** Height (world units) hairballs start falling from */
const FALL_HEIGHT = 620;
/** Sideways drift during the fall, so they come in at a slight angle */
const FALL_DRIFT = 70;
const BALL_RADIUS = 11;
const MEGA_BALL_RADIUS = 27;
const LAUNCH_DURATION = 0.55;

const TABBY_BASE = new THREE.Color('#8b857e');
const TABBY_DARK = new THREE.Color('#4b4744');
const TABBY_LIGHT = new THREE.Color('#ddd5ca');

/** A lumpy fuzzy ball (radius ~1) with stray hairs sticking out, vertex-coloured like grey tabby fur. */
function buildHairballGeometry(): THREE.BufferGeometry {
  const core = new THREE.IcosahedronGeometry(1, 3);
  const pos = core.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    // Clumpy, matted surface
    const lump =
      0.13 * Math.sin(5.1 * v.x + 1.3) * Math.sin(4.3 * v.y + 0.7) * Math.sin(6.2 * v.z + 2.1) +
      0.06 * Math.sin(13 * v.x + 3 * v.y) * Math.cos(11 * v.z - 2 * v.y) +
      0.03 * Math.sin(29 * v.y + 17 * v.z);
    const r = 1 + lump;
    pos.setXYZ(i, v.x * r, v.y * r * 0.92, v.z * r);
    // Tabby stripes wrapping around, a lighter belly-fur side, and speckles
    const stripe = Math.sin(Math.atan2(v.z, v.x) * 4 + v.y * 5.5 + Math.sin(v.y * 9) * 0.6);
    c.copy(TABBY_BASE);
    if (stripe > 0.35) c.lerp(TABBY_DARK, Math.min(1, (stripe - 0.35) * 1.6));
    if (v.y < -0.15) c.lerp(TABBY_LIGHT, Math.min(1, (-v.y - 0.15) * 1.6));
    const speck = Math.sin(v.x * 41 + v.z * 37) * Math.sin(v.y * 43);
    if (speck > 0.75) c.lerp(TABBY_LIGHT, 0.6);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  core.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  core.computeVertexNormals();

  // Stray hairs poking out in every direction
  const parts: THREE.BufferGeometry[] = [core];
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 46; i++) {
    const len = 0.35 + rand() * 0.55;
    const hair = new THREE.ConeGeometry(0.045, len, 3);
    hair.translate(0, len / 2, 0);
    // Slight curl
    const hp = hair.attributes.position;
    for (let k = 0; k < hp.count; k++) {
      const y = hp.getY(k);
      hp.setX(k, hp.getX(k) + y * y * 0.35);
    }
    const dir = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    q.setFromUnitVectors(up, dir);
    hair.applyQuaternion(q);
    hair.translate(dir.x * 0.9, dir.y * 0.85, dir.z * 0.9);
    const hc = rand() < 0.5 ? TABBY_LIGHT : rand() < 0.5 ? TABBY_DARK : TABBY_BASE;
    const hcol = new Float32Array(hair.attributes.position.count * 3);
    for (let k = 0; k < hair.attributes.position.count; k++) {
      hcol[k * 3] = hc.r;
      hcol[k * 3 + 1] = hc.g;
      hcol[k * 3 + 2] = hc.b;
    }
    hair.setAttribute('color', new THREE.BufferAttribute(hcol, 3));
    parts.push(hair.toNonIndexed());
  }
  const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  for (const g of parts) g.dispose();
  if (!merged) throw new Error('hairball geometry merge failed');
  merged.computeBoundingSphere();
  return merged;
}

/** Flat floor decal shader: soft shadow + warning ring, or a damp splat with a few hairs. */
function createDecalMaterial(mode: 'telegraph' | 'splat'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    defines: mode === 'telegraph' ? { TELEGRAPH: 1 } : { SPLAT: 1 },
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      attribute float aAlpha;
      attribute float aExtra;
      attribute float aSeed;
      attribute vec3 aColor;
      varying vec2 vUv;
      varying float vAlpha;
      varying float vExtra;
      varying float vSeed;
      varying vec3 vColor;
      void main() {
        vUv = uv;
        vAlpha = aAlpha;
        vExtra = aExtra;
        vSeed = aSeed;
        vColor = aColor;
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
      varying float vExtra;
      varying float vSeed;
      varying vec3 vColor;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        #ifdef TELEGRAPH
          // vAlpha = shadow darkness, vExtra = ring strength; ring sits at the hit radius
          float shadowR = 0.3 + 0.55 * vAlpha;
          float shadow = smoothstep(shadowR, shadowR * 0.2, d) * (0.3 + 0.55 * vAlpha);
          // Faint fill inside the hit zone so the danger area reads at a glance
          float zone = step(d, 0.93) * 0.1 * vExtra;
          float ring = smoothstep(0.09, 0.0, abs(d - 0.93)) * vExtra;
          float dash = 0.75 + 0.25 * sin(atan(p.y, p.x) * 12.0 + uTime * 5.0 + vSeed * 6.28);
          ring *= dash;
          vec3 col = mix(vec3(0.06, 0.05, 0.07), vColor, (ring + zone) / max(0.001, ring + zone + shadow));
          float a = max(max(shadow, ring), zone);
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        #else
          float ang = atan(p.y, p.x);
          float s = vSeed * 40.0;
          // Rounded damp blob with a fine hairy fringe
          float r = 0.68 + 0.06 * sin(ang * 3.0 + s) + 0.035 * sin(ang * 7.0 + s * 1.7)
            + 0.03 * sin(ang * 23.0 + s * 0.6) + 0.02 * sin(ang * 41.0 + s * 2.3);
          float body = smoothstep(r, r - 0.12, d);
          // Two little satellite droplets
          vec2 c1 = vec2(cos(s), sin(s)) * (r + 0.14);
          vec2 c2 = vec2(cos(s + 2.4), sin(s + 2.4)) * (r + 0.08);
          body = max(body, smoothstep(0.1, 0.06, length(p - c1)));
          body = max(body, smoothstep(0.07, 0.04, length(p - c2)));
          // A few stray hairs lying across it
          float hairs = 0.0;
          for (int i = 0; i < 4; i++) {
            float ha = s * 0.37 + float(i) * 1.9;
            vec2 dir = vec2(cos(ha), sin(ha));
            vec2 o = vec2(cos(ha * 2.3), sin(ha * 1.7)) * 0.25;
            vec2 q = p - o;
            float along = dot(q, dir);
            float across = abs(dot(q, vec2(-dir.y, dir.x)) - 0.08 * sin(along * 6.0));
            hairs = max(hairs, smoothstep(0.022, 0.0, across) * step(abs(along), 0.55 + 0.2 * fract(s * 0.13 * float(i + 1))));
          }
          // Damp: darker rim, slightly lighter centre with a soft sheen
          vec3 col = vColor * (0.85 + 0.25 * smoothstep(r, 0.0, d));
          col = mix(col, vColor * 0.55, smoothstep(r - 0.22, r - 0.04, d) * body);
          col = mix(col, vec3(0.86, 0.82, 0.78), hairs * 0.85);
          col += vec3(0.12) * smoothstep(0.18, 0.0, length(p - vec2(-0.2, -0.22))) * body;
          float a = max(body * 0.6, hairs * 0.9) * vAlpha;
          if (a < 0.004) discard;
          gl_FragColor = vec4(col, a);
        #endif
      }
    `,
  });
}

interface LaunchBall {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  age: number;
  mega: boolean;
  seed: number;
}

interface HatState {
  mesh: THREE.Mesh;
  /** Last timer value seen, to detect a fresh hit */
  last: number;
  max: number;
  seed: number;
  /** Pop-off animation progress after the hat expires */
  pop: number;
  popX: number;
  popY: number;
  popZ: number;
}

export class HairballStorm3D {
  public readonly root = new THREE.Group();

  private readonly ballGeo: THREE.BufferGeometry;
  private readonly ballMat: THREE.MeshPhysicalMaterial;
  private readonly balls: THREE.InstancedMesh;
  private readonly tieGeo: THREE.TorusGeometry;
  private readonly tieMat: THREE.MeshStandardMaterial;
  private readonly ties: THREE.InstancedMesh;
  private readonly decalGeo: THREE.PlaneGeometry;
  private readonly telegraphMat: THREE.ShaderMaterial;
  private readonly telegraphs: THREE.InstancedMesh;
  private readonly splatMat: THREE.ShaderMaterial;
  private readonly splats: THREE.InstancedMesh;
  private readonly tAlpha: THREE.InstancedBufferAttribute;
  private readonly tExtra: THREE.InstancedBufferAttribute;
  private readonly tSeed: THREE.InstancedBufferAttribute;
  private readonly tColor: THREE.InstancedBufferAttribute;
  private readonly sAlpha: THREE.InstancedBufferAttribute;
  private readonly sSeed: THREE.InstancedBufferAttribute;
  private readonly sColor: THREE.InstancedBufferAttribute;
  private readonly hats: HatState[] = [];

  private launches: LaunchBall[] = [];
  private lastHeaveCount: number[] = Array.from({ length: 10 }, () => 0);
  private arena!: ArenaMap;

  private readonly dummy = new THREE.Object3D();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();

  constructor() {
    this.root.name = 'hairball-storm';

    this.ballGeo = buildHairballGeometry();
    this.ballMat = new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: 0.82,
      sheen: 1,
      sheenColor: new THREE.Color('#efe6da'),
      sheenRoughness: 0.45,
      // A faint damp shine, not gross
      clearcoat: 0.3,
      clearcoatRoughness: 0.4,
    });
    this.balls = new THREE.InstancedMesh(this.ballGeo, this.ballMat, MAX_BALLS + MAX_LAUNCHES);
    this.balls.frustumCulled = false;
    this.balls.castShadow = true;
    this.balls.count = 0;
    this.root.add(this.balls);

    this.tieGeo = new THREE.TorusGeometry(1, 0.32, 8, 20);
    this.tieMat = new THREE.MeshStandardMaterial({ color: '#ff6fa8', roughness: 0.45 });
    this.ties = new THREE.InstancedMesh(this.tieGeo, this.tieMat, MAX_TIES);
    this.ties.frustumCulled = false;
    this.ties.count = 0;
    this.root.add(this.ties);

    this.decalGeo = new THREE.PlaneGeometry(2, 2);
    this.decalGeo.rotateX(-Math.PI / 2);

    this.telegraphMat = createDecalMaterial('telegraph');
    this.telegraphs = new THREE.InstancedMesh(this.decalGeo, this.telegraphMat, MAX_BALLS);
    this.tAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BALLS), 1);
    this.tExtra = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BALLS), 1);
    this.tSeed = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BALLS), 1);
    this.tColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BALLS * 3), 3);
    // Attributes live on the mesh's own geometry clone so the two decal meshes don't share them
    this.telegraphs.geometry = this.decalGeo.clone();
    this.telegraphs.geometry.setAttribute('aAlpha', this.tAlpha);
    this.telegraphs.geometry.setAttribute('aExtra', this.tExtra);
    this.telegraphs.geometry.setAttribute('aSeed', this.tSeed);
    this.telegraphs.geometry.setAttribute('aColor', this.tColor);
    this.telegraphs.frustumCulled = false;
    this.telegraphs.count = 0;
    this.telegraphs.renderOrder = 2;
    this.root.add(this.telegraphs);

    this.splatMat = createDecalMaterial('splat');
    this.splats = new THREE.InstancedMesh(this.decalGeo.clone(), this.splatMat, MAX_SPLATS);
    this.sAlpha = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLATS), 1);
    this.sSeed = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLATS), 1);
    this.sColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLATS * 3), 3);
    this.splats.geometry.setAttribute('aAlpha', this.sAlpha);
    this.splats.geometry.setAttribute('aExtra', new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPLATS), 1));
    this.splats.geometry.setAttribute('aSeed', this.sSeed);
    this.splats.geometry.setAttribute('aColor', this.sColor);
    this.splats.frustumCulled = false;
    this.splats.count = 0;
    this.splats.renderOrder = 1;
    this.root.add(this.splats);

    for (let i = 0; i < 10; i++) {
      const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
      mesh.visible = false;
      mesh.castShadow = true;
      this.root.add(mesh);
      this.hats.push({ mesh, last: 0, max: 1, seed: Math.random(), pop: 1, popX: 0, popY: 0, popZ: 0 });
    }
  }

  public clearTransient(engine: GameEngine): void {
    this.launches = [];
    this.lastHeaveCount = Array.from({ length: 10 }, (_, i) => engine.players[i]?.skillHeaveCount ?? 0);
    for (const h of this.hats) {
      h.mesh.visible = false;
      h.last = 0;
      h.pop = 1;
    }
  }

  private surfaceY(x: number, y: number, landZ: number): number {
    return Math.max(landZ, getArenaSurfaceY(this.arena, x, y));
  }

  public update(engine: GameEngine, simDt: number, time: number): void {
    this.arena = engine.arena;
    this.telegraphMat.uniforms.uTime.value = time;

    this.updateLaunches(engine, simDt);
    let ballCount = 0;
    let tieCount = 0;
    let teleCount = 0;

    for (const hb of engine.hairballs) {
      if (teleCount < MAX_BALLS && !hb.landed) {
        this.writeTelegraph(teleCount++, hb);
      }
      if (hb.oddity) {
        if (tieCount < MAX_TIES) this.writeFalling(this.ties, tieCount++, hb, time, true);
      } else if (ballCount < MAX_BALLS) {
        this.writeFalling(this.balls, ballCount++, hb, time, false);
      }
    }

    // Balls shooting up out of Milky's mouth
    for (const l of this.launches) {
      if (ballCount >= MAX_BALLS + MAX_LAUNCHES) break;
      const u = l.age / LAUNCH_DURATION;
      const ease = u * u * (3 - 2 * u);
      const r = (l.mega ? MEGA_BALL_RADIUS : BALL_RADIUS) * (0.55 + 0.45 * Math.min(1, u * 3));
      this.dummy.position.set(
        l.x + l.dirX * 40 * ease,
        l.z + ease * FALL_HEIGHT * 1.1,
        l.y + l.dirZ * 40 * ease
      );
      this.e.set(l.age * 14 + l.seed * 6, l.age * 9, l.age * 11);
      this.dummy.quaternion.setFromEuler(this.e);
      // Stretched along the motion, like it was spat out hard
      this.dummy.scale.set(r * 0.85, r * 1.35, r * 0.85);
      this.dummy.updateMatrix();
      this.balls.setMatrixAt(ballCount++, this.dummy.matrix);
    }

    this.balls.count = ballCount;
    this.balls.instanceMatrix.needsUpdate = true;
    this.ties.count = tieCount;
    this.ties.instanceMatrix.needsUpdate = true;
    this.telegraphs.count = teleCount;
    this.telegraphs.instanceMatrix.needsUpdate = true;
    this.tAlpha.needsUpdate = true;
    this.tExtra.needsUpdate = true;
    this.tSeed.needsUpdate = true;
    this.tColor.needsUpdate = true;

    this.updateSplats(engine);
    this.updateHats(engine, simDt, time);
  }

  /** Fresh heaves spawn a ball shooting up out of the caster's mouth. */
  private updateLaunches(engine: GameEngine, simDt: number): void {
    for (const p of engine.players) {
      const prev = this.lastHeaveCount[p.id] ?? 0;
      if (p.skillActive === 'hairball-storm' && p.skillHeaveCount > prev) {
        const fx = Math.cos(p.facingAngle);
        const fy = Math.sin(p.facingAngle);
        const mega = p.skillTimer >= HAIRBALL_STORM.megaHeave - 0.02;
        this.launches.push({
          x: p.pos.x + fx * 30,
          y: p.pos.y + fy * 30,
          z: p.z + 10,
          dirX: fx,
          dirZ: fy,
          age: 0,
          mega,
          seed: Math.random(),
        });
        if (this.launches.length > MAX_LAUNCHES) this.launches.shift();
      }
      this.lastHeaveCount[p.id] = p.skillHeaveCount;
    }
    for (const l of this.launches) l.age += simDt;
    this.launches = this.launches.filter((l) => l.age < LAUNCH_DURATION);
  }

  private writeTelegraph(i: number, hb: HairballEntity): void {
    const u = Math.min(1, hb.timer / Math.max(0.01, hb.fallDuration));
    const y = this.surfaceY(hb.pos.x, hb.pos.y, hb.landZ) + 0.7;
    // Ring marks the real hit zone (hairball radius + a cat's radius)
    const hitR = hb.radius + 22;
    this.dummy.position.set(hb.pos.x, y, hb.pos.y);
    this.dummy.quaternion.identity();
    this.dummy.scale.setScalar(hitR);
    this.dummy.updateMatrix();
    this.telegraphs.setMatrixAt(i, this.dummy.matrix);
    const grow = u * u;
    this.tAlpha.setX(i, grow);
    // Ring fades in quickly, then pulses harder right before impact
    const ring = Math.min(1, u * 3) * (0.55 + 0.45 * grow) * (hb.mega ? 1.25 : 1);
    this.tExtra.setX(i, ring);
    this.tSeed.setX(i, hb.seed);
    if (hb.mega) this.tColor.setXYZ(i, 1.0, 0.45, 0.2);
    else this.tColor.setXYZ(i, 1.0, 0.86, 0.62);
  }

  private writeFalling(
    mesh: THREE.InstancedMesh,
    i: number,
    hb: HairballEntity,
    time: number,
    isTie: boolean
  ): void {
    const baseR = hb.mega ? MEGA_BALL_RADIUS : BALL_RADIUS * (0.85 + hb.seed * 0.3);
    const groundY = this.surfaceY(hb.pos.x, hb.pos.y, hb.landZ);
    const driftAng = hb.seed * Math.PI * 2;
    let x = hb.pos.x;
    let z = hb.pos.y;
    let y: number;
    let sx = 1;
    let sy = 1;
    let sz = 1;
    let spin = 0;

    if (!hb.landed) {
      const u = Math.min(1, hb.timer / Math.max(0.01, hb.fallDuration));
      // Gravity: starts slow, hits fast
      y = groundY + baseR * 0.8 + FALL_HEIGHT * (1 - u * u);
      const drift = FALL_DRIFT * (1 - u);
      x += Math.cos(driftAng) * drift;
      z += Math.sin(driftAng) * drift;
      // Jelly wobble in the air (more on the big one)
      const wob = Math.sin(time * (hb.mega ? 9 : 14) + hb.seed * 20) * (hb.mega ? 0.14 : 0.09);
      sx = 1 + wob;
      sy = 1 - wob;
      sz = 1 + wob * 0.6;
      spin = time * (3 + hb.seed * 4) + hb.seed * 10;
    } else {
      // Squash on impact, one small bounce, then shrink away (the splat stays)
      const l = hb.landedTimer;
      const L = HAIRBALL_STORM.landedLinger;
      const squash = Math.exp(-l * 16);
      const bounceH = (hb.mega ? 26 : 14) * Math.max(0, Math.sin(Math.min(1, l / 0.32) * Math.PI)) * (l > 0.03 ? 1 : 0);
      const fade = 1 - Math.max(0, (l - (L - 0.18)) / 0.18);
      y = groundY + baseR * 0.7 * (1 - 0.4 * squash) + bounceH;
      sx = (1 + 0.45 * squash) * fade;
      sy = (1 - 0.45 * squash) * fade;
      sz = (1 + 0.45 * squash) * fade;
      // The mega ball rolls a little after landing
      if (hb.mega) {
        const roll = Math.min(l, 0.5) * 40;
        x += Math.cos(driftAng) * roll;
        z += Math.sin(driftAng) * roll;
      }
      spin = hb.seed * 10 + (hb.mega ? l * 5 : 0);
    }

    this.dummy.position.set(x, y, z);
    if (isTie) {
      this.e.set(Math.PI / 2 + Math.sin(spin) * 0.6, spin, 0);
    } else {
      this.e.set(spin * 0.7, spin, spin * 0.4);
    }
    this.dummy.quaternion.setFromEuler(this.e);
    const r = isTie ? baseR * 0.7 : baseR;
    this.dummy.scale.set(r * sx, r * sy, r * sz);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(i, this.dummy.matrix);
  }

  private updateSplats(engine: GameEngine): void {
    let n = 0;
    for (const sp of engine.hairballSplats) {
      if (n >= MAX_SPLATS) break;
      const y = this.surfaceY(sp.pos.x, sp.pos.y, sp.z) + 0.4 + (n % 8) * 0.02;
      const grow = Math.min(1, sp.timer / 0.12);
      this.dummy.position.set(sp.pos.x, y, sp.pos.y);
      this.q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, sp.seed * Math.PI * 2);
      this.dummy.quaternion.copy(this.q);
      this.dummy.scale.setScalar(sp.radius * (0.6 + 0.4 * grow));
      this.dummy.updateMatrix();
      this.splats.setMatrixAt(n, this.dummy.matrix);
      const fadeStart = sp.duration - 1.5;
      const a = sp.timer < fadeStart ? 1 : Math.max(0, 1 - (sp.timer - fadeStart) / 1.5);
      this.sAlpha.setX(n, a);
      this.sSeed.setX(n, sp.seed);
      const shade = 0.42 + sp.seed * 0.08;
      this.sColor.setXYZ(n, shade, shade * 0.96, shade * 0.92);
      n++;
    }
    this.splats.count = n;
    this.splats.instanceMatrix.needsUpdate = true;
    this.sAlpha.needsUpdate = true;
    this.sSeed.needsUpdate = true;
    this.sColor.needsUpdate = true;
  }

  /** A hit cat wears the hairball on its head for a moment, then shakes it off. */
  private updateHats(engine: GameEngine, simDt: number, time: number): void {
    engine.players.forEach((p: PlayerState, idx) => {
      const hat = this.hats[idx];
      if (!hat) return;
      const t = p.hp > 0 ? p.hairballHatTimer : 0;
      if (t > hat.last + 0.05) {
        hat.max = Math.max(0.2, t);
        hat.seed = Math.random();
        hat.pop = 1;
      }
      const fx = Math.cos(p.facingAngle);
      const fy = Math.sin(p.facingAngle);
      const headX = p.pos.x + fx * 13;
      const headZ = p.pos.y + fy * 13;
      const headY = p.z + 40;
      if (t > 0) {
        const u = 1 - t / hat.max;
        // Plops on, then wobbles; shakes harder just before it falls off
        const land = Math.min(1, u * 8);
        const shakeAmt = u > 0.7 ? (u - 0.7) / 0.3 : 0;
        const shake = Math.sin(time * 38) * 0.45 * shakeAmt;
        hat.mesh.visible = true;
        hat.mesh.position.set(headX, headY + (1 - land) * 30 + Math.abs(Math.sin(time * 7)) * 1.5, headZ);
        hat.mesh.rotation.set(shake * 0.6, hat.seed * 6 + shake, shake);
        const r = BALL_RADIUS * 0.95;
        hat.mesh.scale.set(r * (1 + 0.15 * (1 - land)), r * (1 - 0.2 * (1 - land)), r);
        hat.popX = headX;
        hat.popY = headY;
        hat.popZ = headZ;
        hat.pop = 0;
      } else if (hat.pop < 1) {
        // Flung off sideways
        hat.pop = Math.min(1, hat.pop + simDt / 0.35);
        const u = hat.pop;
        hat.mesh.visible = true;
        hat.mesh.position.set(
          hat.popX + Math.cos(hat.seed * 6.28) * 40 * u,
          hat.popY + 30 * u - 70 * u * u,
          hat.popZ + Math.sin(hat.seed * 6.28) * 40 * u
        );
        hat.mesh.rotation.set(u * 9, u * 5, 0);
        hat.mesh.scale.setScalar(BALL_RADIUS * 0.95 * (1 - u * u));
        if (hat.pop >= 1) hat.mesh.visible = false;
      } else {
        hat.mesh.visible = false;
      }
      hat.last = t;
    });
  }

  public dispose(): void {
    this.ballGeo.dispose();
    this.ballMat.dispose();
    this.tieGeo.dispose();
    this.tieMat.dispose();
    this.decalGeo.dispose();
    this.telegraphs.geometry.dispose();
    this.splats.geometry.dispose();
    this.telegraphMat.dispose();
    this.splatMat.dispose();
    this.balls.dispose();
    this.ties.dispose();
    this.telegraphs.dispose();
    this.splats.dispose();
  }
}
