import { plateRack, RACK_CAPACITY, RACK_PITCH } from '../kitchenItems';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { KITCHEN_WALL_FRACTION, RUNOFF, WALL_THICKNESS } from '../arena';
import { mulberry32 } from '../render/view';
import type { ArenaMap, RectObstacle } from '../types';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';

const cream = 0xffedc7, sage = 0x79b6a0, teal = 0x306762, mint = 0xb3d8b2;
const oak = 0xd48a48, honey = 0xffbd68, walnut = 0x864532, brass = 0xf3ae45;
const coal = 0x293340, steel = 0xb8ccd2, tomato = 0xe34c33, coral = 0xf57953;

// One repeating texture keeps the adjoining floor continuous right through
// the openings, without drawing hundreds of boards underneath the tiles.
function oakFloor(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = 1040;
  canvas.height = 672;
  const g = canvas.getContext('2d')!;
  const random = mulberry32(617);
  const boards = ['#b37549', '#be8255', '#b87950', '#c3895b', '#b97b4e'];
  g.fillStyle = '#774734';
  g.fillRect(0, 0, 1040, 672);
  for (let y = 0; y < 672; y += 42) {
    for (let x = -260 + Math.round(random() * 240); x < 1040; x += 260) {
      g.fillStyle = boards[Math.floor(random() * boards.length)];
      g.fillRect(x, y, 259, 41);
      for (let i = 0; i < 15; i++) {
        g.fillStyle = i % 2 ? '#ffdb8f22' : '#71352015';
        g.fillRect(x + random() * 70, y + random() * 40, 50 + random() * 130, 1);
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set((w + 3400) / 1040, h * 2 / 672);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w + 3400, h * 2),
    new THREE.MeshStandardMaterial({ map, roughness: 0.72 }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(w / 2, -0.5, h);
  mesh.receiveShadow = true;
  return mesh;
}

// Bake floor detail and contact shading into a single texture, including on low quality.
function tileFloor(arena: ArenaMap, lounge: RectObstacle) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(arena.width * 1.5);
  canvas.height = Math.round(arena.height * 1.5);
  const g = canvas.getContext('2d')!;
  g.scale(canvas.width / arena.width, canvas.height / arena.height);
  const { width: w, height: h } = arena;
  // Clip the tile and its inlay to the actual playable edge, leaving the
  // adjacent rooms visible through the unused part of the floor plane.
  const side = WALL_THICKNESS;
  const boundary = new Path2D();
  boundary.moveTo(side, h * KITCHEN_WALL_FRACTION);
  boundary.lineTo(side, lounge.y);
  boundary.lineTo(lounge.w, lounge.y);
  boundary.lineTo(lounge.w, h - side);
  boundary.lineTo(w - side, h - side);
  boundary.lineTo(w - side, h * KITCHEN_WALL_FRACTION);
  const floor = new Path2D(boundary);
  floor.lineTo(w - side, 0);
  floor.lineTo(side, 0);
  floor.closePath();
  g.save();
  g.clip(floor);
  const size = w / (arena.size === 'small' ? 16 : 24);
  const random = mulberry32(273);
  g.fillStyle = '#baaf94';
  g.fillRect(0, 0, w, h);
  for (let j = 0; j < h / size; j++) {
    for (let i = 0; i < w / size; i++) {
      const x = i * size, y = j * size;
      g.fillStyle = (i + j) % 2 ? '#f1e4c7' : '#abcbba';
      g.beginPath();
      g.roundRect(x + 0.7, y + 0.7, size - 1.4, size - 1.4, 3);
      g.fill();
      g.fillStyle = 'rgba(255,255,240,0.32)';
      g.fillRect(x + 2, y + 1, size - 4, 1.6);
      g.fillStyle = 'rgba(89,62,42,' + random() * 0.065 + ')';
      g.fillRect(x, y, size, size);
    }
  }
  // Woven striped mats in front of the sink and stove.
  for (const o of arena.obstacles) {
    if (o.prop !== 'range' && o.prop !== 'sink') continue;
    const x = o.x + o.w / 2 - 105;
    g.fillStyle = '#b85338';
    g.fillRect(x, 130, 210, 66);
    for (let i = 0; i < 210; i += 5) {
      g.fillStyle = 'rgba(255,230,166,.35)';
      g.fillRect(x + i, 126, 2, 74);
    }
    g.fillStyle = '#ffe29e';
    for (const dx of [7, 14, 194, 201]) g.fillRect(x + dx, 130, 3, 66);
  }
  const light = g.createRadialGradient(w * 0.43, h * 0.36, h * 0.16, w / 2, h / 2, w * 0.63);
  light.addColorStop(0, 'rgba(255,244,187,0.12)');
  light.addColorStop(0.48, 'rgba(147,103,69,0.05)');
  light.addColorStop(1, 'rgba(64,35,30,0.42)');
  g.fillStyle = light;
  g.fillRect(0, 0, w, h);
  g.shadowColor = 'rgba(61,32,19,.75)';
  g.shadowBlur = 24;
  g.shadowOffsetY = 8;
  g.fillStyle = '#987e58';
  for (const o of arena.obstacles) {
    if (!o.prop) continue;
    g.fillStyle = o.shape === 'ellipse' ? 'rgba(66,32,10,0.20)' : '#987e58';
    g.beginPath();
    if (o.shape === 'ellipse') {
      const scale = o.prop === 'dining-table' ? 0.42 : 0.45;
      g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w * scale, o.h * scale, 0, 0, 2 * Math.PI);
    } else g.roundRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8, 7);
    g.fill();
  }
  g.restore();
  g.strokeStyle = '#70432f';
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

// Veins follow a warped stone grain across the whole slab, including the bevel.
function marbleTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 416;
  const g = c.getContext('2d')!;
  const pixels = g.createImageData(c.width, c.height);
  const random = mulberry32(157);
  const field = Float32Array.from({ length: 256 * 256 }, () => random() - 0.5);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const sample = (x: number, y: number) => field[(x & 255) + (y & 255) * 256];
  function noise(x: number, y: number) {
    const i = Math.floor(x), j = Math.floor(y);
    const u = smooth(x - i), v = smooth(y - j);
    const a = sample(i, j) * (1 - u) + sample(i + 1, j) * u;
    const b = sample(i, j + 1) * (1 - u) + sample(i + 1, j + 1) * u;
    return a * (1 - v) + b * v;
  }
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      let warp = 0;
      for (let scale = 128; scale >= 2; scale /= 2) {
        warp += noise(x / scale, y / scale) * scale;
      }
      const grain = x * 0.64 + y + warp * 1.3;
      const vein = Math.abs(Math.sin(grain * 0.014));
      const fleck = Math.abs(Math.sin(grain * 0.014 + noise(x / 86, y / 86) * 0.8));
      const grey = 32 * Math.exp(-vein * 5) + 78 * Math.exp(-vein * 42);
      const gold = 85 * Math.exp(-fleck * 56);
      const base = 240 + random() * 6 + warp * 0.13;
      const i = (y * c.width + x) * 4;
      pixels.data[i] = base - grey - gold * 0.4;
      pixels.data[i + 1] = base - 3 - grey * 0.89 - gold * 0.78;
      pixels.data[i + 2] = base - 8 - grey * 0.77 - gold;
      pixels.data[i + 3] = 255;
    }
  }
  g.putImageData(pixels, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

function diningTable(o: RectObstacle, root: THREE.Group) {
  const x = o.x + o.w / 2, z = o.y + o.h / 2;
  const top = o.surfaceHeight!;
  // A single continuous rounded edge, with planar UVs so the grain never pinches.
  const profile = [[0, -11], [0.97, -11], [0.995, -9], [1, -6], [1, -3],
    [0.996, -1.2], [0.985, 0], [0, 0]].map(([r, y]) => new THREE.Vector2(r * o.h / 2, y));
  const geo = new THREE.LatheGeometry(profile, 96);
  geo.scale(o.w / o.h, 1, 1);
  const { position, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / o.w + 0.5, position.getZ(i) / o.h + 0.5);
  }
  const slab = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({
    map: marbleTexture(), roughness: 0.34, clearcoat: 0.38, clearcoatRoughness: 0.25,
  }));
  slab.position.set(x, top, z);
  slab.castShadow = slab.receiveShadow = true;
  root.add(slab);
}

