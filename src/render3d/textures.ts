import * as THREE from 'three';
import { hashString, mixColor, mulberry32, shade } from '../render/view';

function make2dCanvas(
  w: number,
  h: number
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D context unavailable for procedural 3D texture');
  return [c, ctx];
}

/**
 * High-density 320x320 seamless RGBA DataTexture for plush shell-rendered fur.
 *   R = tapered fiber strand height [0..255] (fine plush pile + soft clumps)
 *   G = fiber-to-fiber sheen/tonal variation [0..255]
 *   B = directional comb / curl X [0..255]
 *   A = directional comb / curl Y [0..255]
 */
export function createFurNoiseTexture(): THREE.DataTexture {
  const size = 320;
  const data = new Uint8Array(size * size * 4);
  const rng = mulberry32(hashString('plush-cat-vivid-fur-v2'));

  const cells = 80; // 6,400 primary tapered plush fibers per tile
  const cellPx = size / cells;
  const cx = new Float32Array(cells * cells);
  const cy = new Float32Array(cells * cells);
  const ch = new Float32Array(cells * cells);
  const ct = new Float32Array(cells * cells);
  const cr = new Float32Array(cells * cells);

  const clumpN = 20;
  const clumpVal = new Float32Array(clumpN * clumpN);
  const clumpCurlX = new Float32Array(clumpN * clumpN);
  const clumpCurlY = new Float32Array(clumpN * clumpN);
  for (let i = 0; i < clumpN * clumpN; i++) {
    clumpVal[i] = 0.78 + rng() * 0.22;
    const ang = rng() * Math.PI * 2;
    clumpCurlX[i] = Math.cos(ang);
    clumpCurlY[i] = Math.sin(ang);
  }

  const sampleBilinear = (
    arr: Float32Array,
    n: number,
    u: number,
    v: number
  ): number => {
    const fx = u * n;
    const fy = v * n;
    const x0 = Math.floor(fx) % n;
    const y0 = Math.floor(fy) % n;
    const x1 = (x0 + 1) % n;
    const y1 = (y0 + 1) % n;
    const tx = fx - Math.floor(fx);
    const ty = fy - Math.floor(fy);
    const a = arr[y0 * n + x0] * (1 - tx) + arr[y0 * n + x1] * tx;
    const b = arr[y1 * n + x0] * (1 - tx) + arr[y1 * n + x1] * tx;
    return a * (1 - ty) + b * ty;
  };

  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const idx = gy * cells + gx;
      cx[idx] = (gx + 0.15 + rng() * 0.7) * cellPx;
      cy[idx] = (gy + 0.15 + rng() * 0.7) * cellPx;
      const clump = sampleBilinear(clumpVal, clumpN, gx / cells, gy / cells);
      ch[idx] = (0.38 + Math.pow(rng(), 0.5) * 0.62) * clump;
      ct[idx] = rng();
      cr[idx] = (0.55 + rng() * 0.34) * cellPx;
    }
  }

  const microRng = mulberry32(hashString('plush-velour-undercoat-v2'));

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const gx0 = Math.floor(px / cellPx);
      const gy0 = Math.floor(py / cellPx);

      let bestH = 0.1;
      let bestTone = 0.5;

      for (let oy = -1; oy <= 1; oy++) {
        const gy = (gy0 + oy + cells) % cells;
        const wrapY = gy0 + oy < 0 ? -size : gy0 + oy >= cells ? size : 0;
        for (let ox = -1; ox <= 1; ox++) {
          const gx = (gx0 + ox + cells) % cells;
          const wrapX = gx0 + ox < 0 ? -size : gx0 + ox >= cells ? size : 0;
          const cIdx = gy * cells + gx;
          // Slight anisotropic fiber elongation for brushed plush feel
          const dx = (px - (cx[cIdx] + wrapX)) * 1.08;
          const dy = (py - (cy[cIdx] + wrapY)) * 0.88;
          const rad = cr[cIdx];
          const d2 = (dx * dx + dy * dy) / (rad * rad);
          if (d2 < 1.0) {
            const profile = Math.sqrt(1.0 - d2);
            const h = ch[cIdx] * (0.22 + 0.78 * profile);
            if (h > bestH) {
              bestH = h;
              bestTone = ct[cIdx];
            }
          }
        }
      }

      const m = microRng();
      const undercoat = 0.26 + m * 0.4;
      const finalH = Math.min(1, Math.max(bestH, undercoat));
      const u = px / size;
      const v = py / size;
      const curlX = sampleBilinear(clumpCurlX, clumpN, u, v) * 0.5 + 0.5;
      const curlY = sampleBilinear(clumpCurlY, clumpN, u, v) * 0.5 + 0.5;

      const outIdx = (py * size + px) * 4;
      data[outIdx] = Math.round(finalH * 255);
      data[outIdx + 1] = Math.round((bestTone * 0.72 + m * 0.28) * 255);
      data[outIdx + 2] = Math.round(curlX * 255);
      data[outIdx + 3] = Math.round(curlY * 255);
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createSoftShadowTexture(): THREE.CanvasTexture {
  const [c, g] = make2dCanvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 5, 64, 64, 62);
  grad.addColorStop(0, 'rgba(30, 14, 6, 0.64)');
  grad.addColorStop(0.45, 'rgba(30, 14, 6, 0.36)');
  grad.addColorStop(0.78, 'rgba(30, 14, 6, 0.12)');
  grad.addColorStop(1, 'rgba(30, 14, 6, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft rounded-rectangle ambient occlusion shadow pad placed beneath sofas,
 * cat trees, and cardboard boxes so furniture looks grounded on the floor.
 */
export function createRectAoTexture(): THREE.CanvasTexture {
  const [c, g] = make2dCanvas(128, 128);
  g.clearRect(0, 0, 128, 128);
  for (let i = 16; i >= 0; i--) {
    const pad = 6 + i * 1.4;
    const alpha = 0.042 * (1 - i / 17);
    g.fillStyle = `rgba(28, 12, 4, ${alpha.toFixed(4)})`;
    g.beginPath();
    g.roundRect(pad, pad, 128 - pad * 2, 128 - pad * 2, 22 - i * 0.7);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createHardwoodTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const W = 1536;
  const H = 1152;
  const [c, g] = make2dCanvas(W, H);
  const [bc, bg] = make2dCanvas(W, H);
  const [rc, rg] = make2dCanvas(W, H);
  const rng = mulberry32(hashString('living-room-3d-natural-white-oak-v3'));

  const tones = ['#c8915a', '#bc834d', '#d19c66', '#b37943', '#cca06e', '#c18952'];
  const grout = '#5c3417';

  bg.fillStyle = '#dcdcdc';
  bg.fillRect(0, 0, W, H);
  rg.fillStyle = '#686868';
  rg.fillRect(0, 0, W, H);

  // 52 rows across 900 world units -> realistic ~17cm wide European white-oak floorboards
  const rows = 52;
  const rowH = H / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    let x = -rng() * 240;
    while (x < W) {
      const len = 170 + rng() * 260;
      const tA = tones[Math.floor(rng() * tones.length)];
      const tB = tones[Math.floor(rng() * tones.length)];
      const tone = mixColor(tA, tB, rng());

      const plank = g.createLinearGradient(0, y, 0, y + rowH);
      plank.addColorStop(0, shade(tone, 0.08));
      plank.addColorStop(0.45, tone);
      plank.addColorStop(1, shade(tone, -0.07));
      g.fillStyle = plank;
      g.fillRect(x, y, len, rowH);

      // Per-plank satin polyurethane finish variation
      const roughVal = Math.round(74 + rng() * 54);
      rg.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rg.fillRect(x, y, len, rowH);

      // Fine longitudinal oak pores & medullary rays
      g.fillStyle = `rgba(88, 45, 16, ${0.05 + rng() * 0.05})`;
      for (let p = 0; p < 7; p++) {
        const py = y + 2 + rng() * (rowH - 4);
        const px = x + rng() * len * 0.4;
        const pw = len * (0.3 + rng() * 0.55);
        g.fillRect(px, py, Math.min(pw, x + len - px), 0.9);
      }

      // Organic cathedral heartwood grain curves
      g.strokeStyle = `rgba(84, 42, 14, ${0.13 + rng() * 0.1})`;
      bg.strokeStyle = 'rgba(165, 165, 165, 0.55)';
      rg.strokeStyle = 'rgba(136, 136, 136, 0.32)';
      g.lineWidth = 1.05;
      bg.lineWidth = 1.0;
      rg.lineWidth = 1.0;
      for (let k = 0; k < 4; k++) {
        const gy = y + 2.5 + rng() * (rowH - 5);
        const w1 = (rng() - 0.5) * 5.5;
        const w2 = (rng() - 0.5) * 5.5;
        for (const ctx of [g, bg, rg]) {
          ctx.beginPath();
          ctx.moveTo(x, gy);
          ctx.bezierCurveTo(
            x + len * 0.32,
            gy + w1,
            x + len * 0.68,
            gy + w2,
            x + len,
            gy
          );
          ctx.stroke();
        }
      }

      // Occasional natural wood knot with concentric grain halo
      if (rng() < 0.22 && len > 190) {
        const kx = x + 26 + rng() * (len - 52);
        const ky = y + rowH * (0.28 + rng() * 0.44);
        g.fillStyle = 'rgba(72, 34, 11, 0.34)';
        g.beginPath();
        g.ellipse(kx, ky, 3.6, 1.9, (rng() - 0.5) * 0.25, 0, Math.PI * 2);
        g.fill();
        g.strokeStyle = 'rgba(72, 34, 11, 0.16)';
        g.beginPath();
        g.ellipse(kx, ky, 7.2, 3.2, 0, 0, Math.PI * 2);
        g.stroke();
      }

      // Micro-beveled end butt joint
      g.fillStyle = grout;
      g.fillRect(x, y, 1.5, rowH);
      g.fillStyle = 'rgba(255, 238, 210, 0.16)';
      g.fillRect(x + 1.5, y, 1.1, rowH);
      bg.fillStyle = '#383838';
      bg.fillRect(x, y, 2.0, rowH);
      rg.fillStyle = '#e0e0e0';
      rg.fillRect(x, y, 2.0, rowH);

      x += len;
    }

    // Tongue-and-groove longitudinal seam (subtle natural micro-bevel without harsh striping)
    g.fillStyle = 'rgba(74, 38, 14, 0.55)';
    g.fillRect(0, y + rowH - 1.2, W, 1.2);
    g.fillStyle = 'rgba(255, 240, 214, 0.08)';
    g.fillRect(0, y, W, 0.9);

    bg.fillStyle = '#484848';
    bg.fillRect(0, y + rowH - 1.5, W, 1.5);
    rg.fillStyle = '#d4d4d4';
    rg.fillRect(0, y + rowH - 1.5, W, 1.5);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.anisotropy = 8;

  return { map, bumpMap, roughnessMap };
}

/**
 * Woven wool geometric kilim / Scandinavian living-room area rug (rectangular 610 x 470).
 */
export function createLivingRoomRugTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const W = 1024;
  const H = 788;
  const [c, g] = make2dCanvas(W, H);
  const [bc, bg] = make2dCanvas(W, H);
  const rng = mulberry32(hashString('living-room-woven-kilim-rug-v3'));

  const ivory = '#efe4d2';
  const warmOat = '#e5d5be';
  const terracotta = '#bf5b43';
  const deepTeal = '#2f6b64';
  const ochre = '#d49b45';
  const charcoal = '#4a3d35';

  // Base heathered wool field
  const baseGrad = g.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, W * 0.62);
  baseGrad.addColorStop(0, '#f5ecdd');
  baseGrad.addColorStop(0.7, ivory);
  baseGrad.addColorStop(1, warmOat);
  g.fillStyle = baseGrad;
  g.fillRect(0, 0, W, H);

  // Outer terracotta woven binding & layered geometric kilim borders
  g.strokeStyle = terracotta;
  g.lineWidth = 18;
  g.strokeRect(9, 9, W - 18, H - 18);

  g.strokeStyle = deepTeal;
  g.lineWidth = 5;
  g.strokeRect(28, 28, W - 56, H - 56);

  // Geometric stepped-diamond border band
  const bandInset = 44;
  g.strokeStyle = terracotta;
  g.lineWidth = 16;
  g.strokeRect(bandInset, bandInset, W - bandInset * 2, H - bandInset * 2);

  g.fillStyle = '#f6eee0';
  const drawDiamond = (dx: number, dy: number, rx: number, ry: number, col: string) => {
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(dx, dy - ry);
    g.lineTo(dx + rx, dy);
    g.lineTo(dx, dy + ry);
    g.lineTo(dx - rx, dy);
    g.closePath();
    g.fill();
  };

  for (let x = bandInset + 22; x <= W - bandInset - 22; x += 32) {
    drawDiamond(x, bandInset, 8, 5.5, '#f6eee0');
    drawDiamond(x, H - bandInset, 8, 5.5, '#f6eee0');
    drawDiamond(x + 16, bandInset, 4.5, 3.5, ochre);
    drawDiamond(x + 16, H - bandInset, 4.5, 3.5, ochre);
  }
  for (let y = bandInset + 22; y <= H - bandInset - 22; y += 32) {
    drawDiamond(bandInset, y, 5.5, 8, '#f6eee0');
    drawDiamond(W - bandInset, y, 5.5, 8, '#f6eee0');
    drawDiamond(bandInset, y + 16, 3.5, 4.5, ochre);
    drawDiamond(W - bandInset, y + 16, 3.5, 4.5, ochre);
  }

  // Inner fine double-frame line
  g.strokeStyle = charcoal;
  g.lineWidth = 2.5;
  g.strokeRect(66, 66, W - 132, H - 132);
  g.strokeStyle = ochre;
  g.lineWidth = 3;
  g.strokeRect(75, 75, W - 150, H - 150);

  // Subtle Moroccan/Scandinavian geometric diamond trellis across inner ivory field
  g.save();
  g.beginPath();
  g.rect(82, 82, W - 164, H - 164);
  g.clip();

  g.strokeStyle = 'rgba(138, 108, 82, 0.22)';
  g.lineWidth = 3.2;
  const stepX = 112;
  const stepY = 92;
  for (let gx = 82 - stepX; gx < W + stepX; gx += stepX) {
    for (let gy = 82 - stepY; gy < H + stepY; gy += stepY) {
      g.beginPath();
      g.moveTo(gx + stepX * 0.5, gy);
      g.lineTo(gx + stepX, gy + stepY * 0.5);
      g.lineTo(gx + stepX * 0.5, gy + stepY);
      g.lineTo(gx, gy + stepY * 0.5);
      g.closePath();
      g.stroke();

      drawDiamond(gx + stepX * 0.5, gy + stepY * 0.5, 7, 5.5, 'rgba(191, 91, 67, 0.34)');
      drawDiamond(gx + stepX * 0.5, gy + stepY * 0.5, 3.2, 2.5, 'rgba(47, 107, 100, 0.38)');
    }
  }

  // Subtle central woven geometric medallion (partially visible around coffee table)
  drawDiamond(W / 2, H / 2, 136, 98, 'rgba(47, 107, 100, 0.16)');
  drawDiamond(W / 2, H / 2, 118, 84, '#f3e8d6');
  drawDiamond(W / 2, H / 2, 98, 68, 'rgba(191, 91, 67, 0.25)');
  g.restore();

  // Corner woven medallions
  for (const [cx, cy] of [
    [108, 108],
    [W - 108, 108],
    [108, H - 108],
    [W - 108, H - 108],
  ]) {
    drawDiamond(cx, cy, 20, 20, deepTeal);
    drawDiamond(cx, cy, 11, 11, ochre);
    drawDiamond(cx, cy, 4.5, 4.5, '#f6eee0');
  }

  // Authentic warp-and-weft flatweave wool slub texture + high-detail textile bump map
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, W, H);

  for (let y = 0; y < H; y += 4) {
    bg.fillStyle = y % 8 === 0 ? 'rgba(210,210,210,0.28)' : 'rgba(60,60,60,0.24)';
    bg.fillRect(0, y, W, 2);
  }
  for (let x = 0; x < W; x += 6) {
    bg.fillStyle = x % 12 === 0 ? 'rgba(225,225,225,0.2)' : 'rgba(50,50,50,0.18)';
    bg.fillRect(x, 0, 2.5, H);
  }

  for (let i = 0; i < 11000; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const light = rng() < 0.52;
    const w = 2.0 + rng() * 3.5;
    g.fillStyle = light ? 'rgba(255,252,245,0.13)' : 'rgba(92,62,42,0.08)';
    g.fillRect(x, y, w, 1.8);
    bg.fillStyle = light ? '#c8c8c8' : '#464646';
    bg.fillRect(x, y, w, 1.8);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.anisotropy = 8;

  return { map, bumpMap };
}

