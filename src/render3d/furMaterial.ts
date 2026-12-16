import * as THREE from 'three';
import { BreedLook } from '../render/cat';

export type FurPartKind = 'body' | 'head' | 'leg' | 'ear' | 'ruff' | 'tail';

const PART_CODE: Record<FurPartKind, number> = {
  body: 0,
  head: 1,
  leg: 2,
  ear: 3,
  ruff: 4,
  tail: 5,
};

export interface PlushFurUniforms {
  uFurMap: { value: THREE.Texture };
  uShellCount: { value: number };
  uFurLength: { value: number };
  uFurGravity: { value: number };
  uFurDensity: { value: number };
  uLocalDroop: { value: THREE.Vector3 };
  uPartKind: { value: number };

  uFurLight: { value: THREE.Color };
  uFurMid: { value: THREE.Color };
  uFurDark: { value: THREE.Color };
  uBelly: { value: THREE.Color };
  uStripeColor: { value: THREE.Color };
  uPointColor: { value: THREE.Color };
  uHasStripe: { value: number };
  uHasPoint: { value: number };
  uHasMitts: { value: number };

  uHurt: { value: number };
  uWet: { value: number };
  uTeamRimColor: { value: THREE.Color };
  uTeamRimStrength: { value: number };
  uAlphaToCov: { value: number };

  uTailP0: { value: THREE.Vector3 };
  uTailP1: { value: THREE.Vector3 };
  uTailP2: { value: THREE.Vector3 };
  uTailP3: { value: THREE.Vector3 };
  uTailRadius: { value: number };
  uTailTaper: { value: number };
  uFurRadiusAndTail: (look: BreedLook) => void;
}

export interface PlushFurMaterialHandle {
  material: THREE.MeshPhysicalMaterial;
  depthMaterial: THREE.MeshDepthMaterial;
  uniforms: PlushFurUniforms;
}

export function applyBreedToFurUniforms(
  u: PlushFurUniforms,
  look: BreedLook,
  part: FurPartKind
): void {
  u.uFurLight.value.set(look.furLight);
  u.uFurMid.value.set(look.furMid);
  u.uFurDark.value.set(look.furDark);
  u.uBelly.value.set(look.belly);

  if (look.stripe) {
    u.uStripeColor.value.set(look.stripe);
    u.uHasStripe.value = 1;
  } else {
    u.uHasStripe.value = 0;
  }

  if (look.point) {
    u.uPointColor.value.set(look.point);
    u.uHasPoint.value = 1;
  } else {
    u.uHasPoint.value = 0;
  }

  u.uHasMitts.value = look.mitts ? 1 : 0;

  // Plush pile thickness: dense velour for Shorthair, silky floof for Ragdoll, lush shag for Maine Coon
  const baseLen = 2.05 + look.fluff * 3.85;
  const partMult =
    part === 'ruff'
      ? 1.32
      : part === 'tail'
        ? 1.22
        : part === 'head'
          ? 0.92
          : part === 'leg'
            ? 0.68
            : part === 'ear'
              ? 0.56
              : 1.0;

  u.uFurLength.value = baseLen * partMult;
  u.uFurRadiusAndTail(look);
}

/**
 * Builds an instanced shell-fur MeshPhysicalMaterial with Charlie velvet sheen,
 * grazing-angle peach-fuzz rim backscatter, deep root-to-tip plush AO,
 * triplanar seam-free fur strands, 3D breed coat patterns, and gravity droop.
 */
