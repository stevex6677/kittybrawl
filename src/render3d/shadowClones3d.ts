import * as THREE from 'three';
import { GameEngine } from '../engine';
import { SHADOW_CLONES } from '../skills';
import { PlayerState } from '../types';
import { PlushCat3D, SharedCatGeometries } from './cat3d';
import type { SceneState } from './prefs';
import { getArenaSurfaceY } from './sceneBase3d';

interface PuffSlot {
  mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  ang: number;
  tier: 'skirt' | 'crown';
  elev: number;
  distFactor: number;
  baseScale: number;
  spin: number;
  seed: number;
}

interface ShardSlot {
  mesh: THREE.Mesh<THREE.OctahedronGeometry, THREE.MeshBasicMaterial>;
  ang: number;
  speed: number;
  peakY: number;
  spinX: number;
  spinY: number;
  baseScale: number;
  gold: boolean;
}

interface PoofVisual {
  group: THREE.Group;
  floor: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  halo: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  coreFlash: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  puffs: PuffSlot[];
  shards: ShardSlot[];
}

/** Ground-plane swirling obsidian-ink shadow vortex & glowing amethyst/gold shockwave ring. */
function createShadowFloorMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uAlpha: { value: 0 },
      uPop: { value: 0 },
      uHit: { value: 0 },
      uFade: { value: 0 },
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
      uniform float uProgress;
      uniform float uAlpha;
      uniform float uPop;
      uniform float uHit;
      uniform float uFade;
      uniform float uSeed;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);

        // Swirling multi-octave shadow ink mist that rotates outward across the blast zone
        float swirl = ang - uTime * (2.6 + 1.4 * uPop) + d * 3.8 + uSeed * 6.2831;
        float wispA = 0.5 + 0.5 * sin(swirl * 5.0 + sin(d * 8.0 - uTime * 5.0));
        float wispB = 0.5 + 0.5 * cos(ang * 8.0 + uTime * 3.2 - d * 6.5 + uSeed * 11.0);
        float inkCloud = (0.58 * wispA + 0.42 * wispB) * (1.0 - smoothstep(0.55, 0.98, d));

        // Expanding perimeter shockwave front (snaps out rapidly in the first half of the burst)
        float waveU = min(1.0, uProgress * 1.45);
        float invWave = max(0.0, 1.0 - waveU);
        float waveEase = 1.0 - invWave * invWave * sqrt(invWave);
        float front = mix(0.16, 0.96, waveEase);
        float ripple = 0.024 * sin(ang * 10.0 + uTime * 15.0 + uSeed * 9.0)
          + 0.012 * cos(ang * 19.0 - uTime * 11.0);

        float mainRing = (1.0 - smoothstep(0.0, 0.085, abs(d - front + ripple)))
          * (1.0 - smoothstep(0.65, 1.0, waveU) * 0.55);
        float echoRing = (1.0 - smoothstep(0.0, 0.06, abs(d - (front - 0.22) - ripple * 0.7)))
          * step(0.24, front) * 0.65 * uPop;

        // 6-petal mystic shadow-seal rays blooming near the core right as a clone shatters
        float petalBase = max(0.0, 0.5 + 0.5 * cos((ang + uTime * 2.1 + uSeed * 4.0) * 6.0));
        float petals = petalBase * petalBase * petalBase;
        float seal = petals * smoothstep(0.08, 0.32, d) * (1.0 - smoothstep(0.42, 0.85, d))
          * (1.0 - smoothstep(0.15, 0.72, uProgress)) * uPop;

        // Bright center flare right on frame 0..0.28
        float coreGlow = (1.0 - smoothstep(0.0, 0.42, d)) * (1.0 - smoothstep(0.0, 0.34, uProgress));

        // Color palette: velvety obsidian core -> royal violet mist -> neon amethyst & molten gold crest
        vec3 obsidian = vec3(0.05, 0.03, 0.11);
        vec3 royalViolet = vec3(0.32, 0.10, 0.62);
        vec3 neonAmethyst = vec3(0.76, 0.44, 1.0);
        vec3 warmGold = vec3(1.0, 0.84, 0.28);

        vec3 ringTint = mix(
          mix(warmGold, neonAmethyst, uFade),
          mix(neonAmethyst, warmGold, 0.28 + 0.45 * uHit),
          uPop
        );
        vec3 col = mix(obsidian, royalViolet, inkCloud * (0.45 + 0.35 * uPop));
        col = mix(col, neonAmethyst, clamp(echoRing * 0.85 + seal * 0.75, 0.0, 1.0));
        col = mix(col, ringTint, clamp(mainRing * 0.95, 0.0, 1.0));
        col += mix(neonAmethyst, warmGold, 0.55 + 0.35 * uHit) * coreGlow * (0.55 + 0.45 * uPop);

        float mistAlpha = inkCloud * (0.58 * uPop + 0.22 * (1.0 - uPop))
          * (1.0 - smoothstep(0.45, 1.0, uProgress) * 0.35);
        float ringAlpha = max(mainRing * (0.94 * uPop + 0.72 * (1.0 - uPop)), echoRing * 0.72);
        float a = clamp(max(mistAlpha, max(ringAlpha, seal * 0.62)) + coreGlow * 0.45, 0.0, 1.0) * uAlpha;
        a *= 1.0 - smoothstep(0.88, 1.0, d);
        if (a < 0.005) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