/**
 * Seamless procedural furniture wood-grain map & bumpMap (for walnut & white-oak furniture).
 */
export function createFurnitureWoodTextures(
  baseHex: string,
  grainHex: string,
  seedTag: string
): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 256;
  const [c, g] = make2dCanvas(S, S);
  const [bc, bg] = make2dCanvas(S, S);
  const rng = mulberry32(hashString(seedTag));

  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, shade(baseHex, 0.06));
  grad.addColorStop(0.5, baseHex);
  grad.addColorStop(1, shade(baseHex, -0.06));
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);

  bg.fillStyle = '#888888';
  bg.fillRect(0, 0, S, S);

  // Fine wood fibers & subtle cathedral grain
  for (let i = 0; i < 120; i++) {
    const y = rng() * S;
    const alpha = 0.08 + rng() * 0.14;
    g.strokeStyle = grainHex;
    g.globalAlpha = alpha;
    g.lineWidth = 0.8 + rng() * 1.4;
    const amp = (rng() - 0.5) * 8;
    g.beginPath();
    g.moveTo(0, y);
    g.bezierCurveTo(S * 0.33, y + amp, S * 0.66, y - amp, S, y);
    g.stroke();

    bg.strokeStyle = rng() < 0.5 ? '#646464' : '#a8a8a8';
    bg.globalAlpha = 0.35;
    bg.lineWidth = 1.0;
    bg.beginPath();
    bg.moveTo(0, y);
    bg.bezierCurveTo(S * 0.33, y + amp, S * 0.66, y - amp, S, y);
    bg.stroke();
  }
  g.globalAlpha = 1;
  bg.globalAlpha = 1;

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