export function createPlushFurMaterial(
  furMap: THREE.Texture,
  part: FurPartKind,
  look: BreedLook
): PlushFurMaterialHandle {
  const uniforms: PlushFurUniforms = {
    uFurMap: { value: furMap },
    uShellCount: { value: 16 },
    uFurLength: { value: 3.4 },
    uFurGravity: { value: 1.45 },
    uFurDensity: { value: part === 'head' || part === 'ear' ? 0.118 : 0.098 },
    uLocalDroop: { value: new THREE.Vector3(0, -1.45, 0) },
    uPartKind: { value: PART_CODE[part] },

    uFurLight: { value: new THREE.Color(look.furLight) },
    uFurMid: { value: new THREE.Color(look.furMid) },
    uFurDark: { value: new THREE.Color(look.furDark) },
    uBelly: { value: new THREE.Color(look.belly) },
    uStripeColor: { value: new THREE.Color(look.stripe ?? '#33363e') },
    uPointColor: { value: new THREE.Color(look.point ?? '#5a4033') },
    uHasStripe: { value: look.stripe ? 1 : 0 },
    uHasPoint: { value: look.point ? 1 : 0 },
    uHasMitts: { value: look.mitts ? 1 : 0 },

    uHurt: { value: 0 },
    uWet: { value: 0 },
    uTeamRimColor: { value: new THREE.Color(0x000000) },
    uTeamRimStrength: { value: 0 },
    uAlphaToCov: { value: 1 },

    uTailP0: { value: new THREE.Vector3(-13, 12, 0) },
    uTailP1: { value: new THREE.Vector3(-22, 11, 2) },
    uTailP2: { value: new THREE.Vector3(-27, 19, 7) },
    uTailP3: { value: new THREE.Vector3(-22, 24, 11) },
    uTailRadius: { value: look.tailRadius },
    uTailTaper: { value: look.fluff > 0.5 ? 0.15 : 0.36 },
    uFurRadiusAndTail(bLook: BreedLook) {
      this.uTailRadius.value = bLook.tailRadius;
      this.uTailTaper.value = bLook.fluff > 0.5 ? 0.15 : 0.36;
    },
  };

  applyBreedToFurUniforms(uniforms, look, part);

  const material = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.0,
    envMapIntensity: 0.65,
    sheen: 1.0,
    sheenRoughness: 0.46,
    sheenColor: new THREE.Color('#fff6e8'),
    alphaToCoverage: true,
    depthWrite: true,
    transparent: false,
  });

  const bezierShaderChunk = /* glsl */ `
    uniform float uShellCount;
    uniform float uFurLength;
    uniform vec3 uLocalDroop;
    uniform float uPartKind;
    uniform vec3 uTailP0;
    uniform vec3 uTailP1;
    uniform vec3 uTailP2;
    uniform vec3 uTailP3;
    uniform float uTailRadius;
    uniform float uTailTaper;
    uniform float uHurt;
    uniform float uWet;

    void evalTailBezier(
      in vec3 rawPos,
      out vec3 skinPos,
      out vec3 skinNorm,
      out float tailT
    ) {
      float t = clamp(rawPos.y, 0.0, 1.0);
      tailT = t;
      float m = 1.0 - t;
      vec3 center =
        uTailP0 * (m * m * m) +
        uTailP1 * (3.0 * m * m * t) +
        uTailP2 * (3.0 * m * t * t) +
        uTailP3 * (t * t * t);
      vec3 deriv =
        (uTailP1 - uTailP0) * (3.0 * m * m) +
        (uTailP2 - uTailP1) * (6.0 * m * t) +
        (uTailP3 - uTailP2) * (3.0 * t * t);
      vec3 tang = normalize(deriv + vec3(1e-5, 0.0, 0.0));
      vec3 upRef = abs(tang.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
      vec3 n1 = normalize(cross(upRef, tang));
      vec3 n2 = cross(tang, n1);

      float capProfile = 1.0;
      float axialCap = 0.0;
      if (t < 0.08) {
        float k = t / 0.08;
        capProfile = sqrt(max(0.02, 1.0 - (1.0 - k) * (1.0 - k)));
        axialCap = -(1.0 - k) * 0.65;
      } else if (t > 0.90) {
        float k = (t - 0.90) / 0.10;
        capProfile = sqrt(max(0.02, 1.0 - k * k));
        axialCap = k * 0.85;
      }

      float rad = uTailRadius * (1.0 - uTailTaper * t) * (1.0 + uHurt * 0.45);
      vec3 radialDir = rawPos.x * n1 + rawPos.z * n2;
      skinPos = center + radialDir * (rad * capProfile) + tang * (axialCap * rad * 0.45);
      skinNorm = normalize(radialDir * capProfile + tang * axialCap + vec3(1e-5));
    }
  `;

  material.customProgramCacheKey = () => 'plush-cat-shell-fur-vivid-v3';

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        varying float vShellH;
        varying vec3 vFurLocalPos;
        varying vec3 vFurLocalNorm;
        varying float vTailT;
        ${bezierShaderChunk}
        `
      )
      .replace(
        '#include <beginnormal_vertex>',
        /* glsl */ `
        #include <beginnormal_vertex>
        vec3 baseSkinPos = position;
        vec3 baseSkinNorm = normalize(objectNormal);
        float computedTailT = 0.0;
        if (uPartKind > 4.5) {
          evalTailBezier(position, baseSkinPos, baseSkinNorm, computedTailT);
          objectNormal = baseSkinNorm;
        }
        vFurLocalPos = baseSkinPos;
        vFurLocalNorm = baseSkinNorm;
        vTailT = computedTailT;
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        float shellIdx = float(gl_InstanceID);
        vShellH = uShellCount > 0.5 ? clamp(shellIdx / uShellCount, 0.0, 1.0) : 0.0;
        float poof = 1.0 + uHurt * 0.45 - uWet * 0.18;
        float effLen = uFurLength * poof;
        vec3 transformed = baseSkinPos
          + baseSkinNorm * (vShellH * effLen)
          + uLocalDroop * (vShellH * vShellH);
        `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        uniform sampler2D uFurMap;
        uniform float uFurDensity;
        uniform float uPartKind;
        uniform vec3 uFurLight;
        uniform vec3 uFurMid;
        uniform vec3 uFurDark;
        uniform vec3 uBelly;
        uniform vec3 uStripeColor;
        uniform vec3 uPointColor;
        uniform float uHasStripe;
        uniform float uHasPoint;
        uniform float uHasMitts;
        uniform float uHurt;
        uniform float uWet;
        uniform vec3 uTeamRimColor;
        uniform float uTeamRimStrength;
        uniform float uAlphaToCov;

        varying float vShellH;
        varying vec3 vFurLocalPos;
        varying vec3 vFurLocalNorm;
        varying float vTailT;

        vec4 sampleFurTriplanar(vec3 p, vec3 n, float shellH) {
          vec3 w = abs(n);
          w = pow(w, vec3(3.2));
          w /= max(1e-4, w.x + w.y + w.z);
          // Gentle downward & backward brushed comb shift along outer shells
          vec2 combShift = vec2(-shellH * 0.025, -shellH * shellH * 0.045);
          vec4 tx = texture2D(uFurMap, p.zy * uFurDensity + combShift);
          vec4 ty = texture2D(uFurMap, p.xz * uFurDensity + combShift);
          vec4 tz = texture2D(uFurMap, p.xy * uFurDensity + combShift);
          return tx * w.x + ty * w.y + tz * w.z;
        }

        vec3 computeBreedCoatColor(vec3 p, vec3 n) {
          float upMask = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 coat = mix(uFurDark, mix(uFurMid, uFurLight, smoothstep(0.3, 0.94, upMask)), 0.88);

          // Body (0)
          if (uPartKind < 0.5) {
            float bellyMask = smoothstep(-1.2, -7.6, p.y) * smoothstep(13.8, 3.8, abs(p.x));
            bellyMask = max(bellyMask, smoothstep(0.15, -0.62, n.y) * 0.88);

            if (uHasPoint > 0.5) {
              float saddle = smoothstep(4.5, -12.0, p.x) * smoothstep(-2.0, 7.2, p.y);
              coat = mix(coat, mix(uFurDark, uPointColor, 0.42), saddle * 0.6);
            }

            if (uHasStripe > 0.5) {
              float spine = (1.0 - smoothstep(1.3, 4.2, abs(p.z))) * smoothstep(1.8, 7.5, p.y);
              float wave = sin(p.x * 0.55 + abs(p.z) * 0.17 + sin(p.y * 0.36) * 0.72);
              float bands = smoothstep(0.28, 0.76, wave) * smoothstep(-3.2, 3.5, p.y);
              float stripeAmt = clamp(max(spine * 0.88, bands * 0.76), 0.0, 1.0);
              coat = mix(coat, uStripeColor, stripeAmt);
            }

            coat = mix(coat, uBelly, clamp(bellyMask, 0.0, 0.96));
          }
          // Head (1)
          else if (uPartKind < 1.5) {
            float muzzle = smoothstep(3.5, 9.8, p.x) * smoothstep(1.4, -5.5, p.y) * (1.0 - smoothstep(3.6, 8.2, abs(p.z)));

            if (uHasPoint > 0.5) {
              vec3 maskCenter = vec3(9.5, -0.1, 0.0);
              float dMask = length((p - maskCenter) * vec3(1.0, 1.12, 0.80));
              float maskAmt = 1.0 - smoothstep(3.8, 11.0, dMask);
              coat = mix(coat, uPointColor, maskAmt * 0.95);
              coat = mix(coat, mix(uPointColor, uBelly, 0.35), muzzle * 0.45);
            } else {
              if (uHasStripe > 0.5) {
                float crownZone = smoothstep(0.4, 6.5, p.y) * smoothstep(-2.5, 9.2, p.x);
                float mWave = sin(abs(p.z) * 1.38 - p.y * 0.36);
                float crownBands = smoothstep(0.22, 0.74, mWave) * (1.0 - smoothstep(5.6, 9.2, abs(p.z)));
                float cheekStripe = smoothstep(0.42, 0.84, sin(p.y * 1.15 + p.x * 0.25))
                  * smoothstep(4.4, 9.2, abs(p.z))
                  * smoothstep(-4.6, 2.6, p.y);
                coat = mix(coat, uStripeColor, clamp(crownBands * crownZone * 0.84 + cheekStripe * 0.55, 0.0, 0.9));
              }
              coat = mix(coat, uBelly, muzzle * 0.9);
            }
          }
          // Leg (2)
          else if (uPartKind < 2.5) {
            if (uHasPoint > 0.5) {
              float stocking = smoothstep(3.6, -2.0, p.y);
              coat = mix(coat, uPointColor, stocking * 0.86);
            } else if (uHasStripe > 0.5) {
              float ring = smoothstep(0.36, 0.84, sin(p.y * 1.65)) * smoothstep(-3.5, 0.6, p.y);
              coat = mix(coat, uStripeColor, ring * 0.55);
            }
            if (uHasMitts > 0.5) {
              float mitt = smoothstep(-1.5, -3.3, p.y);
              coat = mix(coat, vec3(1.0, 0.996, 0.99), mitt);
            } else {
              float pawLight = smoothstep(-2.4, -4.4, p.y);
              coat = mix(coat, mix(uFurLight, uBelly, 0.55), pawLight * 0.58);
            }
          }
          // Ear (3)
          else if (uPartKind < 3.5) {
            if (uHasPoint > 0.5) {
              coat = mix(uFurDark, uPointColor, 0.92);
            } else {
              coat = mix(uFurMid, uFurDark, smoothstep(0.0, 8.0, p.y));
            }
          }
          // Neck Ruff (4)
          else if (uPartKind < 4.5) {
            coat = mix(uFurLight, uBelly, 0.86);
          }
          // Tail (5)
          else {
            if (uHasPoint > 0.5) {
              coat = mix(mix(uFurDark, uPointColor, 0.58), uPointColor, smoothstep(0.0, 0.72, vTailT));
            } else if (uHasStripe > 0.5) {
              float rings = smoothstep(0.12, 0.64, sin(vTailT * 26.0));
              float tip = smoothstep(0.80, 0.91, vTailT);
              coat = mix(coat, uStripeColor, max(rings * 0.78, tip * 0.92));
            }
          }

          return coat;
        }
        `
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        vec3 normLocalN = normalize(vFurLocalNorm + vec3(1e-5));
        vec4 furSample = sampleFurTriplanar(vFurLocalPos, normLocalN, vShellH);
        float strandH = furSample.r;
        float fiberTone = furSample.g;

        if (uWet > 0.01) {
          strandH = clamp(strandH * (1.0 - 0.12 * uWet) + 0.06 * uWet, 0.0, 1.0);
        }

        float vFurOutAlpha = 1.0;
        if (vShellH > 0.001) {
          float thresh = pow(vShellH, 0.78);
          float cov = strandH - thresh;
          if (uAlphaToCov > 0.5) {
            vFurOutAlpha = clamp(cov * 5.4 + 0.2, 0.0, 1.0);
            if (vFurOutAlpha < 0.04) discard;
          } else {
            if (cov < -0.02) discard;
            vFurOutAlpha = 1.0;
          }
        }

        vec3 rawBreedCol = computeBreedCoatColor(vFurLocalPos, normLocalN);
        vec3 breedCol = rawBreedCol;

        // Deep tactile plush root-to-tip self-shadowing AO + fine per-fiber sheen variation
        float furAo = mix(0.45, 1.16, pow(vShellH, 0.58));
        float strandVar = mix(0.88, 1.13, fiberTone);
        breedCol *= furAo * strandVar;

        if (uWet > 0.01) {
          breedCol = mix(breedCol, breedCol * vec3(0.55, 0.70, 0.94), uWet * 0.58);
        }
        if (uHurt > 0.01) {
          breedCol = mix(breedCol, vec3(1.0, 0.97, 0.92), uHurt * 0.54);
        }

        diffuseColor.rgb *= breedCol;
        diffuseColor.a = vFurOutAlpha;
        `
      )
      .replace(
        '#include <opaque_fragment>',
        /* glsl */ `
        // Grazing-angle peach-fuzz fiber rim backscatter for soft sunlit plush halo
        float furRim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.45);
        float tipScatter = smoothstep(0.05, 0.92, vShellH);
        vec3 fuzzGlow = mix(rawBreedCol, vec3(1.0, 0.95, 0.86), 0.38) * (furRim * (0.14 + 0.34 * tipScatter));
        outgoingLight += fuzzGlow;

        if (uTeamRimStrength > 0.001) {
          float teamRim = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 2.35);
          float teamRimMask = smoothstep(0.14, 0.94, teamRim);
          outgoingLight += uTeamRimColor * (teamRimMask * uTeamRimStrength);
        }

        gl_FragColor = vec4( outgoingLight, diffuseColor.a );
        `
      );
  };

  const depthMaterial = new THREE.MeshDepthMaterial({
    depthPacking: THREE.RGBADepthPacking,
  });
  depthMaterial.customProgramCacheKey = () => 'plush-cat-fur-depth-core-v3';
  depthMaterial.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        /* glsl */ `
        #include <common>
        ${bezierShaderChunk}
        `
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `
        vec3 transformed = position;
        if (gl_InstanceID == 0) {
          vec3 baseSkinPos = position;
          vec3 baseSkinNorm = normal;
          float dummyTailT = 0.0;
          if (uPartKind > 4.5) {
            evalTailBezier(position, baseSkinPos, baseSkinNorm, dummyTailT);
          }
          transformed = baseSkinPos + normalize(baseSkinNorm + vec3(1e-5)) * (uFurLength * 0.26);
        }
        `
      )
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        #include <project_vertex>
        if (gl_InstanceID > 0) {
          gl_Position = vec4(2.0, 2.0, 2.0, 0.0);
        }
        `
      );
  };

  return { material, depthMaterial, uniforms };
}