// Collect repeated shapes by geometry, tinting individual instances. All coordinates
// below are world units, with y up and z increasing towards the camera.
class KitchenFurniture {
  private readonly shapes = {
    box: new THREE.BoxGeometry(),
    soft: new RoundedBoxGeometry(1, 1, 1, 2, 0.07),
    round: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    bowl: new THREE.CylinderGeometry(0.5, 0.32, 1, 24),
    ball: new THREE.SphereGeometry(0.5, 16, 10),
    arch: new THREE.TorusGeometry(0.5, 0.07, 8, 24, Math.PI),
  };
  private readonly batches = new Map<THREE.BufferGeometry, THREE.Mesh[]>();

  private part(shape: keyof typeof this.shapes, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number) {
    const geometry = this.shapes[shape];
    const piece = new THREE.Mesh(geometry, this.material);
    piece.position.set(x, y, z);
    piece.scale.set(w, h, d);
    piece.userData.color = color;
    if (!this.batches.has(geometry)) this.batches.set(geometry, []);
    this.batches.get(geometry)!.push(piece);
    return piece.rotation;
  }

  private readonly material = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  private box = this.part.bind(this, 'box');
  private soft = this.part.bind(this, 'soft');
  private ball = this.part.bind(this, 'ball');
  private round = this.part.bind(this, 'round');