/**
 * Woven natural rattan / cane webbing texture for mid-century sideboard cabinet doors.
 */
export function createCaneWebbingTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 128;
  const [c, g] = make2dCanvas(S, S);
  const [bc, bg] = make2dCanvas(S, S);

  // Dark recessed cabinet interior behind open cane holes
  g.fillStyle = '#3b2618';
  g.fillRect(0, 0, S, S);
  bg.fillStyle = '#181818';
  bg.fillRect(0, 0, S, S);

  const step = 16;
  const drawStrip = (x1: number, y1: number, x2: number, y2: number, col: string, bCol: string, w: number) => {
    g.strokeStyle = col;
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();

    bg.strokeStyle = bCol;
    bg.lineWidth = w;
    bg.beginPath();
    bg.moveTo(x1, y1);
    bg.lineTo(x2, y2);
    bg.stroke();
  };

  // Diagonal cane strands first
  for (let k = -S; k < S * 2; k += step) {
    drawStrip(k, 0, k + S, S, '#be935b', '#9a9a9a', 3.0);
    drawStrip(k + S, 0, k, S, '#c79c63', '#ababab', 3.0);
  }
  // Horizontal & vertical woven rattan strands on top
  for (let i = step / 2; i < S; i += step) {
    drawStrip(0, i, S, i, '#d8b077', '#dcdcdc', 3.6);
    drawStrip(i, 0, i, S, '#e2bc84', '#f0f0f0', 3.4);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(3.5, 2.2);

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3.5, 2.2);

  return { map, bumpMap };
}

