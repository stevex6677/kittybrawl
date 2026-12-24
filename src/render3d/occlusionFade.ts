import * as THREE from 'three';
import type { GameEngine } from '../engine';
import type { PlayerState, RectObstacle, Vec2 } from '../types';

// Matches the 46.5° oblique camera pitch in `camera.ts` (`cot(46.5°) ≈ 0.94896`).
const COT_PITCH = 1 / Math.tan(THREE.MathUtils.degToRad(46.5));

const MAX_OCC_CATS = 16;
const DEFAULT_MIN_ALPHA = 0.42;
const MIN_ALLOWED_ALPHA = 0.38;
const PASS2_DEPTH_ORDER = 20;
const PASS2_VEIL_ORDER = 21;

type OccShaderMode = 'opaque' | 'depth' | 'veil' | 'transparent';

interface OccUniforms {
  uOccCount: { value: number };
  uOccRays: { value: THREE.Vector4[] };
  uOccParams: { value: THREE.Vector4[] };
  uOccMinAlpha: { value: number };
}

interface BoxZone {
  kind: 'box';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  padX: number;
}

export interface OrientedBoxSpec {
  cx: number;
  cy: number;
  length: number;
  width: number;
  angle: number;
  minY: number;
  maxY: number;
}

interface OrientedBoxZone extends OrientedBoxSpec {
  kind: 'oriented-box';
  cosA: number;
  sinA: number;
  halfLen: number;
  halfW: number;
  pad: number;
}

export interface CurveSlice {
  x: number;
  y: number;
  z: number;
  r: number;
}

interface CurveZone {
  kind: 'curve';
  slices: CurveSlice[];
  ignoreTunnelId?: string;
}

interface TrackedCatSlot {
  x: number;
  y: number;
  z: number;
  innerR: number;
  outerR: number;
  weight: number;
}

interface EmissiveSyncPair {
  src: THREE.MeshStandardMaterial;
  veil: THREE.MeshStandardMaterial;
}

interface OccluderEntry {
  zone: BoxZone | OrientedBoxZone | CurveZone;
  uniforms: OccUniforms;
  overlayMeshes: THREE.Object3D[];
  ownedMats: THREE.Material[];
  emissiveSync: EmissiveSyncPair[];
  tracked: Map<string, TrackedCatSlot>;
  active: boolean;
}

interface ActiveCatSample {
  key: string;
  pos: Vec2;
  z: number;
  cx: number;
  cy: number;
  cz: number;
  innerR: number;
  outerR: number;
  tunnelId: string | null;
}

const OCC_FRAG_HELPER = /* glsl */ `
const int OCC_MAX_CATS = ${MAX_OCC_CATS};
uniform int uOccCount;
uniform vec4 uOccRays[OCC_MAX_CATS];    // xyz = unit rayDir from camera to cat, w = catDist
uniform vec4 uOccParams[OCC_MAX_CATS];  // x = weight, y = innerR, z = outerR, w = unused
uniform float uOccMinAlpha;
varying vec3 vOccWorldPos;

float evalOccCutoutMask(vec3 worldPos) {
  float mask = 0.0;
  vec3 toFrag = worldPos - cameraPosition;
  for (int i = 0; i < OCC_MAX_CATS; i++) {
    if (i >= uOccCount) break;
    vec4 prm = uOccParams[i];
    if (prm.x <= 0.001) continue;

    vec4 ray = uOccRays[i];
    float proj = dot(toFrag, ray.xyz);

    // Only fade geometry strictly between the camera and the occluded cat
    float depthMask = smoothstep(-6.0, 10.0, ray.w - proj);
    if (depthMask <= 0.001) continue;

    vec3 perpVec = toFrag - ray.xyz * proj;
    float perpDist = length(perpVec);

    // Localized circular window slightly larger than the cat with a soft feathered edge
    float radialMask = 1.0 - smoothstep(prm.y, prm.z, perpDist);
    mask = max(mask, radialMask * depthMask * prm.x);
  }
  return mask;
}
`;

