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

function drawPawMedallion(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  color: string
): void {
  g.fillStyle = color;
  g.beginPath();
  g.ellipse(x, y + s * 0.28, s * 0.42, s * 0.34, 0, 0, Math.PI * 2);
  g.fill();
  const toes: [number, number][] = [
    [-0.48, -0.12],
    [-0.18, -0.42],
    [0.18, -0.42],
    [0.48, -0.12],
  ];
  for (const [tx, ty] of toes) {
    g.beginPath();
    g.ellipse(
      x + tx * s,
      y + ty * s,
      s * 0.15,
      s * 0.19,
      tx * 0.6,
      0,
      Math.PI * 2
    );
    g.fill();
  }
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
  const W = 1024;
  const H = 768;
  const [c, g] = make2dCanvas(W, H);
  const [bc, bg] = make2dCanvas(W, H);
  const [rc, rg] = make2dCanvas(W, H);
  const rng = mulberry32(hashString('courtyard-3d-vivid-hardwood'));

  const tones = ['#d59557', '#c48144', '#b87338', '#dc9f62'];
  const grout = '#6b3e1c';

  bg.fillStyle = '#d4d4d4';
  bg.fillRect(0, 0, W, H);
  rg.fillStyle = '#626262'; // ~0.38 satin varnish roughness
  rg.fillRect(0, 0, W, H);

  const rows = 26;
  const rowH = H / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    let x = -rng() * 180;
    while (x < W) {
      const len = 115 + rng() * 155;
      const tA = tones[Math.floor(rng() * tones.length)];
      const tB = tones[Math.floor(rng() * tones.length)];
      const tone = mixColor(tA, tB, rng());

      const plank = g.createLinearGradient(0, y, 0, y + rowH);
      plank.addColorStop(0, shade(tone, 0.1));
      plank.addColorStop(0.5, tone);
      plank.addColorStop(1, shade(tone, -0.08));
      g.fillStyle = plank;
      g.fillRect(x, y, len, rowH);

      // Per-plank satin varnish roughness variation (0.28 .. 0.48)
      const roughVal = Math.round(72 + rng() * 52);
      rg.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
      rg.fillRect(x, y, len, rowH);

      // Organic cathedral wood-grain curves
      g.strokeStyle = `rgba(92, 46, 16, ${0.14 + rng() * 0.11})`;
      bg.strokeStyle = 'rgba(155, 155, 155, 0.6)';
      rg.strokeStyle = 'rgba(130, 130, 130, 0.35)';
      g.lineWidth = 1.15;
      bg.lineWidth = 1.1;
      rg.lineWidth = 1.1;
      for (let k = 0; k < 4; k++) {
        const gy = y + 3.5 + rng() * (rowH - 7);
        const w1 = (rng() - 0.5) * 7.5;
        const w2 = (rng() - 0.5) * 7.5;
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

      if (rng() < 0.25) {
        const kx = x + 14 + rng() * Math.max(10, len - 28);
        const ky = y + rowH * (0.3 + rng() * 0.4);
        g.fillStyle = 'rgba(84, 40, 14, 0.25)';
        g.beginPath();
        g.ellipse(kx, ky, 4.4, 2.2, 0, 0, Math.PI * 2);
        g.fill();
      }

      // Plank bevel seams (recessed in bump, matte in roughness)
      g.fillStyle = grout;
      g.fillRect(x, y, 1.8, rowH);
      bg.fillStyle = '#3c3c3c';
      bg.fillRect(x, y, 2.2, rowH);
      rg.fillStyle = '#dcdcdc';
      rg.fillRect(x, y, 2.2, rowH);

      x += len;
    }

    g.fillStyle = shade(grout, -0.14);
    g.fillRect(0, y + rowH - 1.7, W, 1.7);
    g.fillStyle = 'rgba(255, 240, 210, 0.22)';
    g.fillRect(0, y, W, 1.4);

    bg.fillStyle = '#363636';
    bg.fillRect(0, y + rowH - 2, W, 2);
    rg.fillStyle = '#dcdcdc';
    rg.fillRect(0, y + rowH - 2, W, 2);
  }

  for (let i = 0; i < 10; i++) {
    const px = 72 + i * 94;
    const py = i % 2 === 0 ? 78 : 104;
    drawPawMedallion(g, px, py, 13, 'rgba(95, 48, 18, 0.14)');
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

export function createOvalRugTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const W = 896;
  const H = 672;
  const [c, g] = make2dCanvas(W, H);
  const [bc, bg] = make2dCanvas(W, H);
  const rng = mulberry32(hashString('courtyard-3d-vivid-rug'));

  const cx = W / 2;
  const cy = H / 2;
  const rx = W * 0.486;
  const ry = H * 0.486;

  const coral = '#e55b5b';
  const gold = '#f8c353';

  g.fillStyle = coral;
  g.fillRect(0, 0, W, H);

  const rings: [number, string][] = [
    [1.0, coral],
    [0.935, '#fff4e2'],
    [0.865, '#d44c4c'],
    [0.805, '#ffebd0'],
  ];
  for (const [k, col] of rings) {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(cx, cy, rx * k, ry * k, 0, 0, Math.PI * 2);
    g.fill();
  }

  // Subtle inner woven cream radial warmth
  const innerGlow = g.createRadialGradient(cx, cy, 10, cx, cy, rx * 0.8);
  innerGlow.addColorStop(0, 'rgba(255, 252, 245, 0.55)');
  innerGlow.addColorStop(1, 'rgba(240, 200, 155, 0.15)');
  g.fillStyle = innerGlow;
  g.beginPath();
  g.ellipse(cx, cy, rx * 0.8, ry * 0.8, 0, 0, Math.PI * 2);
  g.fill();

  // Golden scalloped dots band
  g.fillStyle = gold;
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    g.beginPath();
    g.arc(
      cx + Math.cos(a) * rx * 0.9,
      cy + Math.sin(a) * ry * 0.9,
      9.5,
      0,
      Math.PI * 2
    );
    g.fill();
  }

  // Central paw-print medallion
  drawPawMedallion(g, cx, cy, 102, 'rgba(229, 91, 91, 0.82)');

  // Dense woven bouclé rug pile texture + bump map
  bg.fillStyle = '#808080';
  bg.fillRect(0, 0, W, H);
  for (let i = 0; i < 6500; i++) {
    const x = rng() * W;
    const y = rng() * H;
    const light = rng() < 0.5;
    g.fillStyle = light ? 'rgba(255,255,255,0.14)' : 'rgba(115, 38, 28, 0.09)';
    g.fillRect(x, y, 2.4, 2.4);
    bg.fillStyle = light ? '#c4c4c4' : '#4a4a4a';
    bg.fillRect(x, y, 2.4, 2.4);
  }

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.anisotropy = 8;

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
  const [sc, sg] = make2dCanvas(256, 128);
  const sideGrad = sg.createLinearGradient(0, 0, 0, 128);
  sideGrad.addColorStop(0, '#d2985a');
  sideGrad.addColorStop(1, '#ac7238');
  sg.fillStyle = sideGrad;
  sg.fillRect(0, 0, 256, 128);

  sg.fillStyle = 'rgba(255, 238, 208, 0.09)';
  for (let x = 0; x < 256; x += 5) sg.fillRect(x, 0, 2.2, 128);

  // Glossy packing tape overhang
  sg.fillStyle = 'rgba(244, 222, 178, 0.92)';
  sg.fillRect(108, 0, 40, 44);
  sg.fillStyle = 'rgba(255, 255, 255, 0.35)';
  sg.fillRect(108, 0, 40, 5);

  // crisp shipping stamp & arrows
  sg.strokeStyle = 'rgba(68, 38, 14, 0.68)';
  sg.lineWidth = 4.5;
  sg.lineCap = 'round';
  for (const ax of [34, 54]) {
    sg.beginPath();
    sg.moveTo(ax, 98);
    sg.lineTo(ax, 54);
    sg.moveTo(ax - 7, 64);
    sg.lineTo(ax, 54);
    sg.lineTo(ax + 7, 64);
    sg.stroke();
  }
  sg.fillStyle = 'rgba(68, 38, 14, 0.68)';
  sg.fillRect(26, 104, 36, 4);

  const cx = 188;
  const cy = 78;
  sg.beginPath();
  sg.arc(cx, cy, 18, 0, Math.PI * 2);
  sg.moveTo(cx - 15, cy - 10);
  sg.lineTo(cx - 13, cy - 28);
  sg.lineTo(cx - 3, cy - 17);
  sg.moveTo(cx + 15, cy - 10);
  sg.lineTo(cx + 13, cy - 28);
  sg.lineTo(cx + 3, cy - 17);
  sg.stroke();
  sg.beginPath();
  sg.arc(cx - 6, cy - 2, 2.6, 0, Math.PI * 2);
  sg.arc(cx + 6, cy - 2, 2.6, 0, Math.PI * 2);
  sg.fill();

  const [tc, tg] = make2dCanvas(256, 256);
  tg.fillStyle = '#dfa96c';
  tg.fillRect(0, 0, 256, 256);
  tg.fillStyle = 'rgba(255, 238, 208, 0.09)';
  for (let x = 0; x < 256; x += 5) tg.fillRect(x, 0, 2.2, 256);
  tg.fillStyle = 'rgba(78, 44, 15, 0.48)';
  tg.fillRect(0, 126, 256, 4);
  tg.fillStyle = 'rgba(244, 222, 178, 0.94)';
  tg.fillRect(108, 0, 40, 256);
  tg.fillStyle = 'rgba(255, 255, 255, 0.35)';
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