  build(arena: ArenaMap, root: THREE.Group, lounge: RectObstacle) {
    this.adjoiningRooms(arena.width, arena.height, lounge);
    this.room(arena.width);
    for (const o of arena.obstacles) {
      if (!o.prop) continue;
      const x = o.x + o.w / 2, z = o.y + o.h / 2;
      switch (o.prop) {
        case 'pantry':
        case 'fridge': this.tallCabinet(x, z, o.prop === 'fridge'); break;
        case 'sink':
        case 'range': this.worktop(o, x, z); break;
        case 'dining-table':
          diningTable(o, root);
          this.pedestals(o, x, z);
          break;
        case 'island':
          this.cabinet(o, x, z, o.surfaceHeight!, cream);
          // An inset chopping board and a folded striped tea towel sit flush
          // with the butcher block, leaving the full landing surface clear.
          this.soft(walnut, o.x + 72, o.surfaceHeight!, z - 10, 106, 2, 76);
          this.soft(0xc68144, o.x + 72, o.surfaceHeight! + 1, z - 10, 98, 1, 68);
          this.soft(teal, o.x + o.w - 50, o.surfaceHeight!, z + 30, 57, 2, o.h - 60);
          for (const dx of [32, 39, 61, 68]) {
            this.box(cream, o.x + o.w - dx, o.surfaceHeight! + 1, z + 30, 3, 1, o.h - 60);
          }
          break;
        case 'bench':
        case 'stool': this.seat(o, x, z); break;
        case 'crate': this.crate(o, x, z); break;
        case 'produce':
        case 'baking': this.cart(o, x, z); break;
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

  // The kitchen is a tiled inset in a larger continuous oak floor. Furniture
  // beyond the inlay is scenery only, so the open thresholds stay unobstructed.
  private adjoiningRooms(w: number, h: number, lounge: RectObstacle) {
    // Hallway and gallery continue on both sides of the kitchen window.
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      this.box(0xe1b98f, edge + side * 870, 110, 14, 1740, 222, 28);
      this.box(oak, edge + side * 870, 226, 14, 1740, 12, 34);
      this.box(cream, edge + side * 870, 12, 31, 1740, 24, 8);
      for (let j = 0; j < 3; j++) {
        const x = edge + side * (81 + 106 * j);
        this.box(walnut, x, 136, 32, 84, 108, 7);
        this.box(cream, x, 136, 36, 76, 100, 3);
        this.box(j % 2 ? sage : 0xf8cf90, x, 136, 38, 62, 84, 2);
        this.ball(j % 2 ? cream : tomato, x + 9, 152, 40, 26, 26, 2);
        this.ball(teal, x - 5, 115, 41, 50, 38, 2);
      }
      // Short wall returns frame the cabinet ends, then open to the hall.
      const end = h * KITCHEN_WALL_FRACTION;
      this.box(cream, edge - side * 14, 46, end / 2, 28, 92, end);
      this.box(oak, edge - side * 14, 94, end / 2, 30, 6, end);
      this.box(walnut, edge - side * 14, 110, 20, 28, 222, 38);
    }
    const hallX = w + 108;
    this.soft(0x6b4442, hallX, 0.6, h * 0.65, 152, 2, h * 0.94);
    this.soft(0xb3573b, hallX, 1.4, h * 0.65, 140, 1, h * 0.94 - 12);
    for (const dx of [-62, -55, 55, 62]) this.box(0xe8ae72, hallX + dx, 2, h * 0.65, 2, 1, h * 0.9);
    for (let z = h * KITCHEN_WALL_FRACTION; z < h * 1.1; z += 86) {
      this.box(0xe6ae70, hallX, 2, z, 48, 0.7, 48).y = Math.PI / 4;
      this.box(0x963f35, hallX, 2.5, z, 33, 0.7, 33).y = Math.PI / 4;
    }
    // A tall leafy pot by the lounge entrance and a console in the hall.
    this.part('bowl', cream, -79, 35, 124, 80, 70, 80);
    this.round(walnut, -79, 70, 124, 74, 3, 74);
    for (let j = 0; j < 9; j++) {
      const a = j * Math.PI * 2 / 9;
      this.ball(j % 2 ? 0x609756 : 0x39754a, -79 + 29 * Math.sin(a), 99 + j * 4,
        124 + 29 * Math.cos(a), 38, 105, 24).set(0.65 * Math.cos(a), 0, -0.65 * Math.sin(a));
    }
    this.console(hallX);
    this.livingArea(lounge);
  }

  private console(x: number) {
    this.soft(walnut, x, 36, 76, 164, 74, 69);
    this.soft(oak, x, 75, 76, 172, 8, 75);
    this.plant(x, 79, 72);
    for (const dx of [-38, 38]) {
      this.box(0xa86338, x + dx, 42, 111, 72, 48, 4);
      this.ball(brass, x + dx, 43, 115, 7, 7, 7);
    }
  }

  private livingArea(lounge: RectObstacle) {
    // Sitting area with a sofa, cushions, a reading lamp and a low coffee table.
    const x = lounge.w - RUNOFF - 208, z = lounge.y + RUNOFF + 74;
    const depth = lounge.h - 42;
    const rugZ = lounge.y + lounge.h / 2 + 32;
    this.soft(0x77402f, x, 1, rugZ, 406, 3, depth);
    this.soft(0xe0a264, x, 2.4, rugZ, 392, 2, depth - 14);
    this.soft(0xffd69a, x, 3.4, rugZ, 374, 1, depth - 32);
    this.soft(0xc56849, x, 4.2, rugZ, 362, 1, depth - 44);
    for (const dx of [-151, 151]) {
      for (let dz = -depth / 2 + 52; dz < depth / 2 - 34; dz += 44) {
        this.box(0xffc784, x + dx, 5, rugZ + dz, 23, 1, 23).y = Math.PI / 4;
        this.box(0xa94d39, x + dx, 5.6, rugZ + dz, 12, 1, 12).y = Math.PI / 4;
      }
    }
    this.soft(teal, x, 24, z, 314, 41, 117);
    this.soft(0x28746e, x, 61, z - 49, 314, 99, 36);
    for (const side of [-1, 1]) {
      this.soft(0x38968b, x + side * 144, 48, z + 7, 31, 64, 110);
      this.soft(0x55b6a2, x + side * 64, 53, z + 15, 126, 25, 86);
      this.soft(0x419f98, x + side * 64, 84, z - 24, 126, 62, 35).x = -0.18;
      this.soft(side < 0 ? 0xf2ae3c : cream, x + side * 99, 90, z + 3, 54, 55, 24)
        .set(-0.36, side * -0.38, side * 0.24);
    }
    this.round(walnut, x + 190, 5, z - 22, 42, 10, 42);
    this.round(brass, x + 190, 66, z - 22, 5, 128, 5);
    this.part('bowl', 0xffdb92, x + 190, 132, z - 22, 62, 43, 62).x = Math.PI;
    this.round(cream, x + 190, 154, z - 22, 40, 2, 40);
    if (depth > 450) {
      this.round(0xd28e45, x + 76, 30, z + 323, 106, 50, 106);
      this.round(cream, x + 76, 51, z + 323, 108, 5, 108);
      this.round(0xe6aa53, x + 76, 58, z + 323, 105, 10, 105);
    }
    const coffeeZ = z + (depth > 450 ? 166 : 132);
    for (const dx of [-73, 73]) this.soft(walnut, x + dx, 25, coffeeZ, 14, 44, 68);
    this.soft(oak, x, 48, coffeeZ, 208, 12, 99);
    this.soft(cream, x - 35, 57, coffeeZ, 53, 6, 66).y = -0.2;
    this.soft(0x476287, x - 35, 61, coffeeZ, 53, 3, 66).y = -0.2;
    this.round(cream, x + 40, 57, coffeeZ, 36, 5, 36);
    this.round(cream, x + 40, 67, coffeeZ, 23, 18, 23);
    this.round(walnut, x + 40, 76, coffeeZ, 18, 1, 18);
    this.plant(x + 77, 54, coffeeZ - 20);
  }

  private room(w: number) {
    this.box(cream, w / 2, 111, 14, w, 222, 28);
    this.box(oak, w / 2, 226, 14, w + 6, 12, 34);
    // Glazed subway-tile backsplash and a bright central garden window.
    for (let j = 0; j < 5; j++) {
      for (let i = 30 + (j % 2) * 18; i < w - 44; i += 36) {
        this.box(j % 2 ? mint : 0xc0dbc8, i, 68 + j * 18, 29, 35, 17, 2);
      }
    }
    const cx = w / 2;
    this.box(oak, cx, 140, 32, 236, 150, 8);
    this.box(0xace6ff, cx, 140, 37, 220, 135, 3);
    this.ball(0xffe891, cx + 72, 176, 40, 38, 38, 4);
    for (const dx of [-77, 7]) {
      this.ball(0xfffee3, cx + dx, 173, 40, 51, 14, 5);
      this.ball(0xfffee3, cx + dx - 5, 179, 40, 25, 19, 5);
    }
    for (let i = -4; i <= 4; i++) {
      this.ball(i % 2 ? 0x99c766 : 0xcce887, cx + i * 23, 96, 40, 36, 32 + (i * i % 5) * 10, 6);
    }
    for (const dx of [-108, -36, 36, 108]) this.box(cream, cx + dx, 140, 43, 7, 136, 7);
    this.box(cream, cx, 150, 43, 220, 6, 7);
    this.soft(oak, cx, 82, 44, 252, 10, 36);
    this.plant(cx - 84, 87, 48);
    this.plant(cx + 84, 87, 48);
  }

  private plant(x: number, y: number, z: number) {
    this.part('bowl', coral, x, y + 10, z, 30, 20, 30);
    this.round(walnut, x, y + 20, z, 26, 2, 26);
    for (let i = -2; i <= 2; i++) {
      this.ball(i % 2 ? 0x55974a : 0x8bbb42, x + i * 7, y + 34 - i * i * 2, z + i % 2 * 6, 13, 35, 11).z = -i * 0.54;
    }
  }

  private tallCabinet(x: number, z: number, fridge: boolean) {
    this.soft(fridge ? teal : walnut, x, 91, z - 5, 115, 182, 98);
    if (fridge) {
      for (const [y, h] of [[58, 108], [149, 68]]) {
        this.soft(sage, x, y, z + 45, 115, h, 20);
        this.soft(steel, x - 39, y, z + 57, 7, 38, 7);
      }
      this.box(cream, x + 12, 143, z + 56, 31, 34, 2).z = -0.18;
      for (const [i, c] of [tomato, brass, teal].entries()) {
        this.ball(c, x + 10 + i * 12, 157 - i * 29, z + 58, 11, 11, 6);
      }
    } else {
      for (const dx of [-28, 28]) {
        this.soft(sage, x + dx, 93, z + 46, 54, 176, 16);
        this.box(teal, x + dx, 120, z + 54, 41, 96, 2);
        for (const y of [96, 130]) this.box(mint, x + dx, y, z + 56, 41, 4, 3);
        this.ball(brass, x + dx * 0.4, 60, z + 56, 8, 8, 6);
      }
      this.box(oak, x, 183, z, 118, 8, 110);
    }
  }

  private cabinet(o: RectObstacle, x: number, z: number, top: number, color: number) {
    const { w, h } = o;
    this.box(teal, x, (top - 6) / 2, z, w - 8, top - 6, h - 10);
    const n = Math.round(w / 64);
    const unit = (w - 8) / n;
    for (let i = 0; i < n; i++) {
      const px = o.x + 4 + (i + 0.5) * unit;
      this.soft(color, px, top / 2 - 1, z + h / 2 - 4, unit - 2, top - 14, 7);
      this.box(brass, px, top - 18, z + h / 2 + 1, 18, 3, 4);
    }
    this.soft(oak, x, top - 5, z, w, 9, h);
    // Butcher block with staggered wood strips, all flush with the landing plane.
    const rows = Math.round(h / 15);
    for (let j = 0; j < rows; j++) {
      const split = w * (0.24 + (j * 7 % 10) * 0.052);
      const pz = o.y + (j + 0.5) * h / rows;
      this.box(j % 3 ? 0xe9a45b : honey, o.x + split / 2, top - 1, pz, split, 2, h / rows);
      this.box(j % 2 ? 0xf5b76d : 0xe69e53, o.x + (w + split) / 2, top - 1, pz, w - split, 2, h / rows);
    }
  }

  private dryingRack(o: RectObstacle) {
    const { x, y, width } = plateRack(o);
    const top = o.surfaceHeight!;
    // Recessed drip tray, two slatted oak rails and brass end hoops.
    this.soft(teal, x, top + 2, y, width, 4, 46);
    this.soft(mint, x, top + 4, y, width - 5, 2, 41);
    for (const side of [-1, 1]) {
      const end = x + side * (width / 2 - 4);
      this.soft(walnut, end, top + 7, y, 7, 7, 44);
      this.round(brass, end, top + 24, y, 3, 38, 3).x = Math.PI / 2;
      for (const dz of [-18, 18]) this.round(brass, end, top + 16, y + dz, 3, 17, 3);
      this.soft(oak, x, top + 8, y + side * 14, width - 6, 6, 6);
      for (let i = 0; i <= RACK_CAPACITY; i++) {
        const px = x + (i - RACK_CAPACITY / 2) * RACK_PITCH - side * 4;
        this.round(honey, px, top + 16, y + side * 14, 3, 18, 3);
        this.ball(walnut, px, top + 25, y + side * 14, 3.2, 3.2, 3.2);
      }
    }
    this.box(brass, x, top + 7, y + 18, width - 10, 2, 2);
  }

  private worktop(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    this.cabinet(o, x, z, top, sage);
    const rear = o.y + 28;
    const front = o.y + o.h;
    if (o.prop === 'sink') {
      const basin = x - 48;
      // A flush sink with the tap against the backsplash frees the front edge.
      this.soft(cream, basin, top, rear + 7, 122, 4, 58);
      this.soft(steel, basin, top + 2, rear + 7, 109, 2, 50);
      this.soft(teal, basin, top + 3, rear + 7, 96, 2, 41);
      this.round(steel, basin, top + 17, rear - 22, 7, 34, 7);
      this.part('arch', steel, basin, top + 34, rear - 6, 32, 36, 40).y = Math.PI / 2;
      this.box(oak, basin, 165, 46, 146, 7, 32);
      for (const dx of [-46, 0, 46]) {
        this.part('bowl', 0xb75c34, basin + dx, 124, 44, 37, 12, 37).x = Math.PI / 2;
        this.box(coal, basin + dx, 150, 44, 5, 27, 6);
      }
      this.dryingRack(o);
    } else {
      this.soft(coal, x, top, rear + 11, 138, 4, 75);
      this.soft(cream, x, 33, front, 140, 65, 9);
      this.soft(coal, x, 29, front + 6, 114, 38, 3);
      this.box(steel, x, 44, front + 9, 99, 5, 5);
      for (const dx of [-48, -16, 16, 48]) this.ball(coal, x + dx, 57, front + 6, 9, 9, 8);
      for (const dx of [-35, 35]) for (const dz of [-17, 17]) {
        this.round(steel, x + dx, top + 2, rear + 11 + dz, 32, 2, 32);
        this.round(coal, x + dx, top + 3, rear + 11 + dz, 25, 2, 25);
      }
      this.round(tomato, x - 35, 85, rear - 3, 44, 27, 44);
      this.box(coal, x - 35, 93, rear - 3, 64, 6, 8);
      this.ball(coral, x - 35, 99, rear - 3, 48, 10, 48);
      this.round(coal, x - 35, 107, rear - 3, 12, 7, 12);
      this.box(cream, x, 191, 48, 78, 66, 40);
      this.soft(cream, x, 164, 51, 165, 18, 46);
      this.box(brass, x, 155, 51, 166, 4, 48);
    }
    for (const s of [-1, 1]) {
      const offset = o.prop === 'sink' ? -48 : 0;
      const width = o.w / 2 - 85 - s * offset;
      const px = x + s * (o.w / 4 + 38) + offset / 2;
      this.box(teal, px, 175, 43, width, 80, 32);
      for (const dx of [-1, 1]) {
        this.soft(sage, px + dx * width / 4, 175, 60, width / 2 - 2, 78, 8);
        this.ball(brass, px + dx * 9, 153, 65, 7, 7, 6);
      }
      if (s < 0) this.plant(px, top, rear);
      else if (o.prop === 'range') for (let i = -1; i <= 1; i++) {
        const height = 28 - i * 6;
        this.round(cream, px + i * 29, top + height / 2, rear, 25, height, 25);
        this.round(walnut, px + i * 29, top + height, rear, 27, 5, 27);
      }
    }
  }

  private pedestals(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    this.round(brass, x, top - 12, z, o.w - 12, 3, o.h - 6);
    this.round(0x5a3026, x, top - 16, z, o.w - 23, 6, o.h - 14);
    for (const side of [-1, 1]) {
      const cx = x + side * o.w * 0.235;
      this.round(0x54291f, cx, 21, z, 86, 40, 86);
      for (let i = 0; i < 32; i++) {
        const angle = Math.PI * i / 16;
        this.round(walnut, cx + 43 * Math.cos(angle), 22, z + 43 * Math.sin(angle), 7, 36, 7);
      }
      this.round(brass, cx, 3, z, 94, 6, 94);
    }
  }

  private seat(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      this.round(walnut, x + dx * (o.w / 2 - 17), (top - 8) / 2,
        z + dz * 19, 9, top - 8, 9);
    }
    if (o.prop === 'stool') {
      this.round(oak, x, top - 10, z, o.w, 6, o.h);
      this.round(coral, x, top - 4.5, z, o.w - 2, 7, o.h - 2);
      this.round(cream, x, top - 1, z, 58, 1, 58);
      this.round(tomato, x, top - 0.25, z, 54, 0.5, 54);
      for (let i = 0; i < 4; i++) this.box(cream, x, top + 0.12, z, 54, 0.22, 1.5).y = i * Math.PI / 4;
    } else {
      this.soft(oak, x, top - 10, z, o.w, 6, o.h);
      this.soft(teal, x, top - 4, z, o.w, 8, o.h);
      for (const dx of [-96, -90, 90, 96]) this.box(cream, x + dx, top - 0.75, z, 3, 2, o.h - 4);
    }
  }

  private crate(o: RectObstacle, x: number, z: number) {
    const top = o.surfaceHeight!;
    this.soft(oak, x, top / 2, z, o.w, top, o.h);
    this.box(honey, x, top / 2, z, 18, top + 0.2, o.h + 0.2);
    this.box(cream, x + 25, top, z + 15, 25, 0.4, 18).y = 0.18;
    this.box(walnut, x + 25, top + 0.3, z + 15, 17, 0.4, 7).y = 0.18;
  }

  private cart(o: RectObstacle, x: number, z: number) {
    const { w, h } = o;
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) {
      const px = x + dx * (w / 2 - 9), pz = z + dz * (h / 2 - 9);
      this.round(coal, px, 8, pz, 16, 8, 16).x = Math.PI / 2;
      this.round(brass, px, 35, pz, 6, 50, 6);
    }
    this.soft(teal, x, 17, z, w, 10, h);
    this.soft(sage, x, 52, z, w, 17, h);
    this.soft(oak, x, 61, z, w, 6, h);
    if (o.prop === 'produce') {
      for (let i = -1; i <= 1; i++) {
        const px = x + i * 46;
        this.soft(walnut, px, 68, z, 44, 10, 56);
        for (const dx of [-10, 10]) for (const dz of [-12, 12]) {
          this.ball([tomato, 0xffbf19, 0x85ba43][i + 1], px + dx, 78, z + dz, 21, 22, 23);
          this.ball(teal, px + dx + 3, 89, z + dz, 11, 4, 6).z = 0.4;
        }
      }
    } else {
      this.part('bowl', coral, x, 77, z - 30, 59, 26, 59);
      this.round(cream, x, 90, z - 30, 51, 2, 51);
      this.round(oak, x + 9, 103, z - 30, 6, 49, 6).z = -0.45;
      this.ball(cream, x, 67, z + 27, 68, 9, 52);
      this.round(walnut, x, 78, z + 26, 7, 84, 7).z = Math.PI / 2;
      this.round(honey, x, 78, z + 26, 18, 56, 18).z = Math.PI / 2;
    }
  }
}