function createOccUniforms(minAlpha: number): OccUniforms {
  return {
    uOccCount: { value: 0 },
    uOccRays: {
      value: Array.from({ length: MAX_OCC_CATS }, () => new THREE.Vector4(0, -0.725, -0.688, 1000)),
    },
    uOccParams: {
      value: Array.from({ length: MAX_OCC_CATS }, () => new THREE.Vector4(0, 46, 72, 0)),
    },
    uOccMinAlpha: { value: Math.max(MIN_ALLOWED_ALPHA, Math.min(0.85, minAlpha)) },
  };
}

function patchOcclusionMaterial(
  mat: THREE.Material,
  mode: OccShaderMode,
  uniforms: OccUniforms
): void {
  const prevCacheKey = mat.customProgramCacheKey?.bind(mat);
  const tag = `occ-cutout-${mode}-v1`;
  mat.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey() : '';
    return base ? `${base}|${tag}` : tag;
  };

  mat.userData.customShader = mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile;
  const prevCompile = mat.onBeforeCompile?.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    if (prevCompile) prevCompile(shader, renderer);
    shader.uniforms.uOccCount = uniforms.uOccCount;
    shader.uniforms.uOccRays = uniforms.uOccRays;
    shader.uniforms.uOccParams = uniforms.uOccParams;
    shader.uniforms.uOccMinAlpha = uniforms.uOccMinAlpha;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying vec3 vOccWorldPos;
        `
      )
      .replace(
        '#include <worldpos_vertex>',
        /* glsl */ `
        #include <worldpos_vertex>
        vec4 occWorldPos = vec4( transformed, 1.0 );
        #ifdef USE_BATCHING
          occWorldPos = batchingMatrix * occWorldPos;
        #endif
        #ifdef USE_INSTANCING
          occWorldPos = instanceMatrix * occWorldPos;
        #endif
        occWorldPos = modelMatrix * occWorldPos;
        vOccWorldPos = occWorldPos.xyz;
        `
      );

    let fragBody: string;
    if (mode === 'opaque') {
      fragBody = /* glsl */ `
        #include <color_fragment>
        if (uOccCount > 0) {
          if (evalOccCutoutMask(vOccWorldPos) > 0.002) discard;
        }
      `;
    } else if (mode === 'depth') {
      fragBody = /* glsl */ `
        #include <color_fragment>
        if (uOccCount == 0) discard;
        if (evalOccCutoutMask(vOccWorldPos) <= 0.001) discard;
      `;
    } else if (mode === 'veil') {
      fragBody = /* glsl */ `
        #include <color_fragment>
        if (uOccCount == 0) discard;
        float occMask = evalOccCutoutMask(vOccWorldPos);
        if (occMask <= 0.001) discard;
        diffuseColor.a *= mix(1.0, uOccMinAlpha, occMask);
      `;
    } else {
      fragBody = /* glsl */ `
        #include <color_fragment>
        if (uOccCount > 0) {
          float occMask = evalOccCutoutMask(vOccWorldPos);
          diffuseColor.a *= mix(1.0, uOccMinAlpha, occMask);
        }
      `;
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        ${OCC_FRAG_HELPER}
        `
      )
      .replace('#include <color_fragment>', fragBody);
  };

  mat.needsUpdate = true;
}

function isOpaqueMaterial(mat: THREE.Material): boolean {
  return !mat.transparent && mat.opacity >= 0.999;
}

function makeDepthPrepassMaterial(
  orig: THREE.Material,
  uniforms: OccUniforms
): THREE.MeshBasicMaterial {
  const m = orig as THREE.MeshStandardMaterial;
  const depthMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    transparent: true,
    side: orig.side,
    alphaTest: orig.alphaTest,
    alphaMap: m.alphaMap ?? null,
    map: orig.alphaTest > 0 ? (m.map ?? null) : null,
  });
  patchOcclusionMaterial(depthMat, 'depth', uniforms);
  return depthMat;
}