export function createSisalTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const W = 128;
  const H = 256;
  const [c, g] = make2dCanvas(W, H);
  const [bc, bg] = make2dCanvas(W, H);
  const rng = mulberry32(hashString('sisal-post-vivid'));

  const strandH = 8;
  for (let y = 0; y < H; y += strandH) {
    const grad = g.createLinearGradient(0, y, 0, y + strandH);
    grad.addColorStop(0, '#f5dcb4');
    grad.addColorStop(0.5, '#d8b27e');
    grad.addColorStop(1, '#8f6638');
    g.fillStyle = grad;
    g.fillRect(0, y, W, strandH);

    const bGrad = bg.createLinearGradient(0, y, 0, y + strandH);
    bGrad.addColorStop(0, '#9e9e9e');
    bGrad.addColorStop(0.45, '#ffffff');
    bGrad.addColorStop(1, '#262626');
    bg.fillStyle = bGrad;
    bg.fillRect(0, y, W, strandH);

    g.strokeStyle = 'rgba(102, 64, 28, 0.3)';
    g.lineWidth = 1.5;
    for (let x = -16; x < W + 16; x += 9) {
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 7, y + strandH);
      g.stroke();
    }
  }

  for (let i = 0; i < 260; i++) {
    g.fillStyle = rng() < 0.5 ? 'rgba(255,255,255,0.16)' : 'rgba(85,50,18,0.16)';
    g.fillRect(rng() * W, rng() * H, 2, 1.5);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(1, 2.5);

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(1, 2.5);

  return { map, bumpMap };
}

