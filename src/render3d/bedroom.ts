import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ARENA_LINEAR_SCALE, BEDROOM_WALL_FRACTION, RUNOFF, WALL_THICKNESS } from '../arena';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';

const cream = 0xfff3de;
const plaster = 0xf6e6cf;
const oatmeal = 0xe8d5bc;
const walnut = 0x7d4934;
const oak = 0xc98b55;
const honey = 0xebb273;
const brass = 0xf2b94e;
const blush = 0xe4968c;
const terracotta = 0xc96552;
const rose = 0xd87e75;
const sage = 0x84b59f;
const sageDeep = 0x4b7d6d;
const linen = 0xfdf6e9;
const lavender = 0xb8a4c9;

/** Continuous warm oak floor visible outside the bedroom thresholds. */
function exteriorOakFloor(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 1040;
  canvas.height = 672;
  const g = canvas.getContext('2d')!;
  const random = mulberry32(419);
  const boards = ['#b87e52', '#c2895d', '#b3784c', '#c79063', '#bc8356'];
  g.fillStyle = '#7b4c33';
  g.fillRect(0, 0, 1040, 672);
  for (let y = 0; y < 672; y += 42) {
    for (let x = -260 + Math.round(random() * 240); x < 1040; x += 260) {
      g.fillStyle = boards[Math.floor(random() * boards.length)];
      g.fillRect(x, y, 259, 41);
      for (let i = 0; i < 14; i++) {
        g.fillStyle = i % 2 ? '#ffe2a820' : '#6c381f16';
        g.fillRect(x + random() * 70, y + random() * 40, 50 + random() * 130, 1);
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set((w + 3400) / 1040, (h * 2) / 672);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w + 3400, h * 2),
    new THREE.MeshStandardMaterial({ map, roughness: 0.74 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(w / 2, -0.5, h);
  mesh.receiveShadow = true;
  return mesh;
}

/** Warm bedroom hardwood parquet, large woven cozy rug, sunlit glow, baked contact shadows & dashed threshold. */
function bedroomFloorTexture(arena: ArenaMap) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(arena.width * 1.5);
  canvas.height = Math.round(arena.height * 1.5);
  const g = canvas.getContext('2d')!;
  g.scale(canvas.width / arena.width, canvas.height / arena.height);
  const { width: w, height: h } = arena;
  const side = WALL_THICKNESS;
  const openY = h * BEDROOM_WALL_FRACTION;

  const boundary = new Path2D();
  boundary.moveTo(side, openY);
  boundary.lineTo(side, h - side);
  boundary.lineTo(w - side, h - side);
  boundary.lineTo(w - side, openY);

  const floor = new Path2D(boundary);
  floor.lineTo(w - side, 0);
  floor.lineTo(side, 0);
  floor.closePath();

  g.save();
  g.clip(floor);

  // Warm honey-oak floorboards inside the bedroom
  const random = mulberry32(907);
  const planks = ['#d69f6b', '#ce9662', '#dcab78', '#c9905c', '#d29b67'];
  g.fillStyle = '#9b673f';
  g.fillRect(0, 0, w, h);
  const plankH = 34;
  const plankW = 210;
  for (let y = 0; y < h; y += plankH) {
    const offset = Math.round(random() * plankW);
    for (let x = -offset; x < w + plankW; x += plankW) {
      g.fillStyle = planks[Math.floor(random() * planks.length)];
      g.fillRect(x + 0.8, y + 0.8, plankW - 1.6, plankH - 1.6);
      for (let k = 0; k < 8; k++) {
        g.fillStyle = k % 2 ? 'rgba(255,240,205,0.16)' : 'rgba(118,67,35,0.09)';
        g.fillRect(x + random() * 50, y + random() * (plankH - 4), 45 + random() * 110, 1.3);
      }
    }
  }

  // Large woven bedroom area rug beneath the bed, bench, and center fighting zone
  const large = arena.size === 'large';
  const rugW = Math.round((large ? 1040 : 740) * ARENA_LINEAR_SCALE);
  const rugH = Math.round((large ? 790 : 545) * ARENA_LINEAR_SCALE);
  const rugX = w / 2 - rugW / 2;
  const rugY = Math.round((large ? 248 : 175) * ARENA_LINEAR_SCALE);

  // Soft drop edge under the rug
  g.fillStyle = 'rgba(84, 46, 26, 0.22)';
  g.beginPath();
  g.roundRect(rugX - 4, rugY + 4, rugW + 8, rugH + 4, 22);
  g.fill();

  // Cream woven rug base
  g.fillStyle = '#f6ebd7';
  g.beginPath();
  g.roundRect(rugX, rugY, rugW, rugH, 18);
  g.fill();

  // Outer dusty-rose & sage woven borders
  g.strokeStyle = '#d47c71';
  g.lineWidth = 14;
  g.beginPath();
  g.roundRect(rugX + 20, rugY + 20, rugW - 40, rugH - 40, 12);
  g.stroke();

  g.strokeStyle = '#80b19b';
  g.lineWidth = 5;
  g.beginPath();
  g.roundRect(rugX + 36, rugY + 36, rugW - 72, rugH - 72, 8);
  g.stroke();

  // Delicate diamond quilting lines across the rug
  g.save();
  g.beginPath();
  g.roundRect(rugX + 42, rugY + 42, rugW - 84, rugH - 84, 6);
  g.clip();
  g.strokeStyle = 'rgba(205, 165, 134, 0.24)';
  g.lineWidth = 2;
  const step = 56;
  for (let d = -rugH; d < rugW + rugH; d += step) {
    g.beginPath();
    g.moveTo(rugX + d, rugY);
    g.lineTo(rugX + d + rugH, rugY + rugH);
    g.stroke();
    g.beginPath();
    g.moveTo(rugX + d + rugH, rugY);
    g.lineTo(rugX + d, rugY + rugH);
    g.stroke();
  }
  g.restore();

  // Cute woven fringe along the West & East edges of the rug
  g.fillStyle = '#efe0c6';
  for (let fy = rugY + 18; fy < rugY + rugH - 16; fy += 10) {
    g.fillRect(rugX - 9, fy, 9, 4);
    g.fillRect(rugX + rugW, fy, 9, 4);
  }

  // Morning golden sunbeams slanting down from the two north bedroom windows
  for (const fx of [0.24, 0.76]) {
    const sx = w * fx;
    const beam = g.createLinearGradient(sx, 28, sx + 70, h * 0.56);
    beam.addColorStop(0, 'rgba(255, 244, 198, 0.24)');
    beam.addColorStop(0.6, 'rgba(255, 236, 182, 0.08)');
    beam.addColorStop(1, 'rgba(255, 236, 182, 0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(sx - 92, 28);
    g.lineTo(sx + 92, 28);
    g.lineTo(sx + 165, h * 0.54);
    g.lineTo(sx - 25, h * 0.54);
    g.closePath();
    g.fill();
  }

  // Subtle ambient vignette
  const light = g.createRadialGradient(w * 0.5, h * 0.36, h * 0.18, w / 2, h / 2, w * 0.65);
  light.addColorStop(0, 'rgba(255,244,210,0.08)');
  light.addColorStop(0.55, 'rgba(130,86,58,0.04)');
  light.addColorStop(1, 'rgba(66,35,28,0.34)');
  g.fillStyle = light;
  g.fillRect(0, 0, w, h);

  // Baked contact shadows under furniture footprints
  g.shadowColor = 'rgba(68, 35, 22, 0.62)';
  g.shadowBlur = 22;
  g.shadowOffsetY = 8;
  for (const o of arena.obstacles) {
    if (!o.prop) continue;
    g.fillStyle = o.shape === 'ellipse' ? 'rgba(68, 35, 22, 0.22)' : 'rgba(118, 78, 52, 0.65)';
    g.beginPath();
    if (o.shape === 'ellipse') {
      g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w * 0.46, o.h * 0.46, 0, 0, Math.PI * 2);
    } else {
      g.roundRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8, 8);
    }
    g.fill();
  }
  g.restore();

  // Dashed floor boundary line along the open West, South, and East thresholds
  g.strokeStyle = '#6c3f30';
  g.lineWidth = 9;
  g.stroke(boundary);
  g.setLineDash([23, 12]);
  g.lineWidth = 4;
  g.strokeStyle = '#ffe295';
  g.stroke(boundary);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

class BedroomFurniture {
  private readonly batches = new Map<THREE.BufferGeometry, THREE.Object3D[]>();
  private readonly material = new THREE.MeshStandardMaterial({ roughness: 0.72, metalness: 0.05 });
  private readonly geo = {
    box: new THREE.BoxGeometry(1, 1, 1),
    soft: new RoundedBoxGeometry(1, 1, 1, 3, 0.16),
    round: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    ball: new THREE.SphereGeometry(0.5, 18, 12),
    dome: new THREE.SphereGeometry(0.5, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  };

  private part(
    kind: keyof BedroomFurniture['geo'],
    color: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number
  ) {
    const o = new THREE.Object3D();
    o.position.set(x, y, z);
    o.scale.set(sx, sy, sz);
    o.userData.color = color;
    const g = this.geo[kind];
    (this.batches.get(g) ?? this.batches.set(g, []).get(g)!).push(o);
    return o.rotation;
  }

  private box = (c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    this.part('box', c, x, y, z, sx, sy, sz);
  private soft = (c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    this.part('soft', c, x, y, z, sx, sy, sz);
  private round = (c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    this.part('round', c, x, y, z, sx, sy, sz);
  private ball = (c: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) =>
    this.part('ball', c, x, y, z, sx, sy, sz);

  private isolate(root: THREE.Group, buildFn: () => void): THREE.Group {
    const saved = new Map(this.batches);
    this.batches.clear();
    buildFn();
    const group = new THREE.Group();
    for (const [geo, items] of this.batches) {
      const mat = this.material.clone();
      mat.userData.fadeOwned = true;
      const mesh = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((p, i) => {
        p.updateMatrix();
        mesh.setMatrixAt(i, p.matrix);
        mesh.setColorAt(i, new THREE.Color(p.userData.color));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.batches.clear();
    for (const [k, v] of saved) this.batches.set(k, v);
    root.add(group);
    return group;
  }

  build(arena: ArenaMap, root: THREE.Group, fader: OcclusionFader) {
    this.wallsAndWindows(arena.width, arena.height);
    this.adjoiningSpaces(arena.width, arena.height);

    for (const o of arena.obstacles) {
      if (!o.prop) continue;
      const x = o.x + o.w / 2;
      const z = o.y + o.h / 2;
      switch (o.prop) {
        case 'bed-headboard':
          this.headboard(o, x, z);
          break;
        case 'bed-main':
          this.bed(o, x, z);
          break;
        case 'nightstand-left':
          this.nightstand(o, x, z, true);
          break;
        case 'nightstand-right':
          this.nightstand(o, x, z, false);
          break;
        case 'wardrobe':
          this.wardrobe(o, x, z);
          break;
        case 'vanity':
          this.vanity(o, x, z);
          break;
        case 'vanity-stool':
          this.vanityStool(o, x, z);
          break;
        case 'dresser': {
          const g = this.isolate(root, () => this.dresser(o, x, z));
          fader.addBox(g, o, (o.surfaceHeight ?? 54) + 2);
          break;
        }
        case 'bedroom-plant': {
          const g = this.isolate(root, () => this.tallPlantAndLamp(x, z));
          fader.addBox(g, o, 132);
          break;
        }
        case 'privacy-screen': {
          const g = this.isolate(root, () => this.privacyScreen(o, x));
          fader.addBox(g, o, 116);
          break;
        }
        case 'bed-bench':
          this.bedBench(o, x, z);
          break;
        case 'blanket-trunk':
          this.blanketTrunk(o, x, z);
          break;
        case 'cat-lounger':
          this.catLounger(o, x, z);
          break;
        case 'ottoman':
          this.ottoman(o, x, z);
          break;
        case 'window-seat':
          this.windowSeat(o, x, z);
          break;
        case 'pouf-stool':
          this.poufStool(o, x, z);
          break;
        case 'bed-side-bench':
          this.sideBench(o, x, z);
          break;
        case 'bedroom-coffee-table':
          this.coffeeTable(o, x, z);
          break;
        case 'floor-cushion':
          this.floorCushion(o, x, z, x < arena.width / 2);
          break;
        case 'bedroom-cat-tower': {
          const g = this.isolate(root, () => this.catTower(o, x, z));
          fader.addBox(g, o, 142);
          break;
        }
        case 'bedroom-bookcase': {
          const g = this.isolate(root, () => this.lowBookcase(o, x, z));
          fader.addBox(g, o, 108);
          break;
        }
      }
    }

    for (const [geo, items] of this.batches) {
      const mesh = new THREE.InstancedMesh(geo, this.material, items.length);
      items.forEach((p, i) => {
        p.updateMatrix();
        mesh.setMatrixAt(i, p.matrix);
        mesh.setColorAt(i, new THREE.Color(p.userData.color));
      });
      mesh.castShadow = mesh.receiveShadow = true;
      root.add(mesh);
    }
    this.batches.clear();
  }

  private wallsAndWindows(w: number, h: number) {
    // North main wall with warm plaster, oak cap rail, and cream wainscoting
    this.box(plaster, w / 2, 112, 14, w, 224, 28);
    this.box(oak, w / 2, 228, 14, w + 8, 12, 34);
    this.box(cream, w / 2, 36, 29, w, 72, 4);
    this.box(oatmeal, w / 2, 74, 30, w, 6, 6);

    // Side upper walls down to the dashed openings
    const openY = h * BEDROOM_WALL_FRACTION;
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 14 : w - 14;
      this.box(plaster, edge, 102, openY / 2, 28, 204, openY);
      this.box(oak, edge, 207, openY / 2, 32, 10, openY + 4);
      this.box(walnut, edge, 102, openY - 6, 30, 208, 14);
      // Warm brass wall sconce on each upper side wall
      const sx = side < 0 ? 31 : w - 31;
      const sz = openY * 0.42;
      this.round(brass, sx, 132, sz, 10, 10, 10);
      this.ball(0xffe7aa, sx - side * 7, 140, sz, 16, 18, 16);
    }

    // Two tall sunlit bedroom windows flanking the bed headboard
    const winPositions = [w * 0.23, w * 0.77];
    for (const wx of winPositions) {
      this.box(oak, wx, 144, 31, 188, 134, 8);
      this.box(0xb9e7ff, wx, 144, 35, 172, 118, 3);
      // Morning sun & clouds
      this.ball(0xffea94, wx + 48, 174, 38, 32, 32, 4);
      this.ball(0xfffef0, wx - 42, 170, 38, 44, 15, 4);
      this.ball(0xfffef0, wx - 28, 177, 38, 24, 17, 4);
      // Soft garden treetops outside the window
      for (let i = -3; i <= 3; i++) {
        this.ball(i % 2 ? 0x8bc072 : 0xb7dc84, wx + i * 24, 102, 38, 34, 28 + ((i * i) % 3) * 8, 5);
      }
      // Mullions & window sill
      this.box(cream, wx, 144, 40, 6, 118, 6);
      this.box(cream, wx, 148, 40, 172, 6, 6);
      this.soft(oak, wx, 79, 42, 204, 10, 28);
      // Curtain rod + draped terracotta/blush curtains
      this.round(walnut, wx, 214, 44, 6, 224, 6).z = Math.PI / 2;
      for (const side of [-1, 1]) {
        this.soft(blush, wx + side * 88, 144, 44, 30, 136, 12);
        this.soft(terracotta, wx + side * 95, 144, 47, 12, 132, 8);
        this.ball(brass, wx + side * 114, 214, 44, 12, 12, 12);
      }
    }

    // Trio of cozy framed art prints centered above the bed headboard
    const cx = w / 2;
    for (const [dx, bg, dot] of [
      [-86, sage, cream],
      [0, blush, 0xffe49e],
      [86, lavender, cream],
    ] as const) {
      this.box(walnut, cx + dx, 154, 31, 66, 78, 6);
      this.box(cream, cx + dx, 154, 34, 58, 70, 3);
      this.box(bg, cx + dx, 154, 36, 46, 56, 2);
      this.ball(dot, cx + dx, 160, 38, 20, 20, 2);
      this.ball(walnut, cx + dx, 142, 38, 28, 16, 2);
    }
  }

  /** Cozy adjoining hallway to the west and sunlit wooden reading balcony to the east. */
  private adjoiningSpaces(w: number, h: number) {
    const openY = h * BEDROOM_WALL_FRACTION;
    // Continuing exterior North walls beyond both sides of the bedroom
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      this.box(0xe5c39c, edge + side * 860, 112, 14, 1720, 224, 28);
      this.box(oak, edge + side * 860, 228, 14, 1720, 12, 34);
      this.box(cream, edge + side * 860, 16, 31, 1720, 32, 6);
    }

    // West hallway: warm terracotta runner rug & framed gallery art
    const hallX = -126;
    this.soft(0x6e433c, hallX, 0.8, h * 0.62, 156, 2, h * 0.86);
    this.soft(terracotta, hallX, 1.6, h * 0.62, 144, 1.2, h * 0.86 - 14);
    for (let z = openY - 60; z < h * 1.02; z += 92) {
      this.box(honey, hallX, 2.4, z, 46, 0.8, 46).y = Math.PI / 4;
      this.box(cream, hallX, 2.8, z, 28, 0.8, 28).y = Math.PI / 4;
    }
    this.pottedPlant(-110, 0, openY - 120, 1.25);

    // East sunlit reading balcony: wooden deck planks, potted plants & rattan lounge chair
    const balX = w + 148;
    this.soft(0xb57c4b, balX, 1.2, h * 0.64, 236, 3, h * 0.88);
    for (let i = -4; i <= 4; i++) {
      this.box(0x8e5c35, balX + i * 24, 3, h * 0.64, 2.5, 0.8, h * 0.86);
    }
    // Cozy balcony chair & side table outside the east dashed boundary
    const chairX = w + 156;
    const chairZ = openY + 185;
    this.soft(oak, chairX, 24, chairZ, 92, 36, 94);
    this.soft(sage, chairX, 46, chairZ, 84, 16, 84);
    this.soft(sageDeep, chairX + 34, 72, chairZ, 22, 54, 84);
    this.round(walnut, chairX - 18, 24, chairZ + 112, 54, 48, 54);
    this.round(cream, chairX - 18, 50, chairZ + 112, 58, 5, 58);
    this.pottedPlant(w + 152, 0, openY + 42, 1.15);
    this.pottedPlant(w + 178, 0, h - 100, 1.0);

    // Subtle foreground hallway mat south of the open dashed edge
    this.soft(oatmeal, w / 2, 0.8, h + RUNOFF + 44, 340, 2, 118);
    this.soft(sage, w / 2, 1.6, h + RUNOFF + 44, 316, 1.2, 96);
  }

  private headboard(o: RectObstacle, x: number, z: number) {
    // Walnut outer frame & plush tufted cream-blush fabric panel
    this.soft(walnut, x, 54, z, o.w + 8, 108, o.h);
    this.soft(oatmeal, x, 64, z + 6, o.w - 18, 84, o.h - 10);
    // Vertical channel tufting ribs
    const ribs = 6;
    const segW = (o.w - 28) / ribs;
    for (let i = 0; i < ribs; i++) {
      const rx = o.x + 14 + segW * (i + 0.5);
      this.soft(cream, rx, 66, z + 11, segW - 5, 76, 12);
    }
    // Decorative walnut corner finials
    for (const side of [-1, 1]) {
      this.round(walnut, x + side * (o.w / 2 + 2), 114, z, 14, 14, 14);
      this.ball(brass, x + side * (o.w / 2 + 2), 124, z, 12, 12, 12);
    }
  }

  private bed(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    // Solid walnut base & tapered corner feet
    for (const dx of [-1, 1]) {
      for (const dz of [-1, 1]) {
        this.round(walnut, x + dx * (o.w / 2 - 14), 8, z + dz * (o.h / 2 - 14), 14, 16, 14);
      }
    }
    this.soft(walnut, x, 20, z, o.w, 20, o.h);
    // Thick plush quilted cream mattress (flat walkable top at `top`)
    this.soft(linen, x, 35, z, o.w - 8, top - 24, o.h - 8);
    // Folded cozy blush-terracotta duvet covering the lower ~62% of the mattress (flush with top)
    const duvetH = o.h * 0.62;
    const duvetZ = o.y + o.h - duvetH / 2 - 2;
    this.soft(blush, x, top - 6, duvetZ, o.w - 2, 14, duvetH);
    // Folded cream-white sheet cuff at the top edge of the duvet
    this.soft(cream, x, top - 2, duvetZ - duvetH / 2 + 16, o.w - 4, 8, 30);
    // Cozy knitted sage throw runner draped near the foot of the bed
    const throwZ = o.y + o.h - 46;
    this.soft(sage, x, top - 1, throwZ, o.w + 2, 6, 52);
    for (const dz of [-14, 14]) {
      this.box(cream, x, top + 2.2, throwZ + dz, o.w - 6, 0.8, 3);
    }
    // Low walnut footboard rail lip (cosmetic, flush below surface top)
    this.soft(walnut, x, 24, o.y + o.h - 5, o.w + 4, 28, 10);
  }

  private nightstand(o: RectObstacle, x: number, z: number, isLeft: boolean) {
    // Mid-century walnut nightstand with two drawers & tapered legs
    for (const dx of [-1, 1]) {
      for (const dz of [-1, 1]) {
        this.round(walnut, x + dx * (o.w / 2 - 10), 9, z + dz * (o.h / 2 - 10), 8, 18, 8);
      }
    }
    this.soft(walnut, x, 38, z, o.w - 2, 46, o.h - 4);
    this.soft(oak, x, 63, z, o.w + 2, 6, o.h);
    // Drawer fronts + brass knobs
    for (const dy of [28, 48]) {
      this.box(honey, x, dy, o.y + o.h - 1, o.w - 14, 15, 3);
      this.ball(brass, x, dy, o.y + o.h + 2, 6, 6, 6);
    }
    // Warm glowing ceramic table lamp
    const lx = x + (isLeft ? -10 : 10);
    const lz = z - 6;
    this.ball(isLeft ? sage : blush, lx, 78, lz, 24, 24, 24);
    this.round(brass, lx, 92, lz, 5, 14, 5);
    this.round(0xfff1c9, lx, 106, lz, 34, 24, 34);
    // Cozy bedside details: stacked books on left, retro twin-bell alarm clock on right
    if (isLeft) {
      this.soft(terracotta, x + 18, 69, z + 14, 26, 6, 20).y = 0.25;
      this.soft(sageDeep, x + 18, 75, z + 14, 22, 5, 17).y = -0.15;
    } else {
      const cx = x - 18;
      const cz = z + 14;
      this.round(terracotta, cx, 75, cz, 18, 10, 18).x = Math.PI / 2;
      this.round(cream, cx, 75, cz + 4, 14, 3, 14).x = Math.PI / 2;
      this.ball(brass, cx - 7, 85, cz, 8, 6, 8);
      this.ball(brass, cx + 7, 85, cz, 8, 6, 8);
    }
  }

  private wardrobe(o: RectObstacle, x: number, z: number) {
    // Tall bedroom double-door armoire in sage-oatmeal & warm walnut frame
    this.soft(walnut, x, 86, z, o.w, 172, o.h);
    this.soft(oak, x, 174, z, o.w + 8, 8, o.h + 6);
    for (const side of [-1, 1]) {
      const dx = x + side * (o.w * 0.24);
      this.soft(oatmeal, dx, 92, o.y + o.h - 2, o.w * 0.44, 142, 8);
      // Louvered slats detail
      for (let i = 0; i < 6; i++) {
        this.box(cream, dx, 54 + i * 16, o.y + o.h + 2.5, o.w * 0.34, 5, 2);
      }
      this.round(brass, x + side * 8, 92, o.y + o.h + 5, 4, 22, 4);
    }
    // Woven storage basket & folded blanket perched on top of the wardrobe
    this.soft(honey, x - 34, 188, z, 54, 22, 48);
    this.soft(blush, x + 32, 184, z + 4, 48, 12, 42);
    this.soft(cream, x + 32, 194, z + 4, 42, 10, 36);
  }

  private vanity(o: RectObstacle, x: number, z: number) {
    // Elegant dressing table with arched mirror & little pastel bottles
    for (const dx of [-1, 1]) {
      for (const dz of [-1, 1]) {
        this.round(walnut, x + dx * (o.w / 2 - 12), 28, z + dz * (o.h / 2 - 12), 8, 56, 8);
      }
    }
    this.soft(oak, x, 60, z, o.w, 16, o.h);
    this.soft(cream, x, 69, z, o.w + 2, 4, o.h + 2);
    for (const side of [-1, 0, 1]) {
      this.box(honey, x + side * 54, 60, o.y + o.h, 44, 11, 3);
      this.ball(brass, x + side * 54, 60, o.y + o.h + 3, 5, 5, 5);
    }
    // Arched brass vanity mirror resting at the back of the table
    const mz = o.y + 18;
    this.soft(brass, x, 106, mz, 72, 72, 7);
    this.round(brass, x, 142, mz, 72, 7, 72).x = Math.PI / 2;
    this.box(0xd9eff7, x, 106, mz + 4, 62, 62, 2);
    this.round(0xd9eff7, x, 138, mz + 4, 62, 2, 62).x = Math.PI / 2;
    // Tiny perfume bottles & potted mini succulent
    this.round(blush, x - 56, 79, z + 6, 12, 16, 12);
    this.ball(brass, x - 56, 89, z + 6, 7, 7, 7);
    this.round(lavender, x - 38, 77, z + 14, 10, 12, 10);
    this.pottedPlant(x + 58, 70, z + 4, 0.55);
  }

  private vanityStool(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      this.round(oak, x + Math.cos(a) * 20, top * 0.38, z + Math.sin(a) * 20, 7, top * 0.76, 7);
    }
    this.round(blush, x, top - 9, z, o.w - 4, 18, o.h - 4);
    this.round(cream, x, top - 1, z, o.w - 14, 3, o.h - 14);
  }

  private dresser(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    this.soft(walnut, x, top / 2 - 2, z, o.w, top - 4, o.h);
    this.soft(oak, x, top - 2, z, o.w + 4, 6, o.h + 4);
    // East-facing drawers
    const fx = o.x + o.w;
    for (const dz of [-o.h * 0.24, o.h * 0.24]) {
      for (const dy of [15, 34]) {
        this.box(honey, fx + 1, dy, z + dz, 3, 14, o.h * 0.42);
        this.ball(brass, fx + 4, dy, z + dz, 5, 5, 5);
      }
    }
    // Flat decorative woven runner flush on top
    this.soft(cream, x, top + 0.8, z, o.w - 22, 1.5, o.h - 44);
  }

  private tallPlantAndLamp(x: number, z: number) {
    this.pottedPlant(x - 6, 0, z + 6, 1.12);
    // Warm brass bedroom floor reading lamp tucked beside the planter
    const lx = x + 18;
    const lz = z - 16;
    this.round(walnut, lx, 4, lz, 26, 8, 26);
    this.round(brass, lx, 60, lz, 5, 112, 5);
    this.round(0xfff1c9, lx, 118, lz, 38, 26, 38);
  }

  private pottedPlant(x: number, y: number, z: number, s = 1) {
    this.round(cream, x, y + 18 * s, z, 42 * s, 36 * s, 42 * s);
    this.round(terracotta, x, y + 32 * s, z, 46 * s, 7 * s, 46 * s);
    this.round(walnut, x, y + 36 * s, z, 36 * s, 3 * s, 36 * s);
    this.round(walnut, x, y + 54 * s, z, 6 * s, 38 * s, 6 * s);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8;
      this.ball(
        i % 2 ? 0x5c9658 : 0x7cb468,
        x + Math.cos(a) * 16 * s,
        y + (64 + (i % 3) * 12) * s,
        z + Math.sin(a) * 16 * s,
        24 * s,
        14 * s,
        18 * s
      ).set(0.3 * Math.sin(a), a, -0.3 * Math.cos(a));
    }
  }

  private privacyScreen(o: RectObstacle, x: number) {
    // 3-panel wooden & rattan woven folding screen (solid cover, distinct height)
    const panels = 3;
    const panelZ = o.h / panels;
    for (let i = 0; i < panels; i++) {
      const pz = o.y + panelZ * (i + 0.5);
      const zig = (i % 2 ? 1 : -1) * 4;
      this.soft(walnut, x + zig, 58, pz, 12, 116, panelZ - 2);
      this.soft(honey, x + zig, 60, pz, 14, 98, panelZ - 12);
      // Horizontal rattan weave accent bars
      for (const dy of [30, 58, 86]) {
        this.box(walnut, x + zig, dy, pz, 15, 3, panelZ - 8);
      }
    }
  }

  private bedBench(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    for (const dx of [-1, 1]) {
      for (const dz of [-1, 1]) {
        this.round(walnut, x + dx * (o.w / 2 - 14), top * 0.35, z + dz * (o.h / 2 - 10), 8, top * 0.7, 8);
      }
    }
    this.soft(oak, x, top - 12, z, o.w - 4, 8, o.h - 4);
    this.soft(oatmeal, x, top - 5, z, o.w, 11, o.h);
    // Tufted cushion buttons
    for (let i = -2; i <= 2; i++) {
      this.ball(terracotta, x + i * (o.w * 0.17), top + 0.2, z, 7, 3, 7);
    }
  }

  private blanketTrunk(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    this.soft(walnut, x, top / 2 - 2, z, o.w, top - 4, o.h);
    // Horizontal wooden slats on the front face
    for (const dy of [12, 24]) {
      this.box(oak, x, dy, o.y + o.h + 0.5, o.w - 16, 8, 2);
    }
    // Brass latch clasp on front
    this.box(brass, x, top - 12, o.y + o.h + 1.5, 16, 12, 4);
    // Cushioned padded lid on top
    this.soft(sage, x, top - 4, z, o.w + 4, 9, o.h + 4);
    for (const dx of [-o.w * 0.3, o.w * 0.3]) {
      this.box(cream, x + dx, top + 0.5, z, 5, 1.5, o.h);
    }
  }

  private catLounger(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    // Round cozy plush donut cat bed / velvet beanbag
    this.round(sageDeep, x, top * 0.42, z, o.w, top * 0.84, o.h);
    this.round(sage, x, top - 6, z, o.w - 6, 12, o.h - 6);
    this.round(cream, x, top - 1, z, o.w * 0.68, 4, o.h * 0.68);
  }

  private ottoman(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      this.round(walnut, x + Math.cos(a) * (o.w * 0.34), 4, z + Math.sin(a) * (o.h * 0.34), 10, 8, 10);
    }
    this.round(rose, x, top * 0.54, z, o.w, top * 0.78, o.h);
    this.round(blush, x, top - 4, z, o.w - 6, 9, o.h - 6);
    this.ball(cream, x, top + 0.5, z, 12, 4, 12);
  }

  private windowSeat(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    this.soft(cream, x, top * 0.42, z, o.w, top * 0.84, o.h);
    this.soft(oak, x, top - 8, z, o.w + 4, 6, o.h + 4);
    this.soft(blush, x, top - 3, z, o.w - 4, 7, o.h - 4);
    for (const dx of [-o.w * 0.25, o.w * 0.25]) {
      this.box(cream, x + dx, top + 0.8, z, 4, 1.2, o.h - 6);
    }
  }

  private poufStool(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    this.round(lavender, x, top * 0.5 - 0.5, z, o.w, top - 1, o.h);
    this.round(cream, x, top - 1.5, z, o.w - 14, 4, o.h - 14);
  }

  private sideBench(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    for (const dz of [-1, 1]) {
      this.soft(walnut, x, top * 0.4, z + dz * (o.h / 2 - 14), o.w - 14, top * 0.8, 10);
    }
    this.soft(oak, x, top - 9, z, o.w, 6, o.h);
    this.soft(oatmeal, x, top - 3, z, o.w - 4, 7, o.h - 4);
  }

  private coffeeTable(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    // Fluted walnut pedestal legs & lower slatted shelf
    for (const dx of [-o.w * 0.28, o.w * 0.28]) {
      this.round(walnut, x + dx, top * 0.44, z, 28, top * 0.88, 28);
      this.round(brass, x + dx, 4, z, 32, 6, 32);
    }
    this.round(honey, x, 13, z, o.w * 0.72, 4, o.h * 0.66);
    // Warm oak oval tabletop with flush cream inlay
    this.round(oak, x, top - 5, z, o.w, 10, o.h);
    this.round(cream, x, top + 0.4, z, o.w - 26, 1.4, o.h - 22);
  }

  private floorCushion(o: RectObstacle, x: number, z: number, isLeft: boolean) {
    const top = o.surfaceHeight!;
    // Oversized quilted square bedroom floor cushion / tufted ottoman
    const main = isLeft ? sage : blush;
    const base = isLeft ? sageDeep : rose;
    this.soft(base, x, top * 0.36, z, o.w, top * 0.72, o.h);
    this.soft(main, x, top - 7, z, o.w - 4, 14, o.h - 4);
    this.soft(cream, x, top - 0.5, z, o.w - 24, 2.5, o.h - 24);
    this.ball(terracotta, x, top + 1, z, 11, 4, 11);
  }

  private catTower(o: RectObstacle, x: number, z: number) {
    // Tall multi-tier bedroom sisal scratching tower & cat condo (solid cover pillar)
    this.soft(walnut, x, 6, z, o.w, 12, o.h);
    this.soft(oatmeal, x, 30, z, o.w - 10, 40, o.h - 10);
    // Cozy dark cubby entrance facing south
    this.round(walnut, x, 28, o.y + o.h - 4, 26, 26, 8).x = Math.PI / 2;
    this.soft(oak, x, 53, z, o.w - 4, 7, o.h - 4);
    // Twin sisal-wrapped scratching posts
    this.round(honey, x - 14, 78, z - 10, 14, 46, 14);
    this.round(honey, x + 16, 92, z + 10, 14, 74, 14);
    // Mid platform & top round plush cat perch with dangling pom-pom
    this.soft(cream, x - 14, 103, z - 10, 44, 8, 44);
    this.round(blush, x + 16, 132, z + 10, 50, 12, 50);
    this.round(cream, x + 16, 138, z + 10, 38, 4, 38);
    this.ball(terracotta, x - 8, 92, z + 14, 10, 10, 10);
  }

  private lowBookcase(o: RectObstacle, x: number, z: number) {
    // Mid-century low walnut & oak bedroom book divider rack (solid cover)
    this.soft(walnut, x, 34, z, o.w, 68, o.h);
    this.soft(oak, x, 70, z, o.w + 4, 6, o.h + 4);
    this.box(oatmeal, x, 36, z, o.w - 12, 52, o.h - 8);
    // Colorful vertical bedtime books along both shelves
    const colors = [terracotta, sage, blush, lavender, honey, sageDeep];
    for (let i = 0; i < 6; i++) {
      const bx = o.x + 18 + i * ((o.w - 36) / 5);
      this.box(colors[i], bx, 51, z + 3, 12, 22, o.h - 10);
      this.box(colors[(i + 2) % colors.length], bx, 23, z + 3, 12, 20, o.h - 10);
    }
    // Cute trailing plant perched on top
    this.pottedPlant(x, 73, z, 0.55);
  }
}

export class BedroomScene3D implements IArenaScene3D {
  readonly root = new THREE.Group();
  readonly backgroundHex = '#e6c29d';
  readonly envIntensity = 0.46;
  readonly ambientKind = 'dust';
  readonly ambientColorHex = '#ffefc8';
  private readonly sun = new THREE.DirectionalLight(0xffe7c2, 1.9);
  private readonly occlusionFader = new OcclusionFader();

  constructor(readonly arena: ArenaMap) {
    const { width, height } = arena;

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshStandardMaterial({
        map: bedroomFloorTexture(arena),
        alphaTest: 0.5,
        roughness: 0.64,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(width / 2, 0, height / 2);
    floor.receiveShadow = true;
    this.root.add(exteriorOakFloor(width, height), floor);

    const sun = this.sun;
    sun.target.position.set(width / 2, 0, height / 2);
    sun.position.copy(sun.target.position).add(new THREE.Vector3(-480, 1140, 440));
    const span = width * 0.66;
    Object.assign(sun.shadow.camera, {
      left: -span,
      right: span,
      top: span,
      bottom: -span,
      near: 20,
      far: 2600,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.65;

    const rim = new THREE.DirectionalLight(0xffe9cf, 0.82);
    rim.position.set(3, 4, -5);
    this.root.add(sun, sun.target, rim, new THREE.HemisphereLight(0xfff1dc, 0xa86b4a, 0.7));

    new BedroomFurniture().build(arena, this.root, this.occlusionFader);
    freezeStaticHierarchy(this.root);
  }

  setShadows(enabled: boolean, mapSize: number) {
    this.sun.castShadow = enabled;
    const shadow = this.sun.shadow;
    if (enabled && shadow.mapSize.x !== mapSize) {
      shadow.mapSize.set(mapSize, mapSize);
      shadow.map?.dispose();
      shadow.map = null;
    }
  }

  update(_time: number, engine?: GameEngine) {
    this.occlusionFader.update(engine);
  }

  dispose() {
    this.occlusionFader.dispose();
    this.sun.shadow.dispose();
    const materials = new Set<THREE.Material>();
    this.root.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node instanceof THREE.InstancedMesh) node.dispose();
      node.geometry.dispose();
      node.material.map?.dispose();
      materials.add(node.material);
    });
    for (const mat of materials) mat.dispose();
  }
}