function makeVeilMaterial(orig: THREE.Material, uniforms: OccUniforms): THREE.Material {
  const veil = orig.clone();
  veil.transparent = true;
  veil.depthWrite = false;
  veil.depthTest = true;
  veil.depthFunc = THREE.LessEqualDepth;
  veil.polygonOffset = true;
  veil.polygonOffsetFactor = -0.25;
  veil.polygonOffsetUnits = -1;
  patchOcclusionMaterial(veil, 'veil', uniforms);
  return veil;
}

function makeSkipMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    visible: false,
    colorWrite: false,
    depthWrite: false,
    transparent: true,
  });
}

function createOverlayMesh(
  origMesh: THREE.Mesh,
  mat: THREE.Material | THREE.Material[],
  renderOrder: number,
  receiveShadow: boolean
): THREE.Object3D {
  let overlay: THREE.Mesh;
  if (origMesh instanceof THREE.InstancedMesh) {
    const inst = new THREE.InstancedMesh(origMesh.geometry, mat, origMesh.count);
    inst.instanceMatrix = origMesh.instanceMatrix;
    inst.instanceColor = origMesh.instanceColor;
    overlay = inst;
  } else {
    overlay = new THREE.Mesh(origMesh.geometry, mat);
  }
  overlay.castShadow = false;
  overlay.receiveShadow = receiveShadow;
  overlay.renderOrder = renderOrder;
  overlay.frustumCulled = origMesh.frustumCulled;
  overlay.visible = false;
  overlay.matrixAutoUpdate = false;
  overlay.userData.__occOverlay = true;
  origMesh.add(overlay);
  return overlay;
}

function sampleCat(key: string, p: PlayerState): ActiveCatSample {
  const radScale = Math.max(1.0, p.radius / 22);
  const inKayak = p.waterpark !== undefined && p.waterpark.kayakId !== null;
  const innerR = (inKayak ? 54 : 46) * radScale;
  const outerR = (inKayak ? 82 : 72) * radScale;
  const centerY = (inKayak ? 24 : 22) * radScale;
  return {
    key,
    pos: p.pos,
    z: p.z,
    cx: p.pos.x,
    cy: p.z + centerY,
    cz: p.pos.y,
    innerR,
    outerR,
    tunnelId: p.tunnelState ? p.tunnelState.tunnelId : null,
  };
}

/**
 * Shared 46.5° camera-occlusion localized semi-transparency fader for 3D arena props & structures.
 *
 * Whenever any active cat is visually hidden behind or underneath a registered structure
 * (sofas, tall cat castles, long curved tunnels, elevated treehouse decks & sky bridges,
 * kitchen islands/tables, breakwater walls, room dividers, etc.), ONLY the localized circular
 * region slightly larger than the cat along the camera sightline smoothly turns semi-transparent.
 *
 * Uses a two-pass front-surface depth pre-pass for opaque structures so:
 *  - Regions of large objects away from the cat remain 100% solid & Z-buffered.
 *  - The semi-transparent window renders only the single frontmost surface (zero internal
 *    mesh bleed-through or double-stacking ghost artifacts).
 *  - Cats standing in front of or on top of the structure stay 100% solid.
 */
export interface BoxOccluderHandle {
  setBounds(obs: Pick<RectObstacle, 'x' | 'y' | 'w' | 'h'>, maxY?: number): void;
}

export class OcclusionFader {
  private static readonly sharedCamPos = new THREE.Vector3(600, 1350, 1750);

  /** Updates the active camera position once per frame so per-cat sightline rays are precomputed on CPU. */
  public static setCameraPosition(pos: THREE.Vector3): void {
    OcclusionFader.sharedCamPos.copy(pos);
  }

