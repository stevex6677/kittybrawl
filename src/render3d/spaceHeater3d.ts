import * as THREE from 'three';
import { GameEngine } from '../engine';
import { spaceHeaterWarmth } from '../skills';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Didi's Space Heater ("小太阳暖气霸主") 3D prop + glowing warm circle:
 *
 * - A charming retro mini parabolic dish space heater ("小太阳") with cream pedestal base,
 *   rotary switch & red power LED, oscillating brushed-copper parabolic reflector dish,
 *   cherry-red molten quartz heating cone + concentric spiral coils, and dark wire grille cage.
 * - Real warm orange-red PointLight casting cozy red-orange illumination onto Didi & the floor.
 * - Custom GLSL warm circular floor zone showing the exact healing/energy radius, rotating
 *   warm sunbeam ticks, subtle shimmering heat waves, and a draining golden timer arc on the rim.
 * - Drifting warm ember motes rising lazily inside the warm ring.
 */

const MAX_HEATERS = 4;
const MOTES_PER_HEATER = 12;
const DISH_TILT_X = -0.34;
// Local offset (0, 4, 16) in dishTilt space rotated by DISH_TILT_X around X
const LIGHT_LOCAL_Y = 4 * Math.cos(DISH_TILT_X) - 16 * Math.sin(DISH_TILT_X);
const LIGHT_LOCAL_Z = 4 * Math.sin(DISH_TILT_X) + 16 * Math.cos(DISH_TILT_X);

function createWarmthZoneMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      uWarmth: { value: 0 },
      /** 0..1 fraction of heater duration remaining (drives the outer countdown rim arc) */
      uRemain: { value: 1 },
      /** Subtle owner color accent mixed softly into the outer ring */
      uOwnerColor: { value: new THREE.Color('#ff5964') },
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
      uniform float uWarmth;
      uniform float uRemain;
      uniform vec3 uOwnerColor;
      varying vec2 vUv;

      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);

        // Breathing warm radiant core right around the glowing red heater dish
        float breathe = 0.92 + 0.08 * sin(uTime * 3.4);
        float core = exp(-d * d * 4.5) * 0.46 * breathe;
        // Cozy warm floor glow filling the entire healing/energy circle
        float pool = (1.0 - smoothstep(0.0, 0.98, d)) * 0.26;

        // Gentle outward-drifting thermal heat ripples
        float ripple1 = smoothstep(0.055, 0.0, abs(fract(d * 2.4 - uTime * 0.42) - 0.5)) * (1.0 - d) * 0.18;

        // Soft radial sunbeam rays rotating lazily inside the circle
        float rays = pow(max(0.0, 0.5 + 0.5 * sin(ang * 12.0 + uTime * 0.7)), 3.0)
          * smoothstep(0.08, 0.35, d) * (1.0 - smoothstep(0.75, 0.98, d)) * 0.16;

        // Crisp circular boundary rim at exact radius (d = 0.965)
        float rimBase = smoothstep(0.03, 0.0, abs(d - 0.965));
        // Clockwise remaining-time arc starting from top (-Y in UV)
        float arcAngle = fract((atan(p.x, -p.y) / 6.2831853) + 1.0);
        float inArc = step(arcAngle, uRemain);
        float rim = rimBase * (0.34 + 0.66 * inArc);

        // Warm rotating sunbeam dashes just inside the rim
        float dashes = smoothstep(0.025, 0.0, abs(d - 0.91))
          * step(0.46, fract(ang / 6.2831853 * 24.0 - uTime * 0.24)) * 0.52;

        vec3 cherry = vec3(1.0, 0.22, 0.06);
        vec3 tangerine = vec3(1.0, 0.44, 0.1);
        vec3 gold = vec3(1.0, 0.78, 0.28);

        vec3 col = mix(tangerine, cherry, clamp(core * 2.0 + rimBase * 0.35, 0.0, 1.0));
        col = mix(col, gold, clamp(rays * 2.2 + dashes * 0.8 + rimBase * inArc * 0.3, 0.0, 1.0));
        col = mix(col, uOwnerColor, rimBase * 0.24);

        float a = (core + pool + ripple1 + rays + rim * 0.9 + dashes * 0.6) * uWarmth;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, clamp(a, 0.0, 0.92));
      }
    `,
  });
}

function createHeatConeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uWarmth: { value: 0 },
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
      uniform float uWarmth;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vView;
      void main() {
        float facing = pow(abs(dot(vN, vView)), 1.5);
        // vUv.y = 0 at narrow dish apex, 1 at far open mouth
        float axial = smoothstep(0.0, 0.14, vUv.y) * (1.0 - smoothstep(0.25, 1.0, vUv.y));
        float shimmer = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 7.0);
        float a = facing * axial * shimmer * 0.34 * uWarmth;
        if (a < 0.003) discard;
        vec3 col = mix(vec3(1.0, 0.32, 0.08), vec3(1.0, 0.72, 0.28), vUv.y);
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });
}

interface HeaterRig {
  container: THREE.Group;
  propGroup: THREE.Group;
  headPivot: THREE.Group;
  coilMat: THREE.MeshStandardMaterial;
  ledMat: THREE.MeshStandardMaterial;
  reflectorMat: THREE.MeshStandardMaterial;
  heatCone: THREE.Mesh<THREE.CylinderGeometry, THREE.ShaderMaterial>;
  pointLight: THREE.PointLight;
  zoneMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  motes: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[];
}

export class SpaceHeater3D {
  public readonly root = new THREE.Group();
  private readonly rigs: HeaterRig[] = [];
  private readonly sharedGeos: THREE.BufferGeometry[] = [];
  private readonly sharedMats: THREE.Material[] = [];

  private readonly zoneGeo: THREE.PlaneGeometry;
  private readonly coneGeo: THREE.CylinderGeometry;
  private readonly moteGeo: THREE.SphereGeometry;

  constructor() {
    this.root.name = 'space-heaters';

    this.zoneGeo = new THREE.PlaneGeometry(2, 2);
    this.zoneGeo.rotateX(-Math.PI / 2);
    // Open cone oriented along +Z (local forward of the dish head)
    this.coneGeo = new THREE.CylinderGeometry(18, 6.5, 42, 24, 1, true);
    this.coneGeo.rotateX(Math.PI / 2);
    this.coneGeo.translate(0, 0, 22);
    this.moteGeo = new THREE.SphereGeometry(1, 8, 6);
    this.sharedGeos.push(this.zoneGeo, this.coneGeo, this.moteGeo);

    // Shared geometries for the mini parabolic dish space heater ("小太阳")
    const baseFootGeo = new THREE.CylinderGeometry(11.5, 13.0, 2.6, 24);
    const baseTopGeo = new THREE.CylinderGeometry(8.2, 11.4, 2.4, 24);
    const knobGeo = new THREE.CylinderGeometry(1.4, 1.5, 1.4, 12);
    const ledGeo = new THREE.SphereGeometry(0.85, 8, 8);
    const neckGeo = new THREE.CylinderGeometry(2.1, 2.6, 11.5, 14);
    const jointGeo = new THREE.SphereGeometry(2.7, 12, 10);

    // Parabolic dish profile (open toward +Z)
    const dishPts: THREE.Vector2[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      const r = t * 12.2;
      const z = t * t * 5.6;
      dishPts.push(new THREE.Vector2(r, z));
    }
    const outerDishGeo = new THREE.LatheGeometry(dishPts, 28);
    outerDishGeo.rotateX(Math.PI / 2);

    const innerPts = dishPts.map((pt) => new THREE.Vector2(pt.x * 0.94, pt.y + 0.55));
    const innerDishGeo = new THREE.LatheGeometry(innerPts, 28);
    innerDishGeo.rotateX(Math.PI / 2);

    // Rim bezel around the dish lip
    const rimGeo = new THREE.TorusGeometry(12.2, 0.85, 10, 32);
    rimGeo.translate(0, 0, 5.6);

    // Glowing ceramic quartz core cone + concentric spiral coils
    const coreGeo = new THREE.ConeGeometry(2.6, 5.8, 16);
    coreGeo.rotateX(Math.PI / 2);
    coreGeo.translate(0, 0, 4.0);
    const coilInnerGeo = new THREE.TorusGeometry(3.8, 0.72, 10, 24);
    coilInnerGeo.translate(0, 0, 4.4);
    const coilOuterGeo = new THREE.TorusGeometry(6.8, 0.62, 10, 28);
    coilOuterGeo.translate(0, 0, 4.8);

    // Wire safety grille rings & curved front cap
    const grilleOuterGeo = new THREE.TorusGeometry(10.8, 0.28, 6, 28);
    grilleOuterGeo.translate(0, 0, 7.6);
    const grilleMidGeo = new THREE.TorusGeometry(7.2, 0.26, 6, 24);
    grilleMidGeo.translate(0, 0, 8.9);
    const grilleInnerGeo = new THREE.TorusGeometry(3.6, 0.26, 6, 18);
    grilleInnerGeo.translate(0, 0, 9.6);
    const grilleBadgeGeo = new THREE.CylinderGeometry(2.0, 2.0, 0.5, 16);
    grilleBadgeGeo.rotateX(Math.PI / 2);
    grilleBadgeGeo.translate(0, 0, 9.8);

    // Radial grille wire bar
    const spokeGeo = new THREE.CylinderGeometry(0.24, 0.24, 24.0, 6);
    spokeGeo.rotateZ(Math.PI / 2);
    spokeGeo.translate(0, 0, 7.6);

    this.sharedGeos.push(
      baseFootGeo,
      baseTopGeo,
      knobGeo,
      ledGeo,
      neckGeo,
      jointGeo,
      outerDishGeo,
      innerDishGeo,
      rimGeo,
      coreGeo,
      coilInnerGeo,
      coilOuterGeo,
      grilleOuterGeo,
      grilleMidGeo,
      grilleInnerGeo,
      grilleBadgeGeo,
      spokeGeo
    );

    const creamMat = new THREE.MeshStandardMaterial({
      color: '#f7eee1',
      roughness: 0.42,
      metalness: 0.04,
    });
    const baseDarkMat = new THREE.MeshStandardMaterial({
      color: '#3c3430',
      roughness: 0.75,
      metalness: 0.1,
    });
    const coralTrimMat = new THREE.MeshStandardMaterial({
      color: '#e85d3f',
      roughness: 0.36,
      metalness: 0.08,
    });
    const wireMat = new THREE.MeshStandardMaterial({
      color: '#524944',
      roughness: 0.38,
      metalness: 0.72,
    });
    this.sharedMats.push(creamMat, baseDarkMat, coralTrimMat, wireMat);

    for (let i = 0; i < MAX_HEATERS; i++) {
      const container = new THREE.Group();
      container.visible = false;

      // Floor warm circle
      const zoneMesh = new THREE.Mesh(this.zoneGeo, createWarmthZoneMaterial());
      zoneMesh.frustumCulled = false;
      zoneMesh.renderOrder = 3;
      container.add(zoneMesh);

      // Mini Space Heater physical 3D prop
      const propGroup = new THREE.Group();

      const foot = new THREE.Mesh(baseFootGeo, baseDarkMat);
      foot.position.y = 1.3;
      foot.castShadow = true;
      foot.receiveShadow = true;
      propGroup.add(foot);

      const baseTop = new THREE.Mesh(baseTopGeo, creamMat);
      baseTop.position.y = 3.5;
      baseTop.castShadow = true;
      baseTop.receiveShadow = true;
      propGroup.add(baseTop);

      const knob = new THREE.Mesh(knobGeo, coralTrimMat);
      knob.position.set(4.5, 4.9, 5.2);
      propGroup.add(knob);

      const ledMat = new THREE.MeshStandardMaterial({
        color: '#ff3b14',
        emissive: '#ff2a00',
        emissiveIntensity: 2.0,
        roughness: 0.25,
      });
      const led = new THREE.Mesh(ledGeo, ledMat);
      led.position.set(-4.0, 4.8, 5.6);
      propGroup.add(led);

      const neck = new THREE.Mesh(neckGeo, creamMat);
      neck.position.set(0, 9.8, -1.4);
      neck.rotation.x = 0.12;
      neck.castShadow = true;
      propGroup.add(neck);

      const joint = new THREE.Mesh(jointGeo, coralTrimMat);
      joint.position.set(0, 15.6, -0.5);
      propGroup.add(joint);

      // Oscillating parabolic dish head (tilted slightly upward so red glow shines clearly)
      const headPivot = new THREE.Group();
      headPivot.position.set(0, 18.8, 0.2);

      const dishTilt = new THREE.Group();
      dishTilt.rotation.x = DISH_TILT_X;
      headPivot.add(dishTilt);

      const outerDish = new THREE.Mesh(outerDishGeo, creamMat);
      outerDish.castShadow = true;
      outerDish.receiveShadow = true;
      dishTilt.add(outerDish);

      const reflectorMat = new THREE.MeshStandardMaterial({
        color: '#e5a474',
        emissive: '#ff4810',
        emissiveIntensity: 0.35,
        metalness: 0.68,
        roughness: 0.24,
        side: THREE.BackSide,
      });
      const innerDish = new THREE.Mesh(innerDishGeo, reflectorMat);
      dishTilt.add(innerDish);

      const rim = new THREE.Mesh(rimGeo, coralTrimMat);
      rim.castShadow = true;
      dishTilt.add(rim);

      const coilMat = new THREE.MeshStandardMaterial({
        color: '#ff521a',
        emissive: '#ff2f00',
        emissiveIntensity: 3.2,
        roughness: 0.3,
        metalness: 0.05,
      });
      dishTilt.add(
        new THREE.Mesh(coreGeo, coilMat),
        new THREE.Mesh(coilInnerGeo, coilMat),
        new THREE.Mesh(coilOuterGeo, coilMat)
      );

      // Classic wire safety cage
      dishTilt.add(
        new THREE.Mesh(grilleOuterGeo, wireMat),
        new THREE.Mesh(grilleMidGeo, wireMat),
        new THREE.Mesh(grilleInnerGeo, wireMat),
        new THREE.Mesh(grilleBadgeGeo, coralTrimMat)
      );
      for (let s = 0; s < 3; s++) {
        const spoke = new THREE.Mesh(spokeGeo, wireMat);
        spoke.rotation.z = (s * Math.PI) / 3;
        dishTilt.add(spoke);
      }

      // Soft additive red-orange radiant heat cone shining out from the dish
      const heatCone = new THREE.Mesh(this.coneGeo, createHeatConeMaterial());
      heatCone.renderOrder = 5;
      heatCone.frustumCulled = false;
      dishTilt.add(heatCone);

      // Real warm PointLight casting red-orange light onto Didi, allies & living room floor.
      // Attached directly to `this.root` (always visible, intensity=0 when inactive) instead of
      // the hidden `container`, so toggling a heater never changes Three.js's NUM_POINT_LIGHTS
      // define and never triggers a full-scene shader recompilation hitch on cast/expiry.
      const pointLight = new THREE.PointLight('#ff5a20', 0, 230, 1.6);
      this.root.add(pointLight);

      propGroup.add(headPivot);
      container.add(propGroup);

      // Rising warm golden-coral ember motes drifting inside the warm circle
      const motes: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
      for (let m = 0; m < MOTES_PER_HEATER; m++) {
        const mat = new THREE.MeshBasicMaterial({
          color: m % 2 === 0 ? '#ff7c3a' : '#ffdf78',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        });
        const mote = new THREE.Mesh(this.moteGeo, mat);
        mote.frustumCulled = false;
        mote.renderOrder = 4;
        container.add(mote);
        motes.push(mote);
      }

      this.root.add(container);
      this.rigs.push({
        container,
        propGroup,
        headPivot,
        coilMat,
        ledMat,
        reflectorMat,
        heatCone,
        pointLight,
        zoneMesh,
        motes,
      });
    }
  }

  public update(engine: GameEngine, time: number): void {
    const heaters = engine.spaceHeaters.slice(-MAX_HEATERS);
    for (let i = 0; i < MAX_HEATERS; i++) {
      const h = heaters[i];
      const rig = this.rigs[i];
      if (!h) {
        rig.container.visible = false;
        rig.pointLight.intensity = 0;
        continue;
      }

      const warmth = spaceHeaterWarmth(h.timer, h.duration);
      const remain = Math.max(0, Math.min(1, 1 - h.timer / Math.max(0.01, h.duration)));
      const surfY = Math.max(h.z, getArenaSurfaceY(engine.arena, h.pos.x, h.pos.y));

      // Pop-in spring bounce when placed, gentle shrink-away in final 0.35s
      const popIn = Math.min(1, h.timer / 0.24);
      const popBounce =
        popIn < 1
          ? 1 - Math.pow(1 - popIn, 3) + Math.sin(popIn * Math.PI) * 0.18
          : 1;
      const popOut = Math.min(1, Math.max(0, (h.duration - h.timer) / 0.35));
      const scale = popBounce * (0.2 + 0.8 * popOut);

      rig.container.visible = true;
      rig.container.position.set(h.pos.x, surfY, h.pos.y);

      rig.propGroup.scale.setScalar(scale);
      // Base faces toward the camera/arena along Didi's placement facing angle (Three.js +Z = +Y 2D)
      const baseYaw = Math.PI / 2 - h.facingAngle;
      rig.propGroup.rotation.y = baseYaw;

      // Gentle oscillating sweep just like a real "小太阳" dish space heater!
      const headYaw = Math.sin(h.timer * 1.45) * 0.48 * warmth;
      rig.headPivot.rotation.y = headYaw;

      // Molten cherry-red coil & reflector thermal glow with subtle living pulse
      const pulse = 0.9 + 0.1 * Math.sin(time * 6.5 + h.id);
      rig.coilMat.emissiveIntensity = 3.8 * warmth * pulse;
      rig.reflectorMat.emissiveIntensity = 0.65 * warmth * pulse;
      rig.ledMat.emissiveIntensity = 2.4 * warmth;
      // Gentle warm cherry-orange point light: illuminates the floor & fur rim without washing out dark coats
      const totalYaw = baseYaw + headYaw;
      rig.pointLight.position.set(
        h.pos.x + (Math.sin(baseYaw) * 0.2 + Math.sin(totalYaw) * LIGHT_LOCAL_Z) * scale,
        surfY + (18.8 + LIGHT_LOCAL_Y) * scale,
        h.pos.y + (Math.cos(baseYaw) * 0.2 + Math.cos(totalYaw) * LIGHT_LOCAL_Z) * scale
      );
      rig.pointLight.intensity = 65 * warmth * pulse;
      rig.pointLight.distance = Math.max(115, h.radius * 1.35);

      rig.heatCone.material.uniforms.uTime.value = time;
      rig.heatCone.material.uniforms.uWarmth.value = warmth;

      // Warm floor circle sized to exact healing/energy radius
      rig.zoneMesh.position.y = 1.3;
      rig.zoneMesh.scale.setScalar(h.radius);
      const zUni = rig.zoneMesh.material.uniforms;
      zUni.uTime.value = time;
      zUni.uWarmth.value = warmth;
      zUni.uRemain.value = remain;
      const owner = engine.players[h.ownerId];
      if (owner) {
        (zUni.uOwnerColor.value as THREE.Color).set(owner.color);
      }

      // Lazy rising warm golden-coral ember motes distributed around the warm circle
      for (let m = 0; m < MOTES_PER_HEATER; m++) {
        const mote = rig.motes[m];
        const cycle = ((time * 0.36 + m / MOTES_PER_HEATER + h.id * 0.17) % 1 + 1) % 1;
        const ang = m * 2.39996 + time * 0.25;
        const radial = h.radius * (0.18 + 0.72 * ((m * 0.37 + 0.19) % 1));
        const mx = Math.cos(ang) * radial + Math.sin(time * 2.1 + m) * 5;
        const mz = Math.sin(ang) * radial + Math.cos(time * 1.8 + m) * 5;
        const my = 4 + cycle * 48;
        mote.position.set(mx, my, mz);
        const env = Math.sin(cycle * Math.PI);
        const r = (1.6 + 1.4 * ((m * 0.53) % 1)) * (0.6 + 0.4 * env);
        mote.scale.setScalar(r);
        mote.material.opacity = env * warmth * 0.72;
      }
    }
  }

  /** Pre-compiles custom heater shaders so the first cast never hitches WebGL. */
  public prewarm(
    renderer: THREE.WebGLRenderer,
    camera: THREE.Camera,
    scene: THREE.Scene
  ): void {
    const rig = this.rigs[0];
    if (!rig) return;
    const prevVisible = rig.container.visible;
    rig.container.visible = true;
    renderer.compile(rig.container, camera, scene);
    rig.container.visible = prevVisible;
  }

  public dispose(): void {
    for (const g of this.sharedGeos) g.dispose();
    for (const m of this.sharedMats) m.dispose();
    for (const rig of this.rigs) {
      rig.coilMat.dispose();
      rig.ledMat.dispose();
      rig.reflectorMat.dispose();
      rig.heatCone.material.dispose();
      rig.zoneMesh.material.dispose();
      for (const mote of rig.motes) mote.material.dispose();
    }
  }
}