export class KitchenScene3D implements IArenaScene3D {
  readonly root = new THREE.Group();
  readonly backgroundHex = '#503737';
  readonly envIntensity = 0.43;
  readonly ambientKind = 'dust';
  readonly ambientColorHex = '#fff2ce';
  private readonly sun = new THREE.DirectionalLight(0xffeccf, 1.95);

  constructor(readonly arena: ArenaMap) {
    const { width, height } = arena;

    const lounge = arena.lounge!;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, height),
      new THREE.MeshStandardMaterial({ map: tileFloor(arena, lounge), alphaTest: 0.5, roughness: 0.58 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(width / 2, 0, height / 2);
    floor.receiveShadow = true;
    this.root.add(oakFloor(width, height), floor);

    const sun = this.sun;
    sun.target.position.set(width / 2, 0, height / 2);
    sun.position.copy(sun.target.position).add(new THREE.Vector3(-540, 1120, 410));
    const span = width * 0.66;
    Object.assign(sun.shadow.camera, {
      left: -span, right: span, top: span, bottom: -span, near: 20, far: 2600,
    });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.65;
    const rim = new THREE.DirectionalLight(0xfff4da, 0.85);
    rim.position.set(3, 4, -5);
    this.root.add(sun, sun.target, rim, new THREE.HemisphereLight(0xe9f8ff, 0xb7784b, 0.67));
    new KitchenFurniture().build(arena, this.root, lounge);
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

  update() { /* Static furniture. Sunlit dust is animated by the shared renderer. */ }

  dispose() {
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