  private readonly entries: OccluderEntry[] = [];
  private readonly catSamples: ActiveCatSample[] = [];
  private readonly occludingKeys = new Set<string>();

  /**
   * Registers an axis-aligned obstacle/structure covering `[obs.x..obs.x+obs.w]`,
   * `[minY..maxY]` (vertical height), and `[obs.y..obs.y+obs.h]` (floor Z).
   */
  public addBox(
    objects: THREE.Object3D | THREE.Object3D[],
    obs: Pick<RectObstacle, 'x' | 'y' | 'w' | 'h'>,
    maxY: number,
    options?: {
      minY?: number;
      minAlpha?: number;
      padX?: number;
    }
  ): BoxOccluderHandle | null {
    const uniforms = createOccUniforms(options?.minAlpha ?? DEFAULT_MIN_ALPHA);
    const built = this.setupObjects(Array.isArray(objects) ? objects : [objects], uniforms);
    if (!built) return null;
    const zone: BoxZone = {
      kind: 'box',
      minX: obs.x,
      maxX: obs.x + obs.w,
      minY: options?.minY ?? 0,
      maxY,
      minZ: obs.y,
      maxZ: obs.y + obs.h,
      padX: options?.padX ?? 28,
    };
    this.entries.push({
      zone,
      uniforms,
      overlayMeshes: built.overlayMeshes,
      ownedMats: built.ownedMats,
      emissiveSync: built.emissiveSync,
      tracked: new Map(),
      active: false,
    });
    return {
      setBounds(nextObs, nextMaxY) {
        zone.minX = nextObs.x;
        zone.maxX = nextObs.x + nextObs.w;
        zone.minZ = nextObs.y;
        zone.maxZ = nextObs.y + nextObs.h;
        if (nextMaxY !== undefined) zone.maxY = nextMaxY;
      },
    };
  }

  /**
   * Registers a rotated box structure (e.g. elevated treehouse sky bridges) so any cat
   * occluded behind/under it opens a localized semi-transparent window along the span.
   */
  public addOrientedBox(
    objects: THREE.Object3D | THREE.Object3D[],
    spec: OrientedBoxSpec,
    options?: {
      minAlpha?: number;
      pad?: number;
    }
  ): void {
    const uniforms = createOccUniforms(options?.minAlpha ?? DEFAULT_MIN_ALPHA);
    const built = this.setupObjects(Array.isArray(objects) ? objects : [objects], uniforms);
    if (!built) return;
    this.entries.push({
      zone: {
        kind: 'oriented-box',
        ...spec,
        cosA: Math.cos(spec.angle),
        sinA: Math.sin(spec.angle),
        halfLen: spec.length * 0.5,
        halfW: spec.width * 0.5,
        pad: options?.pad ?? 28,
      },
      uniforms,
      overlayMeshes: built.overlayMeshes,
      ownedMats: built.ownedMats,
      emissiveSync: built.emissiveSync,
      tracked: new Map(),
      active: false,
    });
  }

  /**
   * Registers a curved 3D tube/tunnel sampled along its centerline so any cat
   * occluded behind or under any segment opens a localized semi-transparent window.
   */
  public addCurve(
    objects: THREE.Object3D | THREE.Object3D[],
    slices: CurveSlice[],
    options?: {
      minAlpha?: number;
      ignoreTunnelId?: string;
    }
  ): void {
    if (slices.length === 0) return;
    const uniforms = createOccUniforms(options?.minAlpha ?? DEFAULT_MIN_ALPHA);
    const built = this.setupObjects(Array.isArray(objects) ? objects : [objects], uniforms);
    if (!built) return;
    this.entries.push({
      zone: {
        kind: 'curve',
        slices,
        ignoreTunnelId: options?.ignoreTunnelId,
      },
      uniforms,
      overlayMeshes: built.overlayMeshes,
      ownedMats: built.ownedMats,
      emissiveSync: built.emissiveSync,
      tracked: new Map(),
      active: false,
    });
  }

