import { buildWaterGun } from './waterGun';
import * as THREE from 'three';
import type { KitchenItem, KitchenKind } from '../types';
import { getJumpableSurfaceAt } from '../arena';
import { PILLOW_IMPACT_RADIUS, PILLOW_VISUAL_SCALE, SHARD_RADIUS } from '../kitchenItems';
import type { GameEngine } from '../engine';
import { createFurnitureWoodTextures, createUpholsteryBumpTexture } from './textures';

const enamel = 0xfaf3e3;
const cobalt = 0x245da8;
const celadon = 0x2f8579;
const copperHex = 0xdc7a46;
const tinSilver = 0xe1e8ec;
const salmonMeat = 0xf27d62;
const salmonLight = 0xffb39b;
const salmonGravy = 0xd85d44;
const pillowTrim = [0xc97366, 0x5f8f7e, 0xd89f4e];
const pillowTrimCss = ['#c97366', '#5f8f7e', '#d89f4e'];

let cachedPillowBumpTex: THREE.DataTexture | null = null;
const cachedPillowFaceTex = new Map<number, THREE.CanvasTexture>();

function getPillowBumpTexture(): THREE.DataTexture {
  if (!cachedPillowBumpTex) {
    cachedPillowBumpTex = createUpholsteryBumpTexture();
    cachedPillowBumpTex.repeat.set(4.5, 3.5);
  }
  return cachedPillowBumpTex;
}