/** Organic Fresnel rim-lit billowing 3D shadow smoke shader (dark obsidian core + glowing violet/gold rim). */
function createSmokePuffMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: 0 },
      uTurbulence: { value: 0.18 },
      uCoreColor: { value: new THREE.Color('#090612') },
      uMidColor: { value: new THREE.Color('#2e1065') },
      uRimColor: { value: new THREE.Color('#c084fc') },
      uHotColor: { value: new THREE.Color('#fde047') },
      uHot: { value: 0 },
      uAlpha: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uSeed;
      uniform float uTurbulence;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vBillow;

      void main() {
        float w1 = sin(position.x * 3.1 + uTime * 5.0 + uSeed * 6.2831);
        float w2 = cos(position.y * 3.5 - uTime * 4.2 + uSeed * 11.7);
        float w3 = sin(position.z * 3.3 + uTime * 4.6 - uSeed * 8.3);
        float disp = (w1 * w2 + w3 * 0.5) * uTurbulence;
        vec3 displaced = position + normal * disp;
        vec4 mvPos = modelViewMatrix * vec4(displaced, 1.0);
        vec3 pertNorm = normalize(normal + vec3(w2, w3, w1) * (uTurbulence * 1.4));
        vNormalView = normalize(normalMatrix * pertNorm);
        vViewDir = normalize(-mvPos.xyz);
        vBillow = disp;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uRimColor;
      uniform vec3 uHotColor;
      uniform float uHot;
      uniform float uAlpha;
      varying vec3 vNormalView;
      varying vec3 vViewDir;
      varying float vBillow;

      void main() {
        float ndotv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
        float invDot = clamp(1.0 - ndotv, 0.0, 1.0);
        float fresnel = invDot * invDot;
        float softEdge = smoothstep(0.06, 0.42, ndotv);
        float fold = clamp(0.5 + vBillow * 2.2, 0.0, 1.0);

        vec3 col = mix(uCoreColor, uMidColor, fold * 0.55 + fresnel * 0.45);
        col = mix(col, uRimColor, clamp(fresnel * 1.08, 0.0, 1.0));
        col += uHotColor * (fresnel * uHot * 0.9);

        float a = uAlpha * mix(0.58, 1.0, softEdge);
        if (a < 0.005) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

/**
 * Renders Yolo's Shadow Clones (暗影分身):
 * - Pools real `PlushCat3D` instances for active decoys so clones are 100% visually identical
 *   to real Yolo (same `YoloGlbRig`, walk/gallop IK, claw swipes, hurt flash, team ring, buffs).
 * - Renders stylized 3D ninja smoke poofs on split/fade and a dramatic, multi-layered 3D Shadow
 *   Burst Smoke explosion (swirling GLSL floor vortex + 80px shockwave ring + Fresnel rim-lit
 *   billowing volumetric smoke clouds + additive energy torus + spinning gold/amethyst shards)
 *   whenever an enemy shatters a clone!
 */
export class ShadowClones3D {
  public readonly root = new THREE.Group();
  private readonly catSlots: (PlushCat3D | null)[] = Array.from({ length: 12 }, () => null);
  private readonly slotCloneId: (number | null)[] = Array.from({ length: 12 }, () => null);
  private readonly sitAmounts = new Map<number, number>();
  private readonly poofPool: PoofVisual[] = [];
  private readonly puffGeo: THREE.SphereGeometry;
  private readonly floorGeo: THREE.PlaneGeometry;
  private readonly haloGeo: THREE.TorusGeometry;
  private readonly flashGeo: THREE.SphereGeometry;
  private readonly shardGeo: THREE.OctahedronGeometry;
  private shells = 16;
  private useAlphaToCov = true;

  constructor(
    private readonly sharedCatGeo: SharedCatGeometries,
    private readonly furTex: THREE.DataTexture,
    private readonly shadowTex: THREE.CanvasTexture
  ) {
    this.root.name = 'shadow-clones-3d';
    this.puffGeo = new THREE.SphereGeometry(1, 16, 12);
    this.floorGeo = new THREE.PlaneGeometry(2, 2);
    this.floorGeo.rotateX(-Math.PI / 2);
    this.haloGeo = new THREE.TorusGeometry(1, 0.072, 10, 36);
    this.haloGeo.rotateX(Math.PI / 2);
    this.flashGeo = new THREE.SphereGeometry(1, 12, 10);
    this.shardGeo = new THREE.OctahedronGeometry(1, 0);
    this.shardGeo.scale(0.55, 1.55, 0.55);
    // Pre-allocate 1 hidden poof so prewarmAllShaders() compiles all custom shaders before first cast.
    this.getOrCreatePoof(0);
  }

  /**
   * Pre-allocates and loads pooled Yolo clone rigs before match start whenever Yolo is on the
   * roster, so the first Shadow Clones cast never stalls mid-match building PlushCat3D rigs.
   */
  public prepareForEngine(engine: GameEngine): { state: SceneState; allocated: boolean } {
    const yolos = engine.players.filter((p) => p.breed === 'yolo');
    const needed = Math.min(this.catSlots.length, yolos.length * SHADOW_CLONES.cloneCount);
    let state: SceneState = 'ready';
    let allocated = false;
    for (let i = 0; i < needed; i++) {
      const owner = yolos[Math.floor(i / SHADOW_CLONES.cloneCount)];
      if (!this.catSlots[i]) {
        const cat = this.getOrCreateSlot(i, owner);
        cat.root.visible = false;
        allocated = true;
      }
      const st = this.catSlots[i]!.prepareBreed('yolo');
      if (st === 'failed') return { state: 'failed', allocated };
      if (st === 'loading') state = 'loading';
    }
    return { state, allocated };
  }

  public setShellCount(shells: number, useAlphaToCov: boolean): void {
    this.shells = shells;
    this.useAlphaToCov = useAlphaToCov;
    for (const cat of this.catSlots) {
      if (cat) cat.setShellCount(shells, useAlphaToCov);
    }
  }

  public clearTransient(): void {
    for (let i = 0; i < this.catSlots.length; i++) {
      const cat = this.catSlots[i];
      if (cat) {
        cat.resetTransient();
        cat.root.visible = false;
      }
      this.slotCloneId[i] = null;
    }
    for (const p of this.poofPool) {
      p.group.visible = false;
    }
    this.sitAmounts.clear();
  }

  public getSitAmounts(): ReadonlyMap<number, number> {
    return this.sitAmounts;
  }

  private getOrCreateSlot(index: number, initialState: PlayerState): PlushCat3D {
    let cat = this.catSlots[index];
    if (!cat) {
      cat = new PlushCat3D(
        this.sharedCatGeo,
        this.furTex,
        this.shadowTex,
        initialState
      );
      cat.setShellCount(this.shells, this.useAlphaToCov);
      this.catSlots[index] = cat;
      this.root.add(cat.root);
    }
    return cat;
  }

  private getOrCreatePoof(index: number): PoofVisual {
    while (this.poofPool.length <= index) {
      const group = new THREE.Group();
      group.visible = false;

      // 1. Ground-plane GLSL swirling shadow vortex & 80px blast shockwave ring
      const floor = new THREE.Mesh(this.floorGeo, createShadowFloorMaterial());
      floor.renderOrder = 3;
      floor.frustumCulled = false;
      group.add(floor);

      // 2. Elevated additive 3D shockwave torus halo
      const halo = new THREE.Mesh(
        this.haloGeo,
        new THREE.MeshBasicMaterial({
          color: '#c084fc',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      halo.renderOrder = 5;
      halo.frustumCulled = false;
      group.add(halo);

      // 3. Snappy central violet-gold energy implosion flash right on pop
      const coreFlash = new THREE.Mesh(
        this.flashGeo,
        new THREE.MeshBasicMaterial({
          color: '#fef08a',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        })
      );
      coreFlash.renderOrder = 7;
      coreFlash.frustumCulled = false;
      group.add(coreFlash);

      // 4. Two-tier volumetric Fresnel rim-lit smoke clouds (8 lower swirling skirt + 6 upper crown)
      const puffs: PuffSlot[] = [];
      const skirtCount = 8;
      for (let i = 0; i < skirtCount; i++) {
        const ang = (i / skirtCount) * Math.PI * 2 + (i % 2) * 0.18;
        const mat = createSmokePuffMaterial();
        mat.uniforms.uSeed.value = (i + 0.37) / skirtCount;
        const mesh = new THREE.Mesh(this.puffGeo, mat);
        mesh.renderOrder = 6;
        mesh.frustumCulled = false;
        group.add(mesh);
        puffs.push({
          mesh,
          ang,
          tier: 'skirt',
          elev: 0.16 + (i % 3) * 0.11,
          distFactor: 0.68 + (i % 3) * 0.1,
          baseScale: 16.5 + (i % 3) * 3.8,
          spin: 0.55 + (i % 2) * 0.22,
          seed: (i + 0.37) / skirtCount,
        });
      }
      const crownCount = 6;
      for (let i = 0; i < crownCount; i++) {
        const ang = (i / crownCount) * Math.PI * 2 + 0.52;
        const mat = createSmokePuffMaterial();
        mat.uniforms.uSeed.value = (i + 0.71) / crownCount;
        const mesh = new THREE.Mesh(this.puffGeo, mat);
        mesh.renderOrder = 6;
        mesh.frustumCulled = false;
        group.add(mesh);
        puffs.push({
          mesh,
          ang,
          tier: 'crown',
          elev: 0.62 + (i % 3) * 0.22,
          distFactor: 0.32 + (i % 2) * 0.16,
          baseScale: 14.5 + (i % 3) * 3.2,
          spin: -(0.45 + (i % 2) * 0.25),
          seed: (i + 0.71) / crownCount,
        });
      }

      // 5. Eight spinning glowing shadow-shard embers (gold + neon-amethyst alternating)
      const shards: ShardSlot[] = [];
      const shardCount = 8;
      for (let i = 0; i < shardCount; i++) {
        const gold = i % 2 === 0;
        const mat = new THREE.MeshBasicMaterial({
          color: gold ? '#fde047' : '#e879f9',
          transparent: true,
          opacity: 0,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const mesh = new THREE.Mesh(this.shardGeo, mat);
        mesh.renderOrder = 8;
        mesh.frustumCulled = false;
        group.add(mesh);
        shards.push({
          mesh,
          ang: (i / shardCount) * Math.PI * 2 + (gold ? 0.12 : 0.36),
          speed: 0.82 + (i % 3) * 0.16,
          peakY: 36 + (i % 3) * 14,
          spinX: (gold ? 9.5 : -11.0) + i * 0.7,
          spinY: (gold ? -8.0 : 10.5) - i * 0.5,
          baseScale: gold ? 4.4 : 5.0,
          gold,
        });
      }

      this.root.add(group);
      this.poofPool.push({ group, floor, halo, coreFlash, puffs, shards });
    }
    return this.poofPool[index];
  }

  public update(engine: GameEngine, simDt: number, dt: number, time: number): void {
    // 1. Match active clones to pooled PlushCat3D instances by stable clone.id
    const activeClones = engine.shadowClones.filter((c) => c.alive);
    const activeIds = new Set(activeClones.map((c) => c.id));
    for (let i = 0; i < this.slotCloneId.length; i++) {
      if (this.slotCloneId[i] !== null && !activeIds.has(this.slotCloneId[i]!)) {
        this.slotCloneId[i] = null;
        if (this.catSlots[i]) {
          this.catSlots[i]!.root.visible = false;
        }
      }
    }

    this.sitAmounts.clear();
    for (const clone of activeClones) {
      let slotIdx = this.slotCloneId.indexOf(clone.id);
      if (slotIdx === -1) {
        slotIdx = this.slotCloneId.indexOf(null);
        if (slotIdx === -1) continue;
        this.slotCloneId[slotIdx] = clone.id;
        const cat = this.getOrCreateSlot(slotIdx, clone.state);
        cat.resetTransient();
      }
      const cat = this.getOrCreateSlot(slotIdx, clone.state);
      cat.root.visible = true;
      cat.update(clone.state, engine, simDt, dt, time, clone.id);
      this.sitAmounts.set(clone.id, cat.getSitAmount());
    }

    // 2. Render 3D smoke poofs on split/fade and full burst-smoke explosions on clone shatter
    const poofs = engine.shadowPoofs;
    for (let i = 0; i < poofs.length; i++) {
      const ev = poofs[i];
      const vis = this.getOrCreatePoof(i);
      const u = Math.min(1, Math.max(0, ev.timer / Math.max(0.05, ev.duration)));
      const easeOut = 1 - Math.pow(1 - u, 2.35);
      const fastEase = 1 - Math.pow(1 - Math.min(1, u * 1.9), 2.5);
      const floorY = Math.max(ev.z, getArenaSurfaceY(engine.arena, ev.pos.x, ev.pos.y));

      const isPop = ev.kind === 'pop';
      const isFade = ev.kind === 'fade';
      const hit = Boolean(ev.hit);
      const burstRadius = isPop ? (ev.radius ?? SHADOW_CLONES.popBurstRadius) : isFade ? 38 : 46;
      const seed = (ev.id % 97) / 97;

      vis.group.visible = true;
      vis.group.position.set(ev.pos.x, floorY + 1.4, ev.pos.y);

      // Floor swirling shadow vortex & 80px shockwave ring
      vis.floor.visible = true;
      vis.floor.scale.setScalar(burstRadius);
      const fu = vis.floor.material.uniforms;
      fu.uTime.value = time;
      fu.uProgress.value = u;
      fu.uAlpha.value = Math.pow(1 - u, isPop ? 1.25 : 1.55) * (isFade ? 0.65 : 1.0);
      fu.uPop.value = isPop ? 1 : 0;
      fu.uHit.value = hit ? 1 : 0;
      fu.uFade.value = isFade ? 1 : 0;
      fu.uSeed.value = seed;

      // Elevated 3D additive shockwave torus (burst pop & split; hidden on quiet fade)
      const haloU = Math.min(1, u / (isPop ? 0.46 : 0.4));
      if (!isFade && haloU < 1) {
        const haloEase = 1 - Math.pow(1 - haloU, 2.5);
        const haloR = (isPop ? 14 : 10) + haloEase * (isPop ? burstRadius * 0.92 : 34);
        vis.halo.visible = true;
        vis.halo.position.set(0, (isPop ? 16 : 13) + haloEase * (isPop ? 20 : 12), 0);
        vis.halo.scale.set(haloR, haloR, haloR);
        vis.halo.material.color.set(isPop ? (hit ? '#fde047' : '#c084fc') : '#facc15');
        vis.halo.material.opacity = (1 - haloU) * (1 - haloU) * (isPop ? 0.88 : 0.62);
      } else {
        vis.halo.visible = false;
      }

      // Central violet-gold energy flash in the opening ~0.18s of a burst pop
      const flashU = Math.min(1, u / 0.22);
      if (isPop && flashU < 1) {
        const flashScale = 12 + Math.sin(flashU * Math.PI) * (hit ? 28 : 22);
        vis.coreFlash.visible = true;
        vis.coreFlash.position.set(0, 21, 0);
        vis.coreFlash.scale.setScalar(flashScale);
        vis.coreFlash.material.color.set(hit ? '#fef08a' : '#e9d5ff');
        vis.coreFlash.material.opacity = Math.pow(1 - flashU, 1.6) * (hit ? 0.86 : 0.72);
      } else {
        vis.coreFlash.visible = false;
      }

      // Billowing 3D Fresnel rim-lit volumetric smoke clouds
      const hotGlow = isPop ? Math.max(0, 1 - u * 2.4) * (hit ? 1.15 : 0.7) : Math.max(0, 1 - u * 2.8) * 0.55;
      const puffFadeIn = Math.min(1, u / 0.14);
      const puffFadeOut = Math.pow(1 - u, isPop ? 1.25 : 1.55);
      for (let j = 0; j < vis.puffs.length; j++) {
        const puff = vis.puffs[j];
        // On quiet split/fade, use a tighter 8-puff silhouette so burst-smoke pop reads much bigger
        if (!isPop && puff.tier === 'crown' && j % 2 === 1) {
          puff.mesh.visible = false;
          continue;
        }
        puff.mesh.visible = true;
        const rotAng = puff.ang + seed * Math.PI * 2 + puff.spin * easeOut;
        const maxDist = isPop
          ? burstRadius * puff.distFactor
          : (isFade ? 24 : 30) * (puff.tier === 'skirt' ? 0.95 : 0.55);
        const spread = (isPop ? 8 : 5) + maxDist * (puff.tier === 'skirt' ? fastEase * 0.65 + easeOut * 0.35 : easeOut);
        const rise =
          (puff.tier === 'skirt' ? 11 : 17) +
          puff.elev * (isPop ? 54 : 30) * easeOut +
          Math.sin(u * Math.PI * 1.4 + puff.seed * 6.0) * (isPop ? 4.5 : 2.0);
        puff.mesh.position.set(Math.cos(rotAng) * spread, rise, Math.sin(rotAng) * spread);

        const sizeScale =
          puff.baseScale *
          (isPop ? 1.0 : isFade ? 0.62 : 0.72) *
          (0.45 + 0.88 * easeOut) *
          (1 - u * 0.28);
        // Slightly squash skirt clouds horizontally so they hug the arena floor like rolling ink fog
        const yStretch = puff.tier === 'skirt' ? 0.78 : 1.06;
        puff.mesh.scale.set(
          Math.max(0.1, sizeScale),
          Math.max(0.1, sizeScale * yStretch),
          Math.max(0.1, sizeScale)
        );
        const pu = puff.mesh.material.uniforms;
        pu.uTime.value = time;
        pu.uTurbulence.value = isPop ? 0.22 : 0.14;
        pu.uRimColor.value.set(isPop ? (hit ? '#d8b4fe' : '#a855f7') : isFade ? '#8b5cf6' : '#c084fc');
        pu.uHot.value = hotGlow;
        pu.uAlpha.value = puffFadeIn * puffFadeOut * (isPop ? 0.92 : isFade ? 0.62 : 0.78);
      }

      // Spinning glowing shadow-shard embers (full burst on pop; subtle golden sparks on split)
      const shardU = Math.min(1, u / (isPop ? 0.72 : 0.55));
      for (let j = 0; j < vis.shards.length; j++) {
        const sh = vis.shards[j];
        if (isFade || shardU >= 1 || (!isPop && !sh.gold)) {
          sh.mesh.visible = false;
          continue;
        }
        sh.mesh.visible = true;
        const sEase = 1 - Math.pow(1 - shardU, 2.1);
        const ang = sh.ang + seed * Math.PI * 2 + (isPop ? 0.35 * sEase : 0.15 * sEase);
        const reach = (isPop ? burstRadius * 1.06 : 42) * sh.speed * sEase;
        const arcY = 16 + Math.sin(shardU * Math.PI) * (isPop ? sh.peakY : sh.peakY * 0.55);
        sh.mesh.position.set(Math.cos(ang) * reach, arcY, Math.sin(ang) * reach);
        sh.mesh.rotation.set(time * sh.spinX + j, time * sh.spinY, ang);
        const shrink = (1 - shardU * 0.75) * (isPop ? (hit ? 1.15 : 1.0) : 0.7);
        sh.mesh.scale.setScalar(Math.max(0.1, sh.baseScale * shrink));
        sh.mesh.material.opacity = (1 - shardU) * (isPop ? 0.95 : 0.75);
      }
    }
    for (let i = poofs.length; i < this.poofPool.length; i++) {
      this.poofPool[i].group.visible = false;
    }
  }

  public dispose(): void {
    for (const cat of this.catSlots) {
      if (cat) cat.dispose();
    }
    this.puffGeo.dispose();
    this.floorGeo.dispose();
    this.haloGeo.dispose();
    this.flashGeo.dispose();
    this.shardGeo.dispose();
    for (const p of this.poofPool) {
      p.floor.material.dispose();
      p.halo.material.dispose();
      p.coreFlash.material.dispose();
      for (const puff of p.puffs) {
        puff.mesh.material.dispose();
      }
      for (const sh of p.shards) {
        sh.mesh.material.dispose();
      }
    }
  }
}