  private setupObjects(
    roots: THREE.Object3D[],
    uniforms: OccUniforms
  ): {
    overlayMeshes: THREE.Object3D[];
    ownedMats: THREE.Material[];
    emissiveSync: EmissiveSyncPair[];
  } | null {
    // Collect original meshes BEFORE attaching Pass 2 overlay children so traverse never visits overlays.
    const meshes: THREE.Mesh[] = [];
    const visited = new Set<THREE.Mesh>();
    for (const root of roots) {
      root.traverse((node) => {
        if (node instanceof THREE.Mesh && !node.userData.__occOverlay && !visited.has(node)) {
          visited.add(node);
          meshes.push(node);
        }
      });
    }
    if (meshes.length === 0) return null;

    const pass1ByOrig = new Map<THREE.Material, THREE.Material>();
    const depthByOrig = new Map<THREE.Material, THREE.Material>();
    const depthByKey = new Map<string, THREE.MeshBasicMaterial>();
    const veilByOrig = new Map<THREE.Material, THREE.Material>();
    const ownedMats: THREE.Material[] = [];
    const overlayMeshes: THREE.Object3D[] = [];
    const emissiveSync: EmissiveSyncPair[] = [];
    let skipMat: THREE.MeshBasicMaterial | null = null;
    let touchedAny = false;

    const getDepthMat = (orig: THREE.Material): THREE.MeshBasicMaterial => {
      const m = orig as THREE.MeshStandardMaterial;
      const key = `${orig.side}|${orig.alphaTest}|${m.alphaMap?.id ?? 0}|${orig.alphaTest > 0 ? (m.map?.id ?? 0) : 0}`;
      let dm = depthByKey.get(key);
      if (!dm) {
        dm = makeDepthPrepassMaterial(orig, uniforms);
        depthByKey.set(key, dm);
        ownedMats.push(dm);
      }
      return dm;
    };

    const getSkipMat = (): THREE.MeshBasicMaterial => {
      if (!skipMat) {
        skipMat = makeSkipMaterial();
        ownedMats.push(skipMat);
      }
      return skipMat;
    };

    const prepareMat = (
      orig: THREE.Material
    ): {
      pass1: THREE.Material;
      depth: THREE.Material | null;
      veil: THREE.Material | null;
    } => {
      // Skip purely additive glow halos so they keep their subtle blend state intact
      if (orig.blending === THREE.AdditiveBlending) {
        return { pass1: orig, depth: null, veil: null };
      }

      touchedAny = true;
      const opaque = isOpaqueMaterial(orig);
      let pass1 = pass1ByOrig.get(orig);
      if (!pass1) {
        if (orig.userData?.fadeOwned && !orig.userData.__occPatched) {
          orig.userData.__occPatched = true;
          pass1 = orig;
        } else {
          pass1 = orig.clone();
          ownedMats.push(pass1);
        }
        // Create veil BEFORE patching `orig` if `pass1 === orig`, so veil doesn't inherit Pass 1's shader hook
        if (opaque) {
          const depth = getDepthMat(orig);
          const veil = makeVeilMaterial(orig, uniforms);
          ownedMats.push(veil);
          depthByOrig.set(orig, depth);
          veilByOrig.set(orig, veil);
          if (
            orig.userData?.fadeOwned &&
            pass1 instanceof THREE.MeshStandardMaterial &&
            veil instanceof THREE.MeshStandardMaterial
          ) {
            emissiveSync.push({ src: pass1, veil });
          }
        }
        patchOcclusionMaterial(pass1, opaque ? 'opaque' : 'transparent', uniforms);
        pass1ByOrig.set(orig, pass1);
      }

      return {
        pass1,
        depth: depthByOrig.get(orig) ?? null,
        veil: veilByOrig.get(orig) ?? null,
      };
    };

    for (const mesh of meshes) {
      if (Array.isArray(mesh.material)) {
        const nextPass1: THREE.Material[] = [];
        const depthArr: THREE.Material[] = [];
        const veilArr: THREE.Material[] = [];
        let hasOpaqueSlot = false;
        for (const orig of mesh.material) {
          const res = prepareMat(orig);
          nextPass1.push(res.pass1);
          if (res.depth && res.veil) {
            hasOpaqueSlot = true;
            depthArr.push(res.depth);
            veilArr.push(res.veil);
          } else {
            const sk = getSkipMat();
            depthArr.push(sk);
            veilArr.push(sk);
          }
        }
        mesh.material = nextPass1;
        if (hasOpaqueSlot) {
          overlayMeshes.push(
            createOverlayMesh(mesh, depthArr, PASS2_DEPTH_ORDER, false),
            createOverlayMesh(mesh, veilArr, PASS2_VEIL_ORDER, mesh.receiveShadow)
          );
        }
      } else if (mesh.material) {
        const res = prepareMat(mesh.material);
        mesh.material = res.pass1;
        if (res.depth && res.veil) {
          overlayMeshes.push(
            createOverlayMesh(mesh, res.depth, PASS2_DEPTH_ORDER, false),
            createOverlayMesh(mesh, res.veil, PASS2_VEIL_ORDER, mesh.receiveShadow)
          );
        }
      }
    }

    if (!touchedAny) return null;
    return { overlayMeshes, ownedMats, emissiveSync };
  }