export function createCardboardTextures(): {
  sideMap: THREE.CanvasTexture;
  topMap: THREE.CanvasTexture;
} {
  const [sc, sg] = make2dCanvas(384, 256);
  const rng = mulberry32(hashString('kraft-corrugated-carton-v3'));
  const sideGrad = sg.createLinearGradient(0, 0, 0, 256);
  sideGrad.addColorStop(0, '#cca06a');
  sideGrad.addColorStop(0.55, '#be8e56');
  sideGrad.addColorStop(1, '#a3723d');
  sg.fillStyle = sideGrad;
  sg.fillRect(0, 0, 384, 256);

  // Subtle vertical corrugated fluting ribs & recycled kraft fibers
  for (let x = 0; x < 384; x += 6) {
    sg.fillStyle = 'rgba(255, 240, 214, 0.08)';
    sg.fillRect(x, 0, 2.5, 256);
    sg.fillStyle = 'rgba(72, 42, 16, 0.06)';
    sg.fillRect(x + 3, 0, 2.0, 256);
  }
  for (let i = 0; i < 650; i++) {
    sg.fillStyle = rng() < 0.5 ? 'rgba(84, 48, 18, 0.18)' : 'rgba(255, 238, 206, 0.15)';
    sg.fillRect(rng() * 384, rng() * 256, 1.5 + rng() * 2.5, 1.2);
  }

  // White thermal shipping label with barcode & priority stripe
  sg.save();
  sg.translate(42, 48);
  sg.rotate(-0.03);
  sg.fillStyle = '#f8f5ee';
  sg.fillRect(0, 0, 118, 86);
  sg.strokeStyle = 'rgba(40,30,20,0.22)';
  sg.lineWidth = 1.5;
  sg.strokeRect(0, 0, 118, 86);
  sg.fillStyle = '#d6453a';
  sg.fillRect(0, 0, 118, 13);
  sg.fillStyle = '#24201d';
  sg.fillRect(8, 21, 56, 4);
  sg.fillRect(8, 29, 78, 3);
  sg.fillRect(8, 36, 64, 3);
  // Crisp barcode bars
  let bx = 10;
  while (bx < 106) {
    const bw = rng() < 0.45 ? 1.6 : 3.2;
    sg.fillRect(bx, 50, bw, 24);
    bx += bw + (rng() < 0.5 ? 1.6 : 2.8);
  }
  sg.restore();

  // "THIS SIDE UP" arrows & umbrella handling stencil in dark ink
  sg.strokeStyle = 'rgba(58, 34, 14, 0.72)';
  sg.fillStyle = 'rgba(58, 34, 14, 0.72)';
  sg.lineWidth = 4.2;
  sg.lineCap = 'round';
  sg.strokeRect(250, 132, 88, 88);
  for (const ax of [278, 310]) {
    sg.beginPath();
    sg.moveTo(ax, 196);
    sg.lineTo(ax, 148);
    sg.moveTo(ax - 9, 160);
    sg.lineTo(ax, 148);
    sg.lineTo(ax + 9, 160);
    sg.stroke();
  }
  sg.fillRect(264, 203, 60, 5);

  const [tc, tg] = make2dCanvas(256, 256);
  tg.fillStyle = '#cfa26b';
  tg.fillRect(0, 0, 256, 256);
  tg.fillStyle = 'rgba(255, 238, 208, 0.08)';
  for (let x = 0; x < 256; x += 5) tg.fillRect(x, 0, 2.2, 256);
  tg.fillStyle = 'rgba(78, 44, 15, 0.5)';
  tg.fillRect(0, 126, 256, 4);
  tg.fillStyle = 'rgba(244, 222, 178, 0.9)';
  tg.fillRect(108, 0, 40, 256);
  tg.fillStyle = 'rgba(255, 255, 255, 0.32)';
  tg.fillRect(108, 0, 5, 256);

  const sideMap = new THREE.CanvasTexture(sc);
  sideMap.colorSpace = THREE.SRGBColorSpace;
  sideMap.anisotropy = 4;
  const topMap = new THREE.CanvasTexture(tc);
  topMap.colorSpace = THREE.SRGBColorSpace;
  topMap.anisotropy = 4;

  return { sideMap, topMap };
}

export function createUpholsteryBumpTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const rng = mulberry32(hashString('plush-boucle-sofa-v2'));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const weave =
        ((x + (y % 2) * 2) % 4 < 2 ? 32 : -26) + (y % 4 < 2 ? 20 : -20);
      const v = Math.max(
        0,
        Math.min(255, Math.round(128 + weave + (rng() - 0.5) * 34))
      );
      const idx = (y * size + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