function getPillowCaseTexture(variantIdx: number): THREE.CanvasTexture {
  const idx = ((variantIdx % 3) + 3) % 3;
  const hit = cachedPillowFaceTex.get(idx);
  if (hit) return hit;

  const W = 256;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  // Warm natural washed-linen base weave
  g.fillStyle = '#faf2e4';
  g.fillRect(0, 0, W, H);
  for (let y = 0; y < H; y += 3) {
    g.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(175,148,116,0.08)';
    g.fillRect(0, y, W, 1.3);
  }
  for (let x = 0; x < W; x += 3) {
    g.fillStyle = x % 6 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(175,148,116,0.06)';
    g.fillRect(x, 0, 1.2, H);
  }

  const accent = pillowTrimCss[idx];
  // Woven French-grain ticking stripes across middle band
  g.fillStyle = accent;
  g.globalAlpha = 0.88;
  g.fillRect(0, 108, W, 40);
  g.fillRect(0, 97, W, 4.5);
  g.fillRect(0, 154.5, W, 4.5);
  g.globalAlpha = 1;

  // Embroidered cream medallion & cute cat-paw motif centered on the band
  g.fillStyle = '#fbf4e7';
  g.beginPath();
  g.arc(128, 128, 22, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = accent;
  g.lineWidth = 2.2;
  g.stroke();

  g.fillStyle = accent;
  g.beginPath();
  g.ellipse(128, 133, 8.2, 6.6, 0, 0, Math.PI * 2);
  g.fill();
  for (const [dx, dy, r] of [
    [-9.5, -5.5, 3.3],
    [-3.2, -10.2, 3.5],
    [3.2, -10.2, 3.5],
    [9.5, -5.5, 3.3],
  ]) {
    g.beginPath();
    g.arc(128 + dx, 132 + dy, r, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedPillowFaceTex.set(idx, tex);
  return tex;
}

function buildSculptedPillowGeometry(): {
  shell: THREE.BufferGeometry;
  piping: THREE.BufferGeometry;
} {
  const nx = 24;
  const ny = 20;
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const evalPt = (u: number, v: number, sign: number) => {
    const s = u * 2 - 1;
    const t = v * 2 - 1;
    const fill = Math.pow(Math.max(0, (1 - s * s) * (1 - t * t)), 0.54);
    const wrinkle =
      (Math.sin(s * 23 + t * 3.5) + Math.sin(t * 18 + s * 2.5)) *
      Math.exp(-4.8 * fill);
    const px = s * (20.8 + 2.1 * t * t);
    const py = 18 + t * (15.8 + 2.0 * s * s);
    const pz = sign * fill * (9.2 + wrinkle * 1.65);
    const ao = Math.min(1, Math.max(0.7, 0.78 + 0.22 * fill + 0.06 * wrinkle));
    return { px, py, pz, ao };
  };

  for (const sign of [1, -1]) {
    const base = positions.length / 3;
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const u = i / nx;
        const v = j / ny;
        const { px, py, pz, ao } = evalPt(u, v, sign);
        positions.push(px, py, pz);
        colors.push(ao, ao * 0.99, ao * 0.97);
        uvs.push(sign > 0 ? u : 1 - u, v);
        if (i > 0 && j > 0) {
          const k = base + j * (nx + 1) + i;
          const a = k - nx - 2;
          const b = k - nx - 1;
          const c = k;
          const d = k - 1;
          if (sign > 0) {
            indices.push(a, b, c, a, c, d);
          } else {
            indices.push(a, c, b, a, d, c);
          }
        }
      }
    }
  }

  const shell = new THREE.BufferGeometry();
  shell.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  shell.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  shell.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  shell.setIndex(indices);
  shell.computeVertexNormals();

  // Continuous perimeter cord piping tracing the exact pinched-corner pillow seam
  const seamPts: THREE.Vector3[] = [];
  const seg = 14;
  for (let i = 0; i < seg; i++) {
    const p = evalPt(i / seg, 0, 1);
    seamPts.push(new THREE.Vector3(p.px, p.py, 0));
  }
  for (let i = 0; i < seg; i++) {
    const p = evalPt(1, i / seg, 1);
    seamPts.push(new THREE.Vector3(p.px, p.py, 0));
  }
  for (let i = 0; i < seg; i++) {
    const p = evalPt(1 - i / seg, 1, 1);
    seamPts.push(new THREE.Vector3(p.px, p.py, 0));
  }
  for (let i = 0; i < seg; i++) {
    const p = evalPt(0, 1 - i / seg, 1);
    seamPts.push(new THREE.Vector3(p.px, p.py, 0));
  }
  const curve = new THREE.CatmullRomCurve3(seamPts, true);
  const piping = new THREE.TubeGeometry(curve, 64, 0.78, 7, true);
  return { shell, piping };
}

let cachedCanLabelTex: THREE.CanvasTexture | null = null;
function getCanLabelTexture(): THREE.CanvasTexture {
  if (cachedCanLabelTex) return cachedCanLabelTex;
  const W = 512;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;

  // Rich satin coral-terracotta gourmet label wrap with subtle vertical print shading
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#f47b5d');
  bg.addColorStop(0.5, '#e86248');
  bg.addColorStop(1, '#c94935');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // Subtle metallic tin rib shadow lines
  for (const ry of [54, 128, 202]) {
    g.fillStyle = 'rgba(75, 22, 12, 0.14)';
    g.fillRect(0, ry, W, 3);
    g.fillStyle = 'rgba(255, 238, 210, 0.16)';
    g.fillRect(0, ry + 3, W, 2);
  }

  // Gold-foil & sage heritage trim bands top and bottom
  g.fillStyle = '#f8df95';
  g.fillRect(0, 14, W, 18);
  g.fillRect(0, H - 32, W, 18);
  g.fillStyle = '#4e9c8e';
  g.fillRect(0, 35, W, 10);
  g.fillRect(0, H - 45, W, 10);

  // Twin cream parchment oval medallions with gourmet salmon illustration on front & back
  for (const cx of [128, 384]) {
    g.save();
    g.translate(cx, H / 2);

    g.fillStyle = '#fdf7ea';
    g.strokeStyle = '#e5bd68';
    g.lineWidth = 4;
    g.beginPath();
    g.ellipse(0, 0, 82, 58, 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();

    // Stylized gourmet salmon fish icon
    const fishGrad = g.createLinearGradient(-44, -18, 36, 18);
    fishGrad.addColorStop(0, '#f2785c');
    fishGrad.addColorStop(1, '#d9533c');
    g.fillStyle = fishGrad;
    g.beginPath();
    g.ellipse(-8, 0, 42, 22, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(28, 0);
    g.lineTo(54, -21);
    g.lineTo(47, 0);
    g.lineTo(54, 21);
    g.closePath();
    g.fill();

    // White belly marbling stripes & eye
    g.strokeStyle = 'rgba(255, 245, 232, 0.72)';
    g.lineWidth = 2.4;
    for (const sx of [-16, -2, 12]) {
      g.beginPath();
      g.arc(sx, 0, 16, -0.7, 0.7);
      g.stroke();
    }
    g.fillStyle = '#25313b';
    g.beginPath();
    g.arc(-30, -4, 4.5, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(-31.5, -5.5, 1.6, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  cachedCanLabelTex = tex;
  return tex;
}

const cachedCeramicTex = new Map<string, THREE.CanvasTexture>();
function getGlazedCeramicTexture(kind: 'plate' | 'bowl'): THREE.CanvasTexture {
  const existing = cachedCeramicTex.get(kind);
  if (existing) return existing;

  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  const cx = S / 2;
  const cy = S / 2;

  // Warm artisan porcelain cream glaze with subtle potter's wheel throwing rings
  const base = g.createRadialGradient(cx - 16, cy - 16, 6, cx, cy, S * 0.5);
  base.addColorStop(0, '#fffcf4');
  base.addColorStop(0.68, '#f7efe0');
  base.addColorStop(1, '#ebe0cc');
  g.fillStyle = base;
  g.fillRect(0, 0, S, S);

  for (let r = 16; r < 124; r += 7) {
    g.strokeStyle = r % 14 === 0 ? 'rgba(175, 156, 128, 0.10)' : 'rgba(255, 255, 250, 0.18)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }

  // Hand-painted underglaze cobalt (plate) or celadon-teal (bowl) rim bands & botanical beads
  const accent = kind === 'plate' ? '#245da8' : '#2b8074';
  const accentSoft = kind === 'plate' ? 'rgba(36, 93, 168, 0.26)' : 'rgba(43, 128, 116, 0.28)';

  g.strokeStyle = accent;
  g.lineWidth = 7;
  g.beginPath();
  g.arc(cx, cy, 115, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = accentSoft;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(cx, cy, 103, 0, Math.PI * 2);
  g.stroke();

  g.strokeStyle = accent;
  g.lineWidth = 2.4;
  g.beginPath();
  g.arc(cx, cy, 62, 0, Math.PI * 2);
  g.stroke();

  // Delicate hand-painted rim dots around outer cavetto
  g.fillStyle = accent;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * 93, cy + Math.sin(a) * 93, 2.3, 0, Math.PI * 2);
    g.fill();
  }

  // Center underglaze artisan paw emblem
  g.fillStyle = accent;
  g.beginPath();
  g.ellipse(cx, cy + 5, 13, 10, 0, 0, Math.PI * 2);
  g.fill();
  for (const [dx, dy, r] of [
    [-12, -8, 5.2],
    [-4, -14, 5.5],
    [4, -14, 5.5],
    [12, -8, 5.2],
  ]) {
    g.beginPath();
    g.arc(cx + dx, cy + dy, r, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedCeramicTex.set(kind, tex);
  return tex;
}

let cachedHandleWoodTex: ReturnType<typeof createFurnitureWoodTextures> | null = null;
function getHandleWoodTextures() {
  if (!cachedHandleWoodTex) {
    cachedHandleWoodTex = createFurnitureWoodTextures('#7a4928', '#3c1e0c', 'skillet-walnut-v1');
  }
  return cachedHandleWoodTex;
}

let cachedSpillPuddleTex: THREE.CanvasTexture | null = null;
/**
 * Organic scalloped spilled salmon-gravy puddle texture with a crisp luminous interactive rim!
 * Makes missed/dropped Cat Cans immediately visible from across the arena.
 */
function getSpillPuddleTexture(): THREE.CanvasTexture {
  if (cachedSpillPuddleTex) return cachedSpillPuddleTex;
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);

  const traceBlob = (cx: number, cy: number, rBase: number, scale = 1) => {
    g.beginPath();
    const pts = 64;
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const wobble =
        1 +
        0.13 * Math.sin(a * 3 + 0.4) +
        0.09 * Math.cos(a * 5 - 0.8) +
        0.05 * Math.sin(a * 7 + 1.5);
      const r = rBase * wobble * scale;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) g.moveTo(px, py);
      else g.lineTo(px, py);
    }
    g.closePath();
  };

  // Bright luminous mint-gold interactive outer rim glow around the spilled puddle
  g.save();
  g.shadowColor = '#7cf7ae';
  g.shadowBlur = 16;
  traceBlob(132, 128, 92, 1.07);
  g.fillStyle = 'rgba(126, 245, 174, 0.55)';
  g.fill();
  g.restore();

  // Crisp glowing rim outline
  traceBlob(132, 128, 92, 1.03);
  g.fillStyle = '#fff19c';
  g.fill();

  // Glossy rich salmon-gravy main spill puddle
  const grad = g.createRadialGradient(136, 124, 14, 132, 128, 96);
  grad.addColorStop(0, '#ffa98d');
  grad.addColorStop(0.55, '#ef7858');
  grad.addColorStop(0.88, '#cf573e');
  grad.addColorStop(1, '#a8402d');
  traceBlob(132, 128, 90, 1);
  g.fillStyle = grad;
  g.fill();

  // Flaky salmon texture flecks & glossy broth specular highlights inside the puddle
  for (const [fx, fy, rx, ry, rot, col] of [
    [118, 114, 24, 14, 0.3, '#ffbca6'],
    [152, 136, 22, 13, -0.5, '#ffaa8e'],
    [136, 98, 16, 10, 0.7, '#ffd2bf'],
    [104, 142, 18, 11, -0.2, '#ffb59b'],
    [164, 110, 14, 9, 0.4, '#ffc6b0'],
    [130, 152, 20, 11, 0.1, '#ff9d82'],
  ] as const) {
    g.save();
    g.translate(fx, fy);
    g.rotate(rot);
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // Glossy wet sheen highlights
  g.fillStyle = 'rgba(255, 250, 238, 0.46)';
  g.beginPath();
  g.ellipse(112, 104, 16, 7, -0.45, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.ellipse(158, 144, 10, 5, 0.35, 0, Math.PI * 2);
  g.fill();

  // Satellite gravy droplets splashed around the edge
  for (const [dx, dy, dr] of [
    [226, 114, 9],
    [214, 182, 7.5],
    [52, 178, 8],
    [76, 54, 6.5],
    [194, 56, 7],
  ]) {
    g.fillStyle = '#fff19c';
    g.beginPath();
    g.arc(dx, dy, dr + 2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e86e50';
    g.beginPath();
    g.arc(dx, dy, dr, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  cachedSpillPuddleTex = tex;
  return tex;
}

// Origin at the middle of the grip. +Y points out of the paws, +Z out of the dish/pillow face.
export class KitchenModel {
  readonly group = new THREE.Group();
  readonly updateCharge?: ReturnType<typeof buildWaterGun>;
  private lidPivot: THREE.Group | null = null;
  private meatGroup: THREE.Group | null = null;
  private glowMats: THREE.MeshStandardMaterial[] = [];

  constructor(readonly kind: KitchenKind | 'gun', variant = 0) {
    if (kind === 'gun') {
      this.updateCharge = buildWaterGun(this.group);
      return;
    }

    const trackGlow = <T extends THREE.MeshStandardMaterial>(mat: T): T => {
      this.glowMats.push(mat);
      return mat;
    };

    if (kind === 'can') {
      const center = 11;
      const radius = 12.2;
      const height = 14.5;
      const metalMat = () =>
        trackGlow(
          new THREE.MeshStandardMaterial({
            color: tinSilver,
            roughness: 0.22,
            metalness: 0.78,
            envMapIntensity: 1.2,
            emissive: 0xffc864,
            emissiveIntensity: 0,
          })
        );
      const labelMat = trackGlow(
        new THREE.MeshPhysicalMaterial({
          map: getCanLabelTexture(),
          roughness: 0.28,
          metalness: 0.06,
          clearcoat: 0.45,
          clearcoatRoughness: 0.22,
          emissive: 0xffb354,
          emissiveIntensity: 0,
        })
      );

      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, height, 32, 1, true),
        labelMat
      );
      body.rotation.x = Math.PI / 2;
      body.position.set(0, center, height / 2);
      body.castShadow = body.receiveShadow = true;
      this.group.add(body);

      const bottomCap = new THREE.Mesh(new THREE.CircleGeometry(radius, 28), metalMat());
      bottomCap.rotation.x = Math.PI;
      bottomCap.position.set(0, center, 0.2);
      this.group.add(bottomCap);

      // Rolled double-seam tin rims top and bottom
      for (const zRim of [0.55, height - 0.35]) {
        const rim = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.1, 1.0, 10, 32), metalMat());
        rim.position.set(0, center, zRim);
        rim.castShadow = true;
        this.group.add(rim);
      }

      const interior = new THREE.Mesh(
        new THREE.CylinderGeometry(radius - 0.75, radius - 0.75, height - 2, 26),
        new THREE.MeshStandardMaterial({ color: 0x7c8790, roughness: 0.36, metalness: 0.65 })
      );
      interior.rotation.x = Math.PI / 2;
      interior.position.set(0, center, height / 2 - 0.8);
      this.group.add(interior);

      // Inside-can glossy salmon fillets & broth (visible when opened!)
      const meat = new THREE.Group();
      meat.position.set(0, center, height - 2.6);
      const meatBase = new THREE.Mesh(
        new THREE.CylinderGeometry(radius - 1.3, radius - 1.7, 3.6, 22),
        new THREE.MeshPhysicalMaterial({
          color: salmonMeat,
          roughness: 0.34,
          clearcoat: 0.6,
          clearcoatRoughness: 0.2,
        })
      );
      meatBase.rotation.x = Math.PI / 2;
      meat.add(meatBase);
      for (const [mx, my, mz, r, c] of [
        [-4.2, -2.5, 1.8, 4.2, salmonLight],
        [4.0, -1.8, 2.0, 3.8, salmonMeat],
        [0.4, 3.8, 1.9, 4.0, salmonLight],
      ] as const) {
        const chunk = new THREE.Mesh(
          new THREE.DodecahedronGeometry(r, 1),
          new THREE.MeshPhysicalMaterial({
            color: c,
            roughness: 0.32,
            clearcoat: 0.65,
          })
        );
        chunk.position.set(mx, my, mz);
        chunk.scale.set(1.15, 0.92, 0.68);
        chunk.castShadow = true;
        meat.add(chunk);
      }
      meat.visible = false;
      this.meatGroup = meat;
      this.group.add(meat);

      // Hinged scored metallic top lid with rivet & silver pull-tab ring
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, center + radius - 1.2, height - 0.3);
      const lidDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(radius - 0.65, radius - 0.65, 0.9, 28),
        metalMat()
      );
      lidDisc.rotation.x = Math.PI / 2;
      lidDisc.position.set(0, -(radius - 1.2), 0);
      lidDisc.castShadow = true;
      lidPivot.add(lidDisc);

      for (const ringScale of [0.76, 0.48]) {
        const lidRing = new THREE.Mesh(
          new THREE.TorusGeometry(radius * ringScale, 0.35, 6, 28),
          new THREE.MeshStandardMaterial({ color: 0xbfcace, roughness: 0.28, metalness: 0.78 })
        );
        lidRing.position.set(0, -(radius - 1.2), 0.5);
        lidPivot.add(lidRing);
      }

      const rivet = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.1, 0.6, 12),
        new THREE.MeshStandardMaterial({ color: 0xf4f8fa, roughness: 0.2, metalness: 0.85 })
      );
      rivet.rotation.x = Math.PI / 2;
      rivet.position.set(0, -(radius - 1.2), 0.65);
      lidPivot.add(rivet);

      const pullTab = new THREE.Mesh(
        new THREE.TorusGeometry(3.2, 0.68, 8, 18),
        new THREE.MeshStandardMaterial({ color: 0xf4f8fa, roughness: 0.2, metalness: 0.85 })
      );
      pullTab.position.set(0, -(radius - 1.2) - 4.0, 0.95);
      pullTab.scale.set(0.85, 1.22, 1);
      lidPivot.add(pullTab);
      this.lidPivot = lidPivot;
      this.group.add(lidPivot);
      return;
    }

    if (kind === 'pillow') {
      const trim = pillowTrim[variant % pillowTrim.length];
      const body = new THREE.Group();
      body.scale.setScalar(PILLOW_VISUAL_SCALE);
      this.group.add(body);

      const { shell, piping } = buildSculptedPillowGeometry();
      const bump = getPillowBumpTexture();

      const caseMat = new THREE.MeshStandardMaterial({
        map: getPillowCaseTexture(variant),
        bumpMap: bump,
        bumpScale: 0.72,
        vertexColors: true,
        roughness: 0.92,
        metalness: 0,
        emissive: 0xffcf6e,
        emissiveIntensity: 0,
      });
      this.glowMats.push(caseMat);

      const shellMesh = new THREE.Mesh(shell, caseMat);
      shellMesh.castShadow = shellMesh.receiveShadow = true;
      body.add(shellMesh);

      const trimMat = new THREE.MeshStandardMaterial({
        color: trim,
        bumpMap: bump,
        bumpScale: 0.45,
        roughness: 0.88,
        metalness: 0,
        emissive: 0xffcf6e,
        emissiveIntensity: 0,
      });
      this.glowMats.push(trimMat);

      const pipeMesh = new THREE.Mesh(piping, trimMat);
      pipeMesh.castShadow = pipeMesh.receiveShadow = true;
      body.add(pipeMesh);

      // Subtle braided yarn corner tassels
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const tassel = new THREE.Mesh(
            new THREE.ConeGeometry(1.85, 4.6, 8),
            trimMat.clone()
          );
          this.glowMats.push(tassel.material as THREE.MeshStandardMaterial);
          tassel.position.set(sx * 23.6, 18 + sy * 18.4, 0);
          tassel.rotation.z = -sx * (sy > 0 ? 0.75 : 2.38);
          tassel.castShadow = true;
          body.add(tassel);
        }
      }
      return;
    }

    if (kind === 'pan') {
      // Chef's Tri-Ply Hammered Copper & Seasoned Cast-Iron / Stainless Skillet
      const center = 28;
      const radius = 16;
      const height = 5.2;

      // Exterior flared copper-clad wall
      const extProfile = [
        [0, 0.2],
        [radius * 0.72, 0.2],
        [radius * 0.78, 0.6],
        [radius, height - 0.3],
        [radius + 0.45, height],
        [radius - 0.9, height],
      ].map(([r, h]) => new THREE.Vector2(r, h));

      const copperMat = trackGlow(
        new THREE.MeshStandardMaterial({
          color: copperHex,
          roughness: 0.22,
          metalness: 0.85,
          envMapIntensity: 1.25,
          emissive: 0xffcf6e,
          emissiveIntensity: 0,
        })
      );
      const outerWall = new THREE.Mesh(new THREE.LatheGeometry(extProfile, 40), copperMat);
      outerWall.rotation.x = Math.PI / 2;
      outerWall.position.set(0, center, 0);
      outerWall.castShadow = outerWall.receiveShadow = true;
      this.group.add(outerWall);

      // Seasoned dark satin cast-iron / carbon-steel interior cooking surface (no yellow emissive wash!)
      const intProfile = [
        [radius - 0.9, height],
        [radius * 0.72, 1.35],
        [0, 1.35],
      ].map(([r, h]) => new THREE.Vector2(r, h));
      const cookingMat = new THREE.MeshPhysicalMaterial({
        color: 0x222830,
        roughness: 0.36,
        metalness: 0.45,
        clearcoat: 0.32,
        clearcoatRoughness: 0.32,
        envMapIntensity: 0.92,
      });
      const innerCooking = new THREE.Mesh(new THREE.LatheGeometry(intProfile, 40), cookingMat);
      innerCooking.rotation.x = Math.PI / 2;
      innerCooking.position.set(0, center, 0);
      innerCooking.castShadow = innerCooking.receiveShadow = true;
      this.group.add(innerCooking);

      // Rolled brushed-stainless top rim + machined induction base disc on underside (z = 0)
      const steelMat = trackGlow(
        new THREE.MeshStandardMaterial({
          color: 0xdde5e9,
          roughness: 0.22,
          metalness: 0.86,
          envMapIntensity: 1.2,
          emissive: 0xffcf6e,
          emissiveIntensity: 0,
        })
      );
      const topRim = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.2, 0.65, 10, 40), steelMat);
      topRim.position.set(0, center, height);
      this.group.add(topRim);

      const baseDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.68, radius * 0.68, 0.45, 32),
        steelMat
      );
      baseDisc.rotation.x = Math.PI / 2;
      baseDisc.position.set(0, center, 0.15);
      this.group.add(baseDisc);

      // Forged brushed-brass handle Y-socket & twin rivets + ergonomic turned American Walnut handle!
      const brassMat = trackGlow(
        new THREE.MeshStandardMaterial({
          color: 0xe4b665,
          roughness: 0.25,
          metalness: 0.84,
          envMapIntensity: 1.15,
          emissive: 0xffcf6e,
          emissiveIntensity: 0,
        })
      );
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 2.6, 7.5, 14), brassMat);
      neck.position.set(0, 10.2, 2.8);
      neck.castShadow = true;
      this.group.add(neck);

      for (const rx of [-2.0, 2.0]) {
        const rivet = new THREE.Mesh(new THREE.SphereGeometry(0.95, 10, 8), brassMat);
        rivet.position.set(rx, 13.6, 3.1);
        this.group.add(rivet);
      }

      const handleWood = getHandleWoodTextures();
      const handleProfile = [
        [-6.0, 1.5],
        [-4.5, 2.35],
        [0.0, 2.55],
        [4.8, 2.05],
        [6.8, 1.8],
      ].map(([y, r]) => new THREE.Vector2(r, y));
      const woodHandleMat = trackGlow(
        new THREE.MeshStandardMaterial({
          map: handleWood.map,
          bumpMap: handleWood.bumpMap,
          bumpScale: 0.35,
          roughness: 0.38,
          metalness: 0.03,
          emissive: 0xffcf6e,
          emissiveIntensity: 0,
        })
      );
      const woodGrip = new THREE.Mesh(new THREE.LatheGeometry(handleProfile, 18), woodHandleMat);
      woodGrip.position.set(0, 0.2, 2.8);
      woodGrip.castShadow = true;
      this.group.add(woodGrip);

      const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(1.85, 1.65, 1.6, 14), brassMat);
      ferrule.position.set(0, -5.8, 2.8);
      const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.48, 8, 18), brassMat);
      eyeRing.position.set(0, -7.6, 2.8);
      this.group.add(ferrule, eyeRing);
      return;
    }

    // Hand-Thrown Glazed Porcelain / Stoneware Plate (`plate`) & Deep Bowl (`bowl`)
    const bowl = kind === 'bowl';
    const center = 10;
    const radius = bowl ? 12.2 : 15.2;
    const height = bowl ? 11.2 : 3.4;
    const accent = bowl ? celadon : cobalt;

    const profile = bowl
      ? [
          [0, 0],
          [radius * 0.52, 0],
          [radius * 0.56, 1.1],
          [radius * 0.78, height * 0.42],
          [radius * 0.95, height * 0.82],
          [radius, height],
          [radius - 1.15, height],
          [radius * 0.84, height * 0.72],
          [radius * 0.62, 2.6],
          [radius * 0.42, 1.6],
          [0, 1.5],
        ]
      : [
          [0, 0],
          [radius * 0.58, 0],
          [radius * 0.61, 0.7],
          [radius * 0.84, height * 0.58],
          [radius, height],
          [radius - 1.1, height],
          [radius * 0.74, 1.55],
          [radius * 0.54, 1.35],
          [0, 1.3],
        ];

    const latheGeo = new THREE.LatheGeometry(
      profile.map(([r, h]) => new THREE.Vector2(r, h)),
      44
    );
    // Planar radial UVs across the ceramic face so the hand-painted underglaze artwork sits centered!
    const pos = latheGeo.attributes.position;
    const uv = latheGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, pos.getX(i) / (radius * 2) + 0.5, pos.getZ(i) / (radius * 2) + 0.5);
    }

    const ceramicMat = trackGlow(
      new THREE.MeshPhysicalMaterial({
        map: getGlazedCeramicTexture(bowl ? 'bowl' : 'plate'),
        color: enamel,
        roughness: 0.17,
        metalness: 0.01,
        clearcoat: 0.9,
        clearcoatRoughness: 0.11,
        envMapIntensity: 1.18,
        emissive: 0xffcf6e,
        emissiveIntensity: 0,
      })
    );

    const dishMesh = new THREE.Mesh(latheGeo, ceramicMat);
    dishMesh.rotation.x = Math.PI / 2;
    dishMesh.position.set(0, center, 0);
    dishMesh.castShadow = dishMesh.receiveShadow = true;
    this.group.add(dishMesh);

    // Rolled glazed accent rim bead + unglazed stoneware foot-ring on underside
    const rimMat = trackGlow(
      new THREE.MeshPhysicalMaterial({
        color: accent,
        roughness: 0.18,
        clearcoat: 0.88,
        clearcoatRoughness: 0.12,
        emissive: 0xffcf6e,
        emissiveIntensity: 0,
      })
    );
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.52, 0.72, 10, 44), rimMat);
    rim.position.set(0, center, height);
    rim.castShadow = true;
    this.group.add(rim);

    const footRing = new THREE.Mesh(
      new THREE.TorusGeometry(radius * (bowl ? 0.53 : 0.59), 0.48, 8, 36),
      new THREE.MeshStandardMaterial({ color: 0xe3d4bc, roughness: 0.78 })
    );
    footRing.position.set(0, center, 0.2);
    this.group.add(footRing);
  }

  /** Pulses a warm interactive highlight glow when resting on the map to invite pickup/eating. */
  setInteractiveGlow(intensity: number, colorHex = 0xffc458) {
    for (const m of this.glowMats) {
      m.emissive.setHex(colorHex);
      m.emissiveIntensity = intensity;
    }
  }

  /** Shows curled-back tin lid and salmon chunks scaled to remaining food when opened. */
  setCanOpened(opened: boolean, foodFraction = 1) {
    if (this.lidPivot) {
      this.lidPivot.rotation.x = opened ? 1.95 : 0;
    }
    if (this.meatGroup) {
      this.meatGroup.visible = opened && foodFraction > 0.02;
      const s = Math.max(0.25, foodFraction);
      this.meatGroup.scale.set(1, 1, s);
    }
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
  }
}