  private isCatOccludedByBox(pos: Vec2, z: number, box: BoxZone): boolean {
    // Cats standing on top of or above the structure are never hidden by it
    if (box.maxY <= z + 24) return false;
    if (pos.x < box.minX - box.padX || pos.x > box.maxX + box.padX) return false;

    const yFeet = z + 8;
    const yHead = z + 44;
    const zMin = box.minZ - (box.maxY - yFeet) * COT_PITCH - 24;
    const zMax =
      box.minY > yHead
        ? box.maxZ - (box.minY - yHead) * COT_PITCH + 14
        : box.maxZ - 4;
    return pos.y >= zMin && pos.y <= zMax;
  }

  private isCatOccludedByOrientedBox(pos: Vec2, z: number, box: OrientedBoxZone): boolean {
    if (box.maxY <= z + 24) return false;
    const yFeet = z + 8;
    const yHead = z + 44;
    const minShift = Math.max(0, box.minY - yHead) * COT_PITCH;
    const maxShift = Math.max(minShift, (box.maxY - yFeet) * COT_PITCH);

    // Sample along the vertical height projection behind/under this oriented span
    for (const frac of [0.0, 0.35, 0.7, 1.0]) {
      const shiftY = minShift + (maxShift - minShift) * frac;
      const dx = pos.x - box.cx;
      const dy = pos.y + shiftY - box.cy;
      const lx = dx * box.cosA + dy * box.sinA;
      const ly = -dx * box.sinA + dy * box.cosA;
      if (Math.abs(lx) <= box.halfLen + box.pad && Math.abs(ly) <= box.halfW + box.pad) {
        return true;
      }
    }
    return false;
  }

  private isCatOccludedByCurve(pos: Vec2, z: number, curve: CurveZone): boolean {
    const yFeet = z + 8;
    const yHead = z + 44;
    for (const s of curve.slices) {
      const topY = s.y + s.r;
      if (topY <= z + 14) continue;
      if (Math.abs(pos.x - s.x) > s.r + 30) continue;
      const botY = Math.max(0, s.y - s.r);
      const zMin = s.z - s.r - (topY - yFeet) * COT_PITCH - 20;
      const zMax =
        botY > yHead
          ? s.z + s.r - (botY - yHead) * COT_PITCH + 12
          : s.z + s.r - 4;
      if (pos.y >= zMin && pos.y <= zMax) return true;
    }
    return false;
  }

