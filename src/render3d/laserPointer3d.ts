import * as THREE from 'three';
import { GameEngine } from '../engine';
import { laserBeats } from '../skills';
import { PlayerState, RectObstacle } from '../types';
import { getArenaSurfaceY } from './sceneBase3d';

/**
 * Hana's Laser Pointer visuals (one pooled rig per cat; hidden while not casting):
 *
 * - The pointer itself: a little pink-and-chrome pen clutched between her front paws, red LED tip.
 * - A faint red beam from the tip to the dot (real lasers are invisible, but it ties her to it).
 * - The red dot: hot white core, red disc, bloom-friendly glow sprite, hand-jitter, and a streaky
 *   motion trail (extra bright right after a flick).
 * - A dashed ring around the dot at the hook radius, so everyone can see where not to stand.
 * - Pushed onto a wall / solid furniture, the dot climbs up its face (no cat can reach it there —
 *   that's where they crash).
 */

const TRAIL_LEN = 18;

function radialTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.18, 'rgba(255,220,220,0.9)');
  grad.addColorStop(0.42, 'rgba(255,60,70,0.45)');
  grad.addColorStop(1, 'rgba(255,0,20,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    uniforms: {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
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
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        if (d > 1.0) discard;
        float ang = atan(p.y, p.x);
        // Marching dashes along the rim (the "attention" radius), plus a very faint fill
        float rim = smoothstep(0.022, 0.0, abs(d - 0.97));
        float dash = step(0.5, fract(ang / 6.2831853 * 36.0 + uTime * 0.6));
        float fill = (1.0 - smoothstep(0.6, 1.0, d)) * 0.035 + smoothstep(0.75, 0.97, d) * 0.05;
        // A slow scanning sweep, like a hunting gaze
        float sweep = pow(max(0.0, cos(ang - uTime * 2.4)), 24.0) * smoothstep(0.3, 0.97, d) * 0.22;
        float a = (rim * dash * 0.7 + fill + sweep) * uAlpha;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(1.0, 0.18, 0.24), a);
      }
    `,
  });
}

interface LaserRig {
  pointer: THREE.Group;
  led: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  beamGlow: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  dot: THREE.Group;
  core: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  disc: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  halo: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;
  glow: THREE.Sprite;
  ring: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  trail: THREE.Sprite[];
  trailPts: THREE.Vector3[];
  trailHead: number;
  trailCount: number;
  lastFlick: number;
  flickGlow: number;
  wasOn: boolean;
}

export class LaserPointer3D {
  public readonly root = new THREE.Group();
  private readonly glowTex: THREE.CanvasTexture;
  private readonly circleGeo = new THREE.CircleGeometry(1, 28);
  private readonly ringGeo: THREE.PlaneGeometry;
  private readonly beamGeo: THREE.CylinderGeometry;
  private readonly bodyGeo = new THREE.CylinderGeometry(1.25, 1.45, 11, 12);
  private readonly capGeo = new THREE.SphereGeometry(1.45, 12, 8);
  private readonly ledGeo = new THREE.SphereGeometry(0.95, 10, 8);
  private readonly clipGeo = new THREE.BoxGeometry(0.5, 5, 0.9);
  private readonly bodyMat = new THREE.MeshStandardMaterial({ color: 0xff8fbf, roughness: 0.35, metalness: 0.2 });
  private readonly chromeMat = new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.18, metalness: 0.9 });
  private readonly rigs: LaserRig[] = [];

  private readonly vA = new THREE.Vector3();
  private readonly vB = new THREE.Vector3();
  private readonly vDir = new THREE.Vector3();
  private readonly vUp = new THREE.Vector3(0, 1, 0);
  private readonly vZ = new THREE.Vector3(0, 0, 1);

  constructor() {
    this.root.name = 'laser-pointer';
    this.glowTex = radialTexture();
    this.ringGeo = new THREE.PlaneGeometry(2, 2);
    this.ringGeo.rotateX(-Math.PI / 2);
    // Unit beam along +Y from 0 to 1
    this.beamGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    this.beamGeo.translate(0, 0.5, 0);
  }

  private additive(color: THREE.ColorRepresentation, opacity = 1): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
  }

  private solid(color: THREE.ColorRepresentation, opacity: number, map?: THREE.Texture): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({
      color,
      map: map ?? null,
      transparent: true,
      opacity,
      depthWrite: false,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
  }

  private rigFor(i: number): LaserRig {
    while (this.rigs.length <= i) {
      // Pointer: body along +Y (tip at +Y)
      const pointer = new THREE.Group();
      const body = new THREE.Mesh(this.bodyGeo, this.bodyMat);
      const cap = new THREE.Mesh(this.capGeo, this.chromeMat);
      cap.position.y = -5.5;
      cap.scale.set(1, 0.6, 1);
      const nose = new THREE.Mesh(this.capGeo, this.chromeMat);
      nose.position.y = 5.6;
      nose.scale.set(0.9, 0.5, 0.9);
      const clip = new THREE.Mesh(this.clipGeo, this.chromeMat);
      clip.position.set(1.5, -1.5, 0);
      const led = new THREE.Mesh(this.ledGeo, new THREE.MeshBasicMaterial({ color: 0xff2030, toneMapped: false }));
      led.position.y = 6.1;
      pointer.add(body, cap, nose, clip, led);

      const beam = new THREE.Mesh(this.beamGeo, this.additive(0xff2a3a, 0.3));
      const beamGlow = new THREE.Mesh(this.beamGeo, this.additive(0xff1028, 0.08));

      const dot = new THREE.Group();
      // Normal (not additive) blending: additive red vanishes on a bright cream rug
      const halo = new THREE.Mesh(this.circleGeo, this.solid(0xff1428, 0.6, this.glowTex));
      const disc = new THREE.Mesh(this.circleGeo, this.solid(0xff0a1e, 1));
      const core = new THREE.Mesh(this.circleGeo, this.solid(0xfff4f4, 1));
      halo.position.z = 0.05;
      disc.position.z = 0.1;
      core.position.z = 0.15;
      dot.add(halo, disc, core);
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.glowTex,
          color: 0xff3a46,
          transparent: true,
          depthWrite: false,
          toneMapped: false,
        })
      );

      const ring = new THREE.Mesh(this.ringGeo, createRingMaterial());
      const trail: THREE.Sprite[] = [];
      const trailPts: THREE.Vector3[] = [];
      for (let k = 0; k < TRAIL_LEN; k++) {
        const sp = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: this.glowTex,
            color: 0xff1a2e,
            transparent: true,
            depthWrite: false,
            toneMapped: false,
          })
        );
        sp.visible = false;
        sp.renderOrder = 7;
        trail.push(sp);
        trailPts.push(new THREE.Vector3());
        this.root.add(sp);
      }

      for (const o of [pointer, beam, beamGlow, dot, glow, ring]) {
        o.visible = false;
        o.frustumCulled = false;
        this.root.add(o);
      }
      for (const m of [halo, disc, core]) m.frustumCulled = false;
      ring.renderOrder = 3;
      beamGlow.renderOrder = 6;
      beam.renderOrder = 6;
      dot.renderOrder = 8;
      glow.renderOrder = 9;
      this.rigs.push({
        pointer,
        led,
        beam,
        beamGlow,
        dot,
        core,
        disc,
        halo,
        glow,
        ring,
        trail,
        trailPts,
        trailHead: 0,
        trailCount: 0,
        lastFlick: 0,
        flickGlow: 0,
        wasOn: false,
      });
    }
    return this.rigs[i];
  }

  /**
   * Where the dot actually shows up: on the floor / a furniture top, or climbing the face of
   * a wall or solid piece of furniture it was pushed into (higher the further in it goes).
   */
  private placeDot(
    engine: GameEngine,
    p: PlayerState,
    outPos: THREE.Vector3,
    outNormal: THREE.Vector3
  ): void {
    const d = p.laserDot;
    let solid: RectObstacle | null = null;
    for (const obs of engine.arena.obstacles) {
      if (!obs.jumpable && d.x > obs.x && d.x < obs.x + obs.w && d.y > obs.y && d.y < obs.y + obs.h) {
        solid = obs;
        break;
      }
    }
    if (!solid) {
      const floorY = Math.max(p.laserDotZ, getArenaSurfaceY(engine.arena.id, d.x, d.y));
      // Clear of rugs (the living-room rug top sits ~1.5 above the boards)
      outPos.set(d.x, floorY + 2.4, d.y);
      outNormal.set(0, 1, 0);
      return;
    }
    const left = d.x - solid.x;
    const right = solid.x + solid.w - d.x;
    const top = d.y - solid.y;
    const bottom = solid.y + solid.h - d.y;
    const depth = Math.min(left, right, top, bottom);
    const climb = Math.min(70, 4 + depth * 2.4);
    if (depth === bottom) {
      outPos.set(d.x, climb, solid.y + solid.h + 0.6);
      outNormal.set(0, 0, 1);
    } else if (depth === top) {
      outPos.set(d.x, climb, solid.y - 0.6);
      outNormal.set(0, 0, -1);
    } else if (depth === left) {
      outPos.set(solid.x - 0.6, climb, d.y);
      outNormal.set(-1, 0, 0);
    } else {
      outPos.set(solid.x + solid.w + 0.6, climb, d.y);
      outNormal.set(1, 0, 0);
    }
  }

  /** `grips[i]` = world-space point between cat i's front paws (null = estimate from the body). */
  public update(engine: GameEngine, simDt: number, time: number, grips: (THREE.Vector3 | null)[]): void {
    const hookR = Math.max(40, engine.config.laserHookRadius);
    engine.players.forEach((p, i) => {
      const rig = this.rigFor(i);
      const active = p.skillActive === 'laser-pointer' && p.hp > 0;
      const b = laserBeats(active ? p.skillTimer : -1, p.skillDuration);

      // --- Pointer in her paws ---
      const hold = active ? b.hold : 0;
      rig.pointer.visible = hold > 0.02;
      const dotPos = this.vA;
      const normal = this.vB;
      this.placeDot(engine, p, dotPos, normal);
      // A slightly shaky hand
      const jx = Math.sin(time * 23.1 + i) * 0.35 + Math.sin(time * 41.7) * 0.2;
      const jz = Math.cos(time * 19.3 + i * 2) * 0.35 + Math.sin(time * 37.9) * 0.2;
      if (normal.y > 0.5) {
        dotPos.x += jx;
        dotPos.z += jz;
      } else {
        dotPos.y += jz;
        if (Math.abs(normal.x) > 0.5) dotPos.z += jx;
        else dotPos.x += jx;
      }

      const grip = grips[i] ?? null;
      const gripPos = new THREE.Vector3();
      if (grip) {
        gripPos.copy(grip);
      } else {
        gripPos.set(
          p.pos.x + Math.cos(p.facingAngle) * 11,
          p.z + 30,
          p.pos.y + Math.sin(p.facingAngle) * 11
        );
      }
      // Pointer axis: from the paws toward the dot
      this.vDir.copy(dotPos).sub(gripPos);
      const beamLen = this.vDir.length();
      if (beamLen > 1e-3) this.vDir.multiplyScalar(1 / beamLen);
      else this.vDir.set(0, -1, 0);
      if (rig.pointer.visible) {
        rig.pointer.position.copy(gripPos).addScaledVector(this.vDir, 1.5);
        rig.pointer.quaternion.setFromUnitVectors(this.vUp, this.vDir);
        // Pops in as she pulls it out
        rig.pointer.scale.setScalar(1.4 * (0.35 + 0.65 * hold));
        const ledOn = b.dot > 0.05 ? 1 : 0;
        rig.led.material.color.setRGB(0.4 + 2.6 * ledOn + 1.5 * b.click, 0.05 + 0.3 * b.click, 0.08 + 0.3 * b.click);
      }

      // --- Dot, beam, ring, trail ---
      const on = active && b.dot > 0.01;
      if (!on) {
        rig.dot.visible = false;
        rig.glow.visible = false;
        rig.beam.visible = false;
        rig.beamGlow.visible = false;
        rig.ring.visible = false;
        if (rig.wasOn) {
          rig.trailCount = 0;
          for (const sp of rig.trail) sp.visible = false;
        }
        rig.wasOn = false;
        rig.lastFlick = p.laserFlickCount;
        return;
      }
      if (!rig.wasOn) {
        rig.trailCount = 0;
        rig.lastFlick = p.laserFlickCount;
      }
      rig.wasOn = true;
      if (p.laserFlickCount !== rig.lastFlick) {
        rig.lastFlick = p.laserFlickCount;
        rig.flickGlow = 1;
      }
      rig.flickGlow = Math.max(0, rig.flickGlow - simDt * 3.5);

      const flicker = 0.9 + 0.1 * Math.sin(time * 61) * Math.sin(time * 17.3);
      const pulse = 1 + 0.12 * Math.sin(time * 9.5);
      rig.dot.visible = true;
      rig.dot.position.copy(dotPos);
      rig.dot.quaternion.setFromUnitVectors(this.vZ, normal);
      rig.dot.scale.setScalar(b.dot);
      rig.core.scale.setScalar(1.8);
      rig.disc.scale.setScalar(4.2 * pulse);
      rig.halo.scale.setScalar(13 * pulse * (1 + 0.4 * rig.flickGlow));
      rig.disc.material.opacity = flicker;
      rig.halo.material.opacity = 0.7 * flicker;

      rig.glow.visible = true;
      rig.glow.position.copy(dotPos).addScaledVector(normal, 1.5);
      const gs = (26 + 6 * Math.sin(time * 9.5) + 14 * rig.flickGlow) * b.dot;
      rig.glow.scale.set(gs, gs, 1);
      rig.glow.material.opacity = 0.55 * flicker;

      // Faint beam from the LED to the dot
      const tip = gripPos.clone().addScaledVector(this.vDir, 10);
      const seg = dotPos.clone().sub(tip);
      const segLen = seg.length();
      if (segLen > 2) {
        seg.multiplyScalar(1 / segLen);
        for (const [m, r, a] of [
          [rig.beam, 0.32, 0.32],
          [rig.beamGlow, 1.5, 0.07],
        ] as const) {
          m.visible = true;
          m.position.copy(tip);
          m.quaternion.setFromUnitVectors(this.vUp, seg);
          m.scale.set(r, segLen, r);
          m.material.opacity = a * b.dot * flicker;
        }
      } else {
        rig.beam.visible = false;
        rig.beamGlow.visible = false;
      }

      // Hook radius ring on the floor around the dot
      rig.ring.visible = b.live;
      if (b.live) {
        const floorY = getArenaSurfaceY(engine.arena.id, p.laserDot.x, p.laserDot.y);
        rig.ring.position.set(p.laserDot.x, floorY + 1.9, p.laserDot.y);
        rig.ring.scale.setScalar(hookR);
        rig.ring.material.uniforms.uTime.value = time;
        rig.ring.material.uniforms.uAlpha.value = b.dot * 0.9;
      }

      // Motion trail: newest at the head, fading out behind
      const last = rig.trailCount > 0 ? rig.trailPts[(rig.trailHead + TRAIL_LEN - 1) % TRAIL_LEN] : null;
      if (!last || last.distanceToSquared(dotPos) > 4) {
        rig.trailPts[rig.trailHead].copy(dotPos).addScaledVector(normal, 0.8);
        rig.trailHead = (rig.trailHead + 1) % TRAIL_LEN;
        rig.trailCount = Math.min(TRAIL_LEN, rig.trailCount + 1);
      }
      for (let k = 0; k < TRAIL_LEN; k++) {
        const sp = rig.trail[k];
        if (k >= rig.trailCount) {
          sp.visible = false;
          continue;
        }
        const idx = (rig.trailHead + TRAIL_LEN - 1 - k) % TRAIL_LEN;
        const age = k / TRAIL_LEN;
        sp.visible = true;
        sp.position.copy(rig.trailPts[idx]);
        const size = (9 - 6 * age) * b.dot * (1 + 0.5 * rig.flickGlow);
        sp.scale.set(size, size, 1);
        sp.material.opacity = (1 - age) * (0.32 + 0.5 * rig.flickGlow) * b.dot;
      }
      // The trail slowly catches up when the dot sits still
      if (last && last.distanceToSquared(dotPos) <= 4 && rig.trailCount > 1) {
        rig.trailCount = Math.max(1, rig.trailCount - 1);
      }
    });
  }

  public dispose(): void {
    this.glowTex.dispose();
    this.circleGeo.dispose();
    this.ringGeo.dispose();
    this.beamGeo.dispose();
    this.bodyGeo.dispose();
    this.capGeo.dispose();
    this.ledGeo.dispose();
    this.clipGeo.dispose();
    this.bodyMat.dispose();
    this.chromeMat.dispose();
    for (const r of this.rigs) {
      r.led.material.dispose();
      r.beam.material.dispose();
      r.beamGlow.material.dispose();
      r.core.material.dispose();
      r.disc.material.dispose();
      r.halo.material.dispose();
      r.glow.material.dispose();
      r.ring.material.dispose();
      for (const sp of r.trail) sp.material.dispose();
    }
  }
}
