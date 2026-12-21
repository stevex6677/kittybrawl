import * as THREE from 'three';
import { GameEngine, REVIVE_TRIGGER_RANGE } from '../engine';
import { MAX_PLAYERS } from '../types';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Diegetic 3D Map-Wide Teammate Revival Halo:
 *
 * Designed so revival progress is unmistakably readable from anywhere on the map
 * with ZERO numeric countdowns:
 *   1. Idle Downed Beacon: soft breathing dashed team-tinted floor ring marking the
 *      rescue trigger zone around a sleeping downed teammate.
 *   2. Active 10-Second Floor Progress Halo (custom GLSL):
 *      - Clockwise 360° luminous fill arc with 4 subtle quadrant ticks & a bright comet tip.
 *      - Color evolves organically with progress: mint-emerald -> warm gold -> sunlit white-gold.
 *      - Inner expanding life-pool & outward concentric healing ripples.
 *   3. Rising Vertical Light Curtain (open Fresnel cylinder):
 *      - Grows taller and brighter from 0% -> 100% so progress reads clearly even behind furniture.
 *   4. Orbiting Soul Motes + Flowing Lick-Tether Beads connecting reviver -> downed teammate.
 *   5. Crisp Event Flashes:
 *      - Attack interrupt: crimson-coral fractured shock ring.
 *      - Revive complete: radiant golden-white expanding halo bloom.
 */

const HALO_RADIUS = REVIVE_TRIGGER_RANGE + 8; // 90 world units (outer rim sits right around trigger radius)
const ORBIT_MOTE_COUNT = 8;
const TETHER_BEAD_COUNT = 5;

function createFloorHaloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uActive: { value: 0 },
      uIdleBeacon: { value: 0 },
      uInterrupt: { value: 0 },
      uComplete: { value: 0 },
      uTeamColor: { value: new THREE.Color('#ff5c72') },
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
      uniform float uActive;
      uniform float uIdleBeacon;
      uniform float uInterrupt;
      uniform float uComplete;
      uniform vec3 uTeamColor;
      varying vec2 vUv;

      const float TAU = 6.28318530718;

      vec3 progressColor(float p) {
        vec3 mint = vec3(0.24, 0.92, 0.66);
        vec3 gold = vec3(1.0, 0.78, 0.22);
        vec3 sunlit = vec3(1.0, 0.98, 0.78);
        vec3 c = mix(mint, gold, smoothstep(0.18, 0.72, p));
        return mix(c, sunlit, smoothstep(0.70, 1.0, p));
      }

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;

        // Clockwise angle [0..1) starting from north (-Y on floor plane)
        float cwAngle = fract((atan(p.x, -p.y) / TAU) + 1.0);
        float rawAng = atan(p.y, p.x);

        vec3 col = vec3(0.0);
        float alpha = 0.0;

        // 1. IDLE DOWNED RESCUE BEACON (gentle breathing dashed ring + soft pulse)
        if (uIdleBeacon > 0.005) {
          float breath = 0.68 + 0.32 * sin(uTime * 2.8);
          float guideRing = smoothstep(0.036, 0.0, abs(d - 0.84));
          float dash = smoothstep(0.32, 0.52, fract(rawAng / TAU * 16.0 + uTime * 0.14));
          float softPool = (1.0 - smoothstep(0.0, 0.78, d)) * 0.14 * breath;
          float innerPing = smoothstep(0.05, 0.0, abs(d - fract(uTime * 0.42) * 0.82)) * (1.0 - d) * 0.22;
          vec3 beaconCol = mix(uTeamColor, vec3(1.0, 0.92, 0.65), 0.42);
          float beaconA = (guideRing * dash * 0.58 * breath + softPool + innerPing) * uIdleBeacon;
          col += beaconCol * beaconA;
          alpha += beaconA;
        }

        // 2. ACTIVE 10-SECOND PROGRESS HALO (zero numbers — clear radial fill + expanding core)
        if (uActive > 0.005) {
          float prog = clamp(uProgress, 0.0, 1.0);
          vec3 pCol = progressColor(prog);
          float heartRate = mix(3.4, 9.5, prog * prog);
          float pulse = 0.88 + 0.12 * sin(uTime * heartRate);

          // Crisp dark backdrop ring track so the glowing progress arc pops on bright floors
          float trackBand = smoothstep(0.072, 0.036, abs(d - 0.85));
          float trackA = trackBand * 0.44 * uActive;
          col = mix(col, vec3(0.06, 0.08, 0.13), clamp(trackA, 0.0, 0.65));
          alpha = max(alpha, trackA);

          // Subtle 4 quadrant petal ticks on the ring track so players judge 25/50/75/100% instantly
          float qDist = min(min(abs(cwAngle - 0.0), abs(cwAngle - 1.0)),
                            min(abs(cwAngle - 0.25), min(abs(cwAngle - 0.5), abs(cwAngle - 0.75))));
          float qTick = smoothstep(0.011, 0.003, qDist) * smoothstep(0.095, 0.04, abs(d - 0.85));

          // Clockwise glowing radial fill arc (0 -> 360 deg)
          float ringCore = smoothstep(0.056, 0.016, abs(d - 0.85));
          float ringHalo = smoothstep(0.13, 0.02, abs(d - 0.85)) * 0.45;
          float inArc = smoothstep(prog + 0.006, prog - 0.006, cwAngle);
          // Guard near 0 so initial spark still reads cleanly
          inArc *= step(0.002, prog);

          // Bright comet spark right at the advancing progress tip
          float tipAngle = prog * TAU;
          vec2 tipPos = vec2(sin(tipAngle), -cos(tipAngle)) * 0.85;
          float tipGlow = exp(-dot(p - tipPos, p - tipPos) * 170.0) * smoothstep(0.005, 0.03, prog);

          // Inner expanding life pool (grows outward from sleeping cat toward the outer ring!)
          float fillR = mix(0.20, 0.80, prog);
          float lifePool = (1.0 - smoothstep(fillR * 0.35, fillR, d)) * (0.20 + 0.22 * prog) * pulse;
          float poolEdge = smoothstep(0.042, 0.0, abs(d - fillR)) * (0.35 + 0.4 * prog);

          // Concentric upward-feeling healing ripples
          float rippleWave = smoothstep(0.048, 0.0, abs(fract(d * 2.6 - uTime * (0.55 + prog * 0.55)) - 0.5))
            * smoothstep(0.08, 0.25, d) * (1.0 - smoothstep(0.68, 0.86, d)) * (0.14 + 0.16 * prog);

          // Subtle rotating sacred petal rays inside the ring
          float rays = pow(max(0.0, 0.5 + 0.5 * sin(rawAng * 8.0 - uTime * 1.1)), 4.0)
            * smoothstep(0.12, 0.35, d) * (1.0 - smoothstep(0.65, 0.84, d)) * (0.08 + 0.18 * prog);

          vec3 arcCol = mix(pCol, vec3(1.0), 0.25 * ringCore);
          vec3 activeCol = pCol * (lifePool + poolEdge + rippleWave + rays)
            + arcCol * (ringCore * inArc * 1.05 + ringHalo * inArc)
            + vec3(1.0, 0.98, 0.88) * (tipGlow * 1.25 + qTick * (0.26 + 0.45 * inArc));

          float activeA = (
            lifePool +
            poolEdge * 0.72 +
            rippleWave +
            rays +
            (ringCore * 0.95 + ringHalo * 0.6) * inArc +
            tipGlow * 0.95 +
            qTick * (0.22 + 0.4 * inArc)
          ) * uActive;

          col += activeCol;
          alpha += activeA;
        }

        // 3. INTERRUPT SHATTER FLASH (coral-crimson fractured wave when attacked!)
        if (uInterrupt > 0.005) {
          float t = 1.0 - uInterrupt; // 0 -> 1
          float expandR = mix(0.76, 0.98, t);
          float crack = 0.5 + 0.5 * sin(rawAng * 14.0 + t * 8.0);
          float brokenRing = smoothstep(0.075, 0.01, abs(d - expandR)) * smoothstep(0.28, 0.65, crack);
          float redFlash = (1.0 - smoothstep(0.0, 0.88, d)) * 0.34;
          float ia = (brokenRing * 1.15 + redFlash) * uInterrupt;
          col += vec3(1.0, 0.28, 0.28) * ia;
          alpha += ia;
        }

        // 4. REVIVE COMPLETE BLOOM (joyful golden-white shockwave!)
        if (uComplete > 0.005) {
          float t = 1.0 - uComplete; // 0 -> 1
          float waveR = mix(0.16, 0.98, 1.0 - pow(1.0 - t, 2.2));
          float ring = smoothstep(0.095, 0.01, abs(d - waveR));
          float burst = (1.0 - smoothstep(0.0, 0.75, d)) * 0.52 * uComplete;
          float ca = (ring * 1.1 + burst) * uComplete;
          vec3 compCol = mix(vec3(1.0, 0.86, 0.32), vec3(1.0, 1.0, 0.94), ring * 0.6 + uComplete * 0.4);
          col += compCol * ca;
          alpha += ca;
        }

        if (alpha < 0.005) discard;
        gl_FragColor = vec4(col / max(alpha, 0.65), clamp(alpha, 0.0, 0.94));
      }
    `,
  });
}

function createLightPillarMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uProgress: { value: 0 },
      uIntensity: { value: 0 },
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
      uniform float uProgress;
      uniform float uIntensity;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;

      void main() {
        float prog = clamp(uProgress, 0.0, 1.0);
        // Smooth vertical fade: grounded softly at bottom, feathered cleanly at top
        // vUv.y can overshoot 1.0 on multisampled edges; pow() of a negative is NaN, which bloom smears over the whole view.
        float vFade = smoothstep(0.0, 0.14, vUv.y) * pow(max(0.0, 1.0 - vUv.y), 1.45);
        // Gentle rising sacred shimmer ribbons
        float ribbons = 0.58 + 0.42 * sin(vUv.x * 37.6991 - uTime * 1.8 + vUv.y * 5.0);
        float riseWave = 0.7 + 0.3 * sin(vUv.y * 12.0 - uTime * (2.6 + prog * 2.4));

        // Soft edge highlight using Fresnel approximation
        float rim = 0.45 + 0.55 * (1.0 - abs(dot(normalize(vN), normalize(vView))));

        vec3 mint = vec3(0.28, 0.95, 0.70);
        vec3 gold = vec3(1.0, 0.80, 0.28);
        vec3 sunlit = vec3(1.0, 0.98, 0.82);
        vec3 col = mix(mint, gold, smoothstep(0.2, 0.72, prog));
        col = mix(col, sunlit, smoothstep(0.72, 1.0, prog) + vUv.y * 0.25);

        float a = vFade * ribbons * riseWave * rim * uIntensity * 0.36;
        if (a < 0.003) discard;
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
}

interface ReviveRig {
  container: THREE.Group;
  floorMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  pillarMesh: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  motes: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[];
  tetherBeads: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[];
  smoothActive: number;
  smoothIdle: number;
  smoothProgress: number;
}

const MAX_REVIVE_LIGHTS = 3;

export class ReviveAura3D {
  public readonly root = new THREE.Group();
  private readonly rigs: ReviveRig[] = [];
  private readonly lightPool: THREE.PointLight[] = [];
  private readonly floorGeo: THREE.PlaneGeometry;
  private readonly pillarGeo: THREE.CylinderGeometry;
  private readonly moteGeo: THREE.SphereGeometry;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly colorMint = new THREE.Color('#4ade80');
  private readonly colorGold = new THREE.Color('#fbbf24');
  private readonly colorSun = new THREE.Color('#fffbeb');
  private readonly workColor = new THREE.Color();

  constructor() {
    this.root.name = 'revive-auras';

    this.floorGeo = new THREE.PlaneGeometry(2, 2);
    this.floorGeo.rotateX(-Math.PI / 2);

    // Open vertical cylinder spanning y = [0..1], scaled dynamically per progress
    this.pillarGeo = new THREE.CylinderGeometry(1, 1.06, 1, 32, 1, true);
    this.pillarGeo.translate(0, 0.5, 0);

    this.moteGeo = new THREE.SphereGeometry(1, 8, 6);
    this.disposables.push(this.floorGeo, this.pillarGeo, this.moteGeo);

    // Fixed pool of always-visible PointLights directly on `this.root` (intensity=0 when idle)
    // so starting/stopping a revive never changes Three.js's NUM_POINT_LIGHTS shader define
    // and never triggers a multi-second full-scene shader recompilation hitch mid-match.
    for (let i = 0; i < MAX_REVIVE_LIGHTS; i++) {
      const light = new THREE.PointLight('#fde68a', 0, 210, 1.7);
      this.root.add(light);
      this.lightPool.push(light);
    }

    for (let i = 0; i < MAX_PLAYERS; i++) {
      this.rigs.push(this.createRig());
    }
  }

  private createRig(): ReviveRig {
    const container = new THREE.Group();
    container.visible = false;

    const floorMat = createFloorHaloMaterial();
    const floorMesh = new THREE.Mesh(this.floorGeo, floorMat);
    floorMesh.scale.set(HALO_RADIUS, 1, HALO_RADIUS);
    floorMesh.renderOrder = 2;
    container.add(floorMesh);
    this.disposables.push(floorMat);

    const pillarMat = createLightPillarMaterial();
    const pillarMesh = new THREE.Mesh(this.pillarGeo, pillarMat);
    pillarMesh.renderOrder = 5;
    pillarMesh.visible = false;
    container.add(pillarMesh);
    this.disposables.push(pillarMat);

    const motes: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
    for (let i = 0; i < ORBIT_MOTE_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#6ee7b7',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.disposables.push(mat);
      const m = new THREE.Mesh(this.moteGeo, mat);
      m.visible = false;
      container.add(m);
      motes.push(m);
    }

    const tetherBeads: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
    for (let i = 0; i < TETHER_BEAD_COUNT; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.disposables.push(mat);
      const b = new THREE.Mesh(this.moteGeo, mat);
      b.visible = false;
      this.root.add(b);
      tetherBeads.push(b);
    }

    this.root.add(container);
    return {
      container,
      floorMesh,
      pillarMesh,
      motes,
      tetherBeads,
      smoothActive: 0,
      smoothIdle: 0,
      smoothProgress: 0,
    };
  }

  public clearTransient(): void {
    for (const rig of this.rigs) {
      rig.container.visible = false;
      rig.pillarMesh.visible = false;
      rig.smoothActive = 0;
      rig.smoothIdle = 0;
      rig.smoothProgress = 0;
      for (const m of rig.motes) m.visible = false;
      for (const b of rig.tetherBeads) b.visible = false;
    }
    for (const pl of this.lightPool) {
      pl.intensity = 0;
    }
  }

  public update(engine: GameEngine, dt: number, time: number): void {
    const teamMode = engine.isTeamMode();
    const roundLive = engine.winnerId === null;
    const count = engine.players.length;
    const step = dt > 0 ? dt : 0.016;

    // Precompute which teams still have at least one living teammate able to rescue
    const teamHasLiving: [boolean, boolean] = [false, false];
    if (teamMode && roundLive) {
      for (const p of engine.players) {
        if (p.hp > 0 && p.team !== null) {
          teamHasLiving[p.team] = true;
        }
      }
    }

    const { colorMint, colorGold, colorSun, workColor } = this;
    const activeLights: Array<{
      x: number;
      y: number;
      z: number;
      r: number;
      g: number;
      b: number;
      intensity: number;
    }> = [];

    for (let i = 0; i < MAX_PLAYERS; i++) {
      const rig = this.rigs[i];
      if (i >= count || !teamMode) {
        rig.container.visible = false;
        for (const b of rig.tetherBeads) b.visible = false;
        continue;
      }

      const p = engine.players[i];
      const drowned = Boolean(p.waterpark?.fellInWater);
      const downedRevivable =
        roundLive &&
        p.hp <= 0 &&
        !drowned &&
        p.team !== null &&
        teamHasLiving[p.team];

      const beingRevived = downedRevivable && p.revivedById !== null && p.reviveProgress > 0;
      const idleDowned = downedRevivable && !beingRevived;
      const interruptFrac = Math.min(1, p.reviveInterruptFlashTimer / 0.65);
      const completeFrac = Math.min(1, p.reviveCompleteFlashTimer / 1.45);

      const targetActive = beingRevived ? 1 : 0;
      const targetIdle = idleDowned ? 1 : 0;
      rig.smoothActive += (targetActive - rig.smoothActive) * (1 - Math.exp(-step * (beingRevived ? 12 : 9)));
      rig.smoothIdle += (targetIdle - rig.smoothIdle) * (1 - Math.exp(-step * 6));
      if (beingRevived) {
        rig.smoothProgress += (p.reviveProgress - rig.smoothProgress) * (1 - Math.exp(-step * 18));
      } else if (rig.smoothActive < 0.02) {
        rig.smoothProgress = 0;
      }

      const showAny =
        rig.smoothActive > 0.01 ||
        rig.smoothIdle > 0.01 ||
        interruptFrac > 0.01 ||
        completeFrac > 0.01;

      rig.container.visible = showAny;
      if (!showAny) {
        rig.pillarMesh.visible = false;
        for (const m of rig.motes) m.visible = false;
        for (const b of rig.tetherBeads) b.visible = false;
        continue;
      }

      const floorY = Math.max(p.z, getArenaSurfaceY(engine.arena, p.pos.x, p.pos.y)) + 0.9;
      rig.container.position.set(p.pos.x, floorY, p.pos.y);

      const prog = Math.max(0, Math.min(1, rig.smoothProgress));
      const fu = rig.floorMesh.material.uniforms;
      fu.uTime.value = time;
      fu.uProgress.value = prog;
      fu.uActive.value = rig.smoothActive;
      fu.uIdleBeacon.value = rig.smoothIdle;
      fu.uInterrupt.value = interruptFrac;
      fu.uComplete.value = completeFrac;
      fu.uTeamColor.value.set(p.team === 1 ? '#60a5fa' : '#ff5c72');

      // Rising vertical light curtain (grows in height & radiance across the 10 seconds!)
      const pillarPower = Math.max(rig.smoothActive * (0.28 + 0.72 * prog), completeFrac * 1.15);
      rig.pillarMesh.visible = pillarPower > 0.02;
      if (rig.pillarMesh.visible) {
        const pillarR = completeFrac > 0.05 ? 44 + (1 - completeFrac) * 42 : 42 + prog * 18;
        const pillarH = completeFrac > 0.05 ? 115 * completeFrac + 25 : 22 + prog * 84;
        rig.pillarMesh.scale.set(pillarR, pillarH, pillarR);
        const pu = rig.pillarMesh.material.uniforms;
        pu.uTime.value = time;
        pu.uProgress.value = completeFrac > 0.05 ? 1 : prog;
        pu.uIntensity.value = pillarPower;
      }

      // Compute evolving color for motes & warm light
      if (prog < 0.6) {
        workColor.copy(colorMint).lerp(colorGold, prog / 0.6);
      } else {
        workColor.copy(colorGold).lerp(colorSun, (prog - 0.6) / 0.4);
      }

      // Orbiting rising soul motes around the downed cat
      const showMotes = rig.smoothActive > 0.04;
      for (let k = 0; k < rig.motes.length; k++) {
        const m = rig.motes[k];
        m.visible = showMotes;
        if (!showMotes) continue;
        const cycle = (time * (0.42 + prog * 0.36) + k / rig.motes.length) % 1;
        const spin = time * (1.25 + prog * 1.65) + (k * Math.PI * 2) / rig.motes.length;
        const rad = (48 + prog * 16) * (1 - cycle * 0.28);
        const rise = 4 + cycle * (32 + prog * 54);
        m.position.set(Math.cos(spin) * rad, rise, Math.sin(spin) * rad);
        const env = Math.sin(cycle * Math.PI);
        m.scale.setScalar((1.6 + prog * 1.5) * (0.55 + 0.55 * env));
        m.material.color.copy(workColor);
        m.material.opacity = env * (0.55 + 0.4 * prog) * rig.smoothActive;
      }

      // Flowing luminous tether beads from reviver -> downed teammate
      const reviver = beingRevived && p.revivedById !== null ? engine.players[p.revivedById] : null;
      const showTether = Boolean(reviver && reviver.hp > 0 && rig.smoothActive > 0.08);
      for (let k = 0; k < rig.tetherBeads.length; k++) {
        const bead = rig.tetherBeads[k];
        bead.visible = showTether;
        if (!showTether || !reviver) continue;
        const u = (time * (1.1 + prog * 0.7) + k / rig.tetherBeads.length) % 1;
        const revY = Math.max(reviver.z, getArenaSurfaceY(engine.arena, reviver.pos.x, reviver.pos.y)) + 16;
        const allyY = floorY + 11;
        const bx = THREE.MathUtils.lerp(reviver.pos.x, p.pos.x, u);
        const bz = THREE.MathUtils.lerp(reviver.pos.y, p.pos.y, u);
        const arcLift = Math.sin(u * Math.PI) * (14 + prog * 10);
        const by = THREE.MathUtils.lerp(revY, allyY, u) + arcLift;
        bead.position.set(bx, by, bz);
        const env = Math.sin(u * Math.PI);
        bead.scale.setScalar((1.4 + prog * 1.2) * (0.6 + 0.5 * env));
        bead.material.color.copy(workColor);
        bead.material.opacity = env * 0.82 * rig.smoothActive;
      }

      // Physical warm point light illuminating the licking cats (pooled on `this.root`)
      const lightStrength = Math.max(
        rig.smoothActive * (0.8 + prog * 2.4),
        completeFrac * 3.8
      );
      if (lightStrength > 0.05) {
        const c = completeFrac > 0.05 ? colorSun : workColor;
        activeLights.push({
          x: p.pos.x,
          y: floorY + 32,
          z: p.pos.y,
          r: c.r,
          g: c.g,
          b: c.b,
          intensity: lightStrength,
        });
      }
    }

    if (activeLights.length > MAX_REVIVE_LIGHTS) {
      activeLights.sort((a, b) => b.intensity - a.intensity);
    }
    for (let i = 0; i < MAX_REVIVE_LIGHTS; i++) {
      const pl = this.lightPool[i];
      const src = activeLights[i];
      if (src) {
        pl.position.set(src.x, src.y, src.z);
        pl.color.setRGB(src.r, src.g, src.b);
        pl.intensity = src.intensity;
      } else {
        pl.intensity = 0;
      }
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