  public update(engine?: GameEngine): void {
    if (!engine || this.entries.length === 0) return;

    this.catSamples.length = 0;
    for (let i = 0; i < engine.players.length; i++) {
      const p = engine.players[i];
      if (p.hp <= 0 && p.revivedById === null) continue;
      this.catSamples.push(sampleCat(`p${i}`, p));
    }
    for (let i = 0; i < engine.shadowClones.length; i++) {
      const clone = engine.shadowClones[i];
      if (!clone.alive) continue;
      this.catSamples.push(sampleCat(`c${i}`, clone.state));
    }

    const cam = OcclusionFader.sharedCamPos;
    const occludingKeys = this.occludingKeys;

    for (const entry of this.entries) {
      occludingKeys.clear();

      for (const c of this.catSamples) {
        let occluded = false;
        if (entry.zone.kind === 'curve') {
          if (c.tunnelId && c.tunnelId === entry.zone.ignoreTunnelId) continue;
          occluded = this.isCatOccludedByCurve(c.pos, c.z, entry.zone);
        } else if (entry.zone.kind === 'oriented-box') {
          if (c.tunnelId) continue;
          occluded = this.isCatOccludedByOrientedBox(c.pos, c.z, entry.zone);
        } else {
          if (c.tunnelId) continue;
          occluded = this.isCatOccludedByBox(c.pos, c.z, entry.zone);
        }

        if (occluded) {
          occludingKeys.add(c.key);
          let slot = entry.tracked.get(c.key);
          if (!slot) {
            slot = {
              x: c.cx,
              y: c.cy,
              z: c.cz,
              innerR: c.innerR,
              outerR: c.outerR,
              weight: 0,
            };
            entry.tracked.set(c.key, slot);
          } else {
            slot.x = c.cx;
            slot.y = c.cy;
            slot.z = c.cz;
            slot.innerR = c.innerR;
            slot.outerR = c.outerR;
          }
        }
      }

      let count = 0;
      const raysArr = entry.uniforms.uOccRays.value;
      const paramsArr = entry.uniforms.uOccParams.value;

      for (const [key, slot] of entry.tracked) {
        const target = occludingKeys.has(key) ? 1.0 : 0.0;
        const rate = target > slot.weight ? 0.22 : 0.18;
        if (Math.abs(target - slot.weight) < 0.004) {
          slot.weight = target;
        } else {
          slot.weight += (target - slot.weight) * rate;
        }

        if (slot.weight <= 0.004 && target === 0) {
          entry.tracked.delete(key);
          continue;
        }

        if (count < MAX_OCC_CATS) {
          const dx = slot.x - cam.x;
          const dy = slot.y - cam.y;
          const dz = slot.z - cam.z;
          const dist = Math.max(1e-4, Math.hypot(dx, dy, dz));
          const invDist = 1 / dist;
          raysArr[count].set(dx * invDist, dy * invDist, dz * invDist, dist);
          paramsArr[count].set(slot.weight, slot.innerR, slot.outerR, 0);
          count++;
        }
      }

      entry.uniforms.uOccCount.value = count;
      const nextActive = count > 0;
      if (nextActive !== entry.active) {
        entry.active = nextActive;
        for (const ov of entry.overlayMeshes) {
          ov.visible = nextActive;
        }
      }

      if (nextActive && entry.emissiveSync.length > 0) {
        for (const pair of entry.emissiveSync) {
          pair.veil.emissiveIntensity = pair.src.emissiveIntensity;
        }
      }
    }
  }

  public dispose(): void {
    for (const entry of this.entries) {
      for (const ov of entry.overlayMeshes) {
        ov.removeFromParent();
      }
      for (const m of entry.ownedMats) {
        m.dispose();
      }
    }
    this.entries.length = 0;
  }
}
