import * as THREE from 'three';

/**
 * Mocha's cardboard scratcher club: a long flat plank of corrugated cardboard, the kind cats
 * shred on the living-room floor. Built from two halves so it can snap in the middle on the
 * finale slam (the handle half stays in his paws, the top half goes flying).
 *
 * Local frame (rig group units, the cat is ~58 long): the grip is at the origin, the long axis
 * is +Y (handle end slightly below the grip, the business end far up +Y), the wide scratching
 * faces look along ±Z, the thin edges along ±X.
 */

export const SCRATCHER_LENGTH = 46;
export const SCRATCHER_WIDTH = 10;
export const SCRATCHER_THICK = 4.2;
/** Handle end sticks out this far below the paws */
const HANDLE_BELOW = 5;
/** Fraction of the length where it snaps */
const SNAP_AT = 0.46;

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d') as CanvasRenderingContext2D];
}

/** The wide scratching face: tightly packed corrugated strips, clawed up and fuzzy. */
function faceTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(64, 256);
  g.fillStyle = '#c4935c';
  g.fillRect(0, 0, 64, 256);
  // Strip edges run across the plank
  for (let y = 0; y < 256; y += 4) {
    const shade = 0.75 + 0.25 * Math.sin(y * 0.7);
    g.fillStyle = `rgba(110, 70, 32, ${0.45 * shade})`;
    g.fillRect(0, y, 64, 1.4);
    g.fillStyle = 'rgba(240, 205, 150, 0.35)';
    g.fillRect(0, y + 2, 64, 1);
  }
  // Shredded claw marks
  g.strokeStyle = 'rgba(245, 222, 180, 0.6)';
  g.lineWidth = 1.2;
  for (let i = 0; i < 22; i++) {
    const x = 6 + Math.random() * 52;
    const y = 10 + Math.random() * 236;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (Math.random() - 0.5) * 6, y + 10 + Math.random() * 14);
    g.stroke();
  }
  // Darker rim so the plank reads at a distance
  g.strokeStyle = 'rgba(80, 48, 20, 0.7)';
  g.lineWidth = 3;
  g.strokeRect(1.5, 1.5, 61, 253);
  // Little printed paw on the face
  g.fillStyle = 'rgba(90, 50, 22, 0.55)';
  const px = 32;
  const py = 200;
  g.beginPath();
  g.ellipse(px, py, 7, 6, 0, 0, Math.PI * 2);
  g.fill();
  for (const [dx, dy] of [[-8, -9], [-3, -13], [3, -13], [8, -9]] as const) {
    g.beginPath();
    g.ellipse(px + dx, py + dy, 2.6, 3.2, 0, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The thin edges and ends: kraft liner with the wavy flute showing through. */
function edgeTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(32, 128);
  g.fillStyle = '#d9b07a';
  g.fillRect(0, 0, 32, 128);
  g.strokeStyle = 'rgba(120, 78, 36, 0.75)';
  g.lineWidth = 1.4;
  for (let x = 4; x < 32; x += 8) {
    g.beginPath();
    for (let y = 0; y <= 128; y += 2) {
      const xx = x + Math.sin(y * 0.55) * 2.6;
      if (y === 0) g.moveTo(xx, y);
      else g.lineTo(xx, y);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Torn cardboard end: a box whose top face is pushed into jagged teeth. */
function jaggedBox(w: number, h: number, d: number, jagTop: boolean, jagBottom: boolean): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, 8, 1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const tooth = Math.abs(Math.sin((x / w) * Math.PI * 5 + 0.7)) * 2.6 + 0.4;
    if (jagTop && y > 0) pos.setY(i, y - tooth);
    if (jagBottom && y < 0) pos.setY(i, y + tooth);
  }
  geo.computeVertexNormals();
  return geo;
}

export class ScratcherProp {
  /** Placed at the paws' grip point, +Y along the scratcher */
  public readonly group = new THREE.Group();
  /** Handle half (stays in the paws) */
  public readonly lower = new THREE.Group();
  /** Business half (snaps off on the slam) */
  public readonly upper = new THREE.Group();
  private readonly lowerWhole: THREE.Mesh;
  private readonly lowerBroken: THREE.Mesh;
  private readonly upperWhole: THREE.Mesh;
  private readonly upperBroken: THREE.Mesh;
  private readonly disposables: { dispose: () => void }[] = [];
  /** Grip-space position of the snap point */
  public readonly snapY: number;
  /** Grip-space position of the far end */
  public readonly tipY: number;

  constructor() {
    const face = faceTexture();
    const edge = edgeTexture();
    const faceMat = new THREE.MeshStandardMaterial({ map: face, roughness: 0.92 });
    const edgeMat = new THREE.MeshStandardMaterial({ map: edge, roughness: 0.95 });
    const tornMat = new THREE.MeshStandardMaterial({ color: '#e8c999', roughness: 1 });
    this.disposables.push(face, edge, faceMat, edgeMat, tornMat);
    // BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z
    const mats = [edgeMat, edgeMat, edgeMat, edgeMat, faceMat, faceMat];
    const matsTornTop = [edgeMat, edgeMat, tornMat, edgeMat, faceMat, faceMat];
    const matsTornBottom = [edgeMat, edgeMat, edgeMat, tornMat, faceMat, faceMat];

    const L = SCRATCHER_LENGTH;
    const lowLen = L * SNAP_AT;
    const upLen = L - lowLen;
    const bottom = -HANDLE_BELOW;
    this.snapY = bottom + lowLen;
    this.tipY = bottom + L;

    const W = SCRATCHER_WIDTH;
    const T = SCRATCHER_THICK;
    const lowGeo = new THREE.BoxGeometry(W, lowLen, T);
    const lowBrokenGeo = jaggedBox(W, lowLen, T, true, false);
    const upGeo = new THREE.BoxGeometry(W, upLen, T);
    const upBrokenGeo = jaggedBox(W, upLen, T, false, true);
    this.disposables.push(lowGeo, lowBrokenGeo, upGeo, upBrokenGeo);
    // Keep the face texture continuous across the two halves
    remapV(lowGeo, 0, SNAP_AT);
    remapV(lowBrokenGeo, 0, SNAP_AT);
    remapV(upGeo, SNAP_AT, 1);
    remapV(upBrokenGeo, SNAP_AT, 1);

    this.lowerWhole = new THREE.Mesh(lowGeo, mats);
    this.lowerBroken = new THREE.Mesh(lowBrokenGeo, matsTornTop);
    this.upperWhole = new THREE.Mesh(upGeo, mats);
    this.upperBroken = new THREE.Mesh(upBrokenGeo, matsTornBottom);
    for (const m of [this.lowerWhole, this.lowerBroken]) {
      m.position.y = bottom + lowLen / 2;
      this.lower.add(m);
    }
    // Upper half pivots at the snap point so it can tumble away from there
    for (const m of [this.upperWhole, this.upperBroken]) {
      m.position.y = upLen / 2;
      this.upper.add(m);
    }
    this.upper.position.y = this.snapY;
    for (const m of [this.lowerWhole, this.lowerBroken, this.upperWhole, this.upperBroken]) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
    }
    this.group.add(this.lower);
    this.group.add(this.upper);
    this.group.visible = false;
    this.setBroken(false);
  }

  public setBroken(broken: boolean): void {
    this.lowerWhole.visible = !broken;
    this.lowerBroken.visible = broken;
    this.upperWhole.visible = !broken;
    this.upperBroken.visible = broken;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}

/** Squash a box's V coordinates on the ±Z faces into [v0, v1] of the full-length texture. */
function remapV(geo: THREE.BufferGeometry, v0: number, v1: number): void {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    uv.setY(i, v0 + uv.getY(i) * (v1 - v0));
  }
  uv.needsUpdate = true;
}