class KitchenSlot {
  readonly root = new THREE.Group();
  readonly puffRoot = new THREE.Group();
  private readonly model: KitchenModel;
  private readonly pivot = new THREE.Group();
  private readonly ring = new THREE.Mesh(
    new THREE.RingGeometry(21, 25.5, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffc545,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  private readonly outerRing = new THREE.Mesh(
    new THREE.RingGeometry(27, 31, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffe992,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  private readonly puffRing = new THREE.Mesh(
    new THREE.RingGeometry(21, 25, 48),
    new THREE.MeshBasicMaterial({ color: 0xfff8e4, transparent: true, depthWrite: false })
  );
  private readonly shards: THREE.InstancedMesh;
  private readonly shard = new THREE.Object3D();

  // Spilled salmon puddle + 3D chunks + rising appetizing sparkles (for thrown/opened Cat Cans!)
  private readonly spillGroup: THREE.Group | null = null;
  private readonly spillChunks: THREE.Mesh[] = [];
  private readonly spillSparkles: THREE.Mesh[] = [];
  private readonly spillChunkMats: THREE.MeshStandardMaterial[] = [];

  constructor(readonly kind: KitchenKind, variant = 0) {
    const pillow = kind === 'pillow';
    this.model = new KitchenModel(kind, variant);
    this.model.group.position.y = kind === 'pan' ? -16 : pillow ? -18 * PILLOW_VISUAL_SCALE : -10;
    this.pivot.add(this.model.group);
    this.ring.rotation.x = -Math.PI / 2;
    this.outerRing.rotation.x = -Math.PI / 2;
    this.puffRing.rotation.x = -Math.PI / 2;
    const shardGeo = pillow ? new THREE.SphereGeometry(1, 8, 6) : new THREE.TetrahedronGeometry(1);
    this.shards = new THREE.InstancedMesh(
      shardGeo,
      new THREE.MeshStandardMaterial({ roughness: pillow ? 0.85 : 0.22 }),
      pillow ? 18 : 14
    );
    this.shards.frustumCulled = false;
    for (let i = 0; i < this.shards.count; i++) {
      const c = pillow
        ? i % 3 === 0
          ? 0xffffff
          : i % 3 === 1
            ? 0xfff3de
            : pillowTrim[variant % pillowTrim.length]
        : i % 3
          ? enamel
          : kind === 'plate'
            ? cobalt
            : celadon;
      this.shards.setColorAt(i, new THREE.Color(c));
    }
    this.root.add(this.pivot, this.ring, this.outerRing);
    if (pillow) {
      this.puffRoot.add(this.puffRing, this.shards);
    } else {
      this.root.add(this.shards);
    }

    if (kind === 'can') {
      const sg = new THREE.Group();
      sg.visible = false;
      const puddle = new THREE.Mesh(
        new THREE.PlaneGeometry(66, 66),
        new THREE.MeshBasicMaterial({
          map: getSpillPuddleTexture(),
          transparent: true,
          depthWrite: false,
        })
      );
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(4, 1.0, 0);
      sg.add(puddle);

      for (const [cx, cz, r, col] of [
        [2, -2, 6.2, salmonMeat],
        [12, 5, 5.4, salmonLight],
        [-2, 9, 5.2, salmonMeat],
        [10, -9, 4.8, salmonLight],
        [18, -1, 4.4, salmonGravy],
        [5, 13, 4.2, salmonLight],
        [-7, -7, 4.5, salmonMeat],
      ] as const) {
        const mat = new THREE.MeshPhysicalMaterial({
          color: col,
          roughness: 0.3,
          clearcoat: 0.65,
          emissive: 0xffaa70,
          emissiveIntensity: 0.22,
        });
        this.spillChunkMats.push(mat);
        const chunk = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
        chunk.position.set(cx, 3.0, cz);
        chunk.scale.set(1.25, 0.56, 1.05);
        chunk.rotation.set(0.3, cx * 0.4, cz * 0.2);
        chunk.castShadow = true;
        chunk.receiveShadow = true;
        sg.add(chunk);
        this.spillChunks.push(chunk);
      }

      for (let i = 0; i < 4; i++) {
        const sp = new THREE.Mesh(
          new THREE.OctahedronGeometry(2.6, 0),
          new THREE.MeshBasicMaterial({
            color: i % 2 ? 0x7ef7b2 : 0xfff08a,
            transparent: true,
            opacity: 0.85,
          })
        );
        sg.add(sp);
        this.spillSparkles.push(sp);
      }

      this.spillGroup = sg;
      this.root.add(sg);
    }
  }

  update(item: KitchenItem, engine: GameEngine) {
    const { state, age, pos, z } = item;
    const pillow = item.kind === 'pillow';
    this.root.visible =
      state === 'ready' ||
      state === 'opened' ||
      state === 'air' ||
      (item.kind !== 'can' && state === 'broken' && age < 0.86);
    if (this.root.visible) {
      this.root.position.set(pos.x, z, pos.y);
      this.pivot.visible = state !== 'broken';
      this.ring.visible = state === 'ready' || state === 'opened';
      this.outerRing.visible = state === 'ready' || state === 'opened';
      if (!pillow) this.shards.visible = state === 'broken' && item.kind !== 'can';
      if (this.spillGroup) this.spillGroup.visible = state === 'opened';
      if (item.kind === 'can') {
        this.model.setCanOpened(state === 'opened', item.foodAmount);
      }

      const t = engine.simTime;
      if (state === 'ready' && item.rackAccess) {
        // Stand the plates in their actual slots, slightly tilted toward the player.
        this.ring.visible = false;
        this.outerRing.visible = false;
        this.model.setInteractiveGlow(0);
        const rise = THREE.MathUtils.smoothstep(age, 0, 0.18);
        this.pivot.position.y = 25 - 12 * (1 - rise);
        this.pivot.rotation.set(-0.12, 1.14, -0.08, 'YXZ');
        this.pivot.scale.setScalar(1.22 * rise);
      } else if (state === 'opened') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 5.2);
        const foodScale = 0.45 + 0.55 * Math.max(0.05, item.foodAmount);
        this.pivot.position.set(-19, 12.2, -3);
        this.pivot.rotation.set(0.18, Math.PI * 0.45, -0.08, 'YXZ');
        this.pivot.scale.setScalar(1.08);
        this.model.setInteractiveGlow(0.2 + 0.18 * pulse, 0x7ef7b2);

        if (this.spillGroup) {
          this.spillGroup.scale.set(foodScale, foodScale, foodScale);
          for (const m of this.spillChunkMats) {
            m.emissiveIntensity = 0.16 + 0.18 * pulse;
          }
          this.spillSparkles.forEach((sp, i) => {
            const cycle = (t * 0.85 + i * 0.25) % 1;
            const ang = i * 1.65 + t * 1.1;
            const rad = 10 + (i % 2) * 10;
            sp.position.set(4 + Math.cos(ang) * rad, 6 + cycle * 26, Math.sin(ang) * rad);
            sp.rotation.set(t * 3, t * 2, 0);
            const s = Math.sin(cycle * Math.PI);
            sp.scale.setScalar(s * 1.15);
            (sp.material as THREE.MeshBasicMaterial).opacity = 0.9 * s;
          });
        }

        const ringScale = (1.28 + 0.1 * pulse) * Math.max(0.7, foodScale);
        this.ring.material.color.setHex(0x6cf5a5);
        this.ring.position.set(2, 1.5, 0);
        this.ring.scale.setScalar(ringScale);
        this.ring.material.opacity = 0.72 + 0.26 * pulse;

        this.outerRing.material.color.setHex(0xfff08a);
        this.outerRing.position.set(2, 1.3, 0);
        this.outerRing.scale.setScalar(ringScale * (1.08 + 0.08 * pulse));
        this.outerRing.material.opacity = 0.42 + 0.28 * (1 - pulse);
      } else if (state === 'ready') {
        const pulse = 0.5 + 0.5 * Math.sin(t * 4.2);
        const baseY = pillow ? 9 * PILLOW_VISUAL_SCALE : 3.2;
        this.pivot.position.set(0, baseY + (pulse - 0.5) * (pillow ? 2.8 : 2.4), 0);
        this.pivot.rotation.set(
          -Math.PI / 2,
          0,
          item.kind === 'can' ? t * 0.85 : pillow ? (item.variant ?? 0) * 0.35 - 0.25 : -0.9
        );
        this.pivot.scale.setScalar(item.kind === 'can' ? 1.16 : 1);
        this.model.setInteractiveGlow(
          (pillow ? 0.08 : 0.14) + (pillow ? 0.1 : 0.18) * pulse,
          item.kind === 'can' ? 0xffbe55 : 0xffcf6e
        );

        const baseRing = pillow ? 1.32 * PILLOW_VISUAL_SCALE : 1.0;
        this.ring.material.color.setHex(item.kind === 'can' ? 0xffb84d : 0xffc545);
        this.ring.position.set(0, 1.8, 0);
        this.ring.scale.setScalar(baseRing * (1.0 + 0.1 * pulse));
        this.ring.material.opacity = 0.78 + 0.2 * pulse;

        this.outerRing.material.color.setHex(0xfff2a6);
        this.outerRing.position.set(0, 1.5, 0);
        this.outerRing.scale.setScalar(baseRing * (1.12 + 0.14 * pulse));
        this.outerRing.material.opacity = 0.35 + 0.25 * (1 - pulse);
      } else if (state === 'air') {
        this.model.setInteractiveGlow(0.1, 0xffc458);
        this.pivot.scale.setScalar(item.kind === 'can' ? 1.15 : pillow ? 1.12 : 1);
        this.pivot.position.set(0, 0, 0);
        this.pivot.rotation.set(
          -Math.PI / 2 + (item.kind === 'plate' ? 0.22 : pillow ? age * 9 : age * 13),
          -item.angle,
          age * (pillow ? 12 : 18),
          'YXZ'
        );
      } else if (!pillow && item.kind !== 'can') {
        this.model.setInteractiveGlow(0);
        if (item.groundBurst && age < 0.32) {
          this.ring.visible = true;
          const u = age / 0.32;
          this.ring.position.set(0, 1.8, 0);
          this.ring.scale.setScalar((SHARD_RADIUS / 25) * (1 - (1 - u) ** 4));
          this.ring.material.color.setHex(0xffe790);
          this.ring.material.opacity = 0.8 * (1 - u);
        }
        for (let i = 0; i < this.shards.count; i++) {
          const a = i * 2.4;
          const reach = item.groundBurst
            ? SHARD_RADIUS * (0.45 + (0.55 * i) / (this.shards.count - 1))
            : 28 + i * 2;
          const length = reach * (1 - Math.exp(-7 * age));
          const x = length * Math.cos(a),
            y = length * Math.sin(a);
          const surface = getJumpableSurfaceAt(engine.arena, { x: pos.x + x, y: pos.y + y }, 0);
          const speed = 104 + ((i * 41) % 106);
          const land = (speed + Math.sqrt(speed ** 2 + 1600 * Math.max(0, z - surface))) / 800;
          const tt = age - land;
          const h =
            tt < 0
              ? z + speed * age - 400 * age ** 2
              : surface + Math.max(0, 65 * tt - 400 * tt * tt);
          this.shard.position.set(x, Math.max(surface, h) + 2 - z, y);
          this.shard.rotation.set(age * 9 + a, a, age * 16);
          this.shard.scale
            .set(5, 2, 4)
            .multiplyScalar(THREE.MathUtils.clamp((0.86 - age) * 4, 0, 1));
          this.shard.updateMatrix();
          this.shards.setMatrixAt(i, this.shard.matrix);
        }
        this.shards.instanceMatrix.needsUpdate = true;
      }
    }

    if (pillow) {
      const pAge = item.puffAge;
      const showPuff = pAge !== undefined && pAge < 0.92 && !!item.puffPos;
      this.puffRoot.visible = showPuff;
      if (showPuff && item.puffPos) {
        const px = item.puffPos.x;
        const pz = item.puffPos.y;
        const py = item.puffZ ?? 0;
        this.puffRoot.position.set(px, py, pz);
        this.puffRing.visible = pAge < 0.38;
        if (this.puffRing.visible) {
          const u = pAge / 0.38;
          this.puffRing.position.y = 2.2;
          this.puffRing.scale.setScalar((PILLOW_IMPACT_RADIUS / 25) * (1 - (1 - u) ** 3));
          this.puffRing.material.opacity = 0.82 * (1 - u);
        }
        this.shards.visible = true;
        for (let i = 0; i < this.shards.count; i++) {
          const a = i * 2.39996;
          const reach = PILLOW_IMPACT_RADIUS * (0.38 + 0.65 * (i / (this.shards.count - 1)));
          const spread = reach * (1 - Math.exp(-5.2 * pAge));
          const sway = Math.sin(pAge * 8 + i * 1.7) * 8;
          const fx = spread * Math.cos(a) + sway * Math.sin(a);
          const fz = spread * Math.sin(a) - sway * Math.cos(a);
          const lift = 36 + (i % 5) * 14;
          const fy = Math.max(
            2,
            lift * Math.sin(Math.min(1, pAge / 0.85) * Math.PI * 0.72) + 18 * (1 - pAge)
          );
          this.shard.position.set(fx, fy, fz);
          this.shard.rotation.set(pAge * 4 + a, a + pAge * 2.5, Math.sin(pAge * 7 + i) * 0.9);
          const fade = THREE.MathUtils.clamp((0.92 - pAge) * 3.5, 0, 1);
          this.shard.scale.set(7.5 * fade, 1.3 * fade, 3.2 * fade);
          this.shard.updateMatrix();
          this.shards.setMatrixAt(i, this.shard.matrix);
        }
        this.shards.instanceMatrix.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.root.removeFromParent();
    this.puffRoot.removeFromParent();
    this.model.dispose();
    this.shards.dispose();
    for (const o of [this.shards, this.ring, this.outerRing, this.puffRing]) {
      o.geometry.dispose();
      const mat = o.material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
    }
    if (this.spillGroup) {
      this.spillGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (o.material instanceof THREE.Material) o.material.dispose();
        }
      });
    }
  }
}

export class KitchenItems3D {
  private slots: KitchenSlot[] = [];
  private signature = '';
  update(engine: GameEngine, root: THREE.Group) {
    const items = engine.kitchenItems;
    const sig = items.map((i) => `${i.kind}:${i.variant ?? 0}`).join(',');
    if (sig !== this.signature) {
      this.dispose();
      this.signature = sig;
      this.slots = items.map((item) => new KitchenSlot(item.kind, item.variant ?? 0));
      for (const slot of this.slots) {
        root.add(slot.root);
        if (slot.kind === 'pillow') root.add(slot.puffRoot);
      }
    }
    items.forEach((item, i) => this.slots[i].update(item, engine));
  }
  dispose() {
    for (const slot of this.slots) slot.dispose();
    this.slots.length = 0;
    this.signature = '';
  }
}
