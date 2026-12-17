import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { oakFloor } from './kitchen';
import { Furniture } from './furniture';
import { freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';
import { OcclusionFader } from './occlusionFade';
import type { GameEngine } from '../engine';
import { mulberry32 } from '../render/view';
import type { ArenaMap } from '../types';
import { ARENA_LINEAR_SCALE, LIVING_OPENING, WALL_THICKNESS } from '../arena';
import { BATH } from '../bathroom';

const cream = 0xfff6dc,
  porcelain = 0xfffdfa,
  mint = 0x75ceb6,
  teal = 0x246875,
  ink = 0x184159;
const honey = 0xdc9457,
  coral = 0xff8474,
  lemon = 0xffc33d,
  sky = 0x66bfee;

function tiles(arena: ArenaMap) {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 1536;
  const g = c.getContext('2d')!;
  g.scale(c.width / arena.width, c.height / arena.height);
  const rand = mulberry32(986);
  const w = arena.width,
    h = arena.height;
  const rect = (color: string, x: number, y: number, width: number, height: number, r = 0) => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, width, height, r);
    g.fill();
  };
  rect('#78a7ad', 0, 0, w, h);
  for (let y = 0; y < h; y += 75)
    for (let x = 0; x < w; x += 75) {
      rect('#f4ffff', x + 1, y + 1, 73, 73, 4);
      rect(['#a2dedd', '#b0e7df', '#b8e5ea', '#b4e4df'][Math.floor(rand() * 4)], x + 2, y + 3, 72, 71, 4);
      rect('#689aac33', x + 5, y + 71, 65, 2);
    }
  // Broken glints and shallow pools, underneath the woven mats.
  for (let i = 0; i < 95; i++) {
    const x = rand() * w,
      y = rand() * h,
      r = rand() ** 3 * 38 + 3;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.65, -0.38, 0, Math.PI * 2);
    g.fillStyle = '#45a9cd35';
    g.fill();
    g.strokeStyle = '#efffffce';
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.65, -0.38, 0.5, 2.5);
    g.stroke();
    rect('#ffffffad', x - r * 0.64, y - r * 0.3, r * 0.4, 2, 1);
  }
  for (const [i, m] of arena.bath!.mats.entries()) {
    const { w, h } = m,
      x = m.x - w / 2,
      y = m.y - h / 2;
    const accent = ['#e28b69', '#378991', '#e9a05e', '#429b9f', '#438aa0'][i];
    rect('#33525b66', x + 3, y + 5, w, h, 25);
    rect(accent, x, y, w, h, 25);
    rect('#ffe9bd', x + 6, y + 6, w - 12, h - 12, 21);
    rect(accent, x + 10, y + 10, w - 20, h - 20, 18);
    for (let k = 15; k < h - 15; k += 4) rect('#fffada34', x + 14, y + k, w - 28, 1.6);
    for (const side of [x + 27, x + w - 39]) {
      rect('#fff3d0', side, y + 12, 7, h - 24);
      rect('#fff3d0', side + 10, y + 12, 2, h - 24);
    }
    for (const dx of [-60, 0, 60]) {
      const px = m.x + dx;
      rect('#ffefc9', px - 13, m.y - 1, 26, 18, 9);
      for (const j of [-1, 0, 1]) rect('#ffefc9', px + j * 11 - 4, m.y - 17 + Math.abs(j) * 4, 8, 11, 4);
    }
  }
  // Bake the exact refill boundary into both tile and rug, beneath paws and props.
  for (const { x, y } of arena.bath!.sources) {
    const r = BATH.refillRadius;
    const wash = g.createRadialGradient(x, y, 0, x, y, r);
    wash.addColorStop(0, '#0088da80');
    wash.addColorStop(0.58, '#14bfff44');
    wash.addColorStop(0.9, '#32dfff99');
    wash.addColorStop(1, '#00a7efa6');
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = wash;
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#047fbe';
    g.stroke();
    g.lineWidth = 2.5;
    g.strokeStyle = '#efffff';
    g.stroke();
  }
  // Warm-air circle under each fixed dryer stand: dashed amber rim so it reads apart from the blue refill rings.
  for (const { x, y } of arena.bath!.dryers) {
    const r = BATH.dryerRadius;
    const warm = g.createRadialGradient(x, y, 0, x, y, r);
    warm.addColorStop(0, '#ffb45a99');
    warm.addColorStop(0.6, '#ffc98055');
    warm.addColorStop(1, '#ff9a3d88');
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = warm;
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = '#d9652a';
    g.setLineDash([18, 10]);
    g.stroke();
    g.lineWidth = 2.5;
    g.strokeStyle = '#fff3dc';
    g.stroke();
    g.setLineDash([]);
  }
  const edge = WALL_THICKNESS;
  for (const x of [edge, w - edge]) {
    rect('#25616a', x - 5, LIVING_OPENING, 10, h - LIVING_OPENING - edge);
    for (let y = LIVING_OPENING; y < h - edge; y += 36) rect('#ffcc67', x - 3, y, 6, 21, 3);
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

class BathFurniture extends Furniture {
  build(arena: ArenaMap, root: THREE.Group, fader: OcclusionFader) {
    const { width: w, height: h } = arena;
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshStandardMaterial({ map: tiles(arena), roughness: 0.32 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(w / 2, 0, h / 2);
    floor.receiveShadow = true;
    root.add(oakFloor(w, h), floor);
    for (const side of [-1, 1]) {
      const x = side === -1 ? -140 : w + 140;
      this.soft(teal, x, 88, 11, 285, 176, 28);
      this.soft(cream, x, 176, 11, 285, 12, 34);
      this.soft(honey, x, 38, 228, 150, 76, 273);
      this.soft(cream, x, 78, 228, 162, 10, 282);
      for (let i = 0; i < 5; i++) this.soft(i % 2 ? mint : cream, x, 90 + 14 * i, 196, 100, 15, 112);
      for (const dz of [119, 330]) {
        this.plant(x, 83, dz);
        this.plant(x + 25, 83, dz + 14);
      }
    }
    const chrome = new THREE.MeshStandardMaterial({ color: 0xdaf7ff, metalness: 0.87, roughness: 0.21 });
    const glass = new THREE.MeshStandardMaterial({
      color: 0x6fcbe6,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
      roughness: 0.08,
    });
    const mirror = new THREE.MeshStandardMaterial({ color: 0xafdfee, metalness: 0.2, roughness: 0.12 });
    function finish(
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      r = 2
    ) {
      const o = new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 3, r), mat);
      o.position.set(x, y, z);
      root.add(o);
      return o;
    }
    const tap = (x: number, y: number, z: number) => {
      const m1 = finish(chrome, x, y + 15, z, 8, 30, 8);
      const m2 = finish(chrome, x, y + 29, z + 10, 8, 7, 27);
      const m3 = finish(chrome, x, y + 24, z + 21, 7, 9, 7);
      for (const s of [-1, 1]) this.round(s === 1 ? sky : coral, x + s * 15, y + 5, z, 10, 10, 10);
      return [m1, m2, m3];
    };
    const bottle = (x: number, y: number, z: number, c: number, t = 26) => {
      this.soft(c, x, y + t / 2, z, 14, t, 14);
      this.round(cream, x, y + t + 2, z, 8, 6, 8);
      this.soft(teal, x - 2, y + t + 6, z, 12, 3, 4);
      this.soft(cream, x, y + t / 2, z + 7, 10, 10, 1);
    };
    const duck = (x: number, y: number, z: number) => {
      this.ball(lemon, x, y + 9, z, 36, 22, 24);
      this.ball(lemon, x + 10, y + 22, z, 22, 21, 22);
      this.ball(0xff7427, x + 20, y + 20, z + 3, 15, 6, 12);
      this.ball(ink, x + 14, y + 25, z + 9, 4, 5, 4);
      this.ball(cream, x - 4, y + 10, z + 10, 18, 10, 5);
    };
    this.box(0x86cab9, w / 2, 126, 10, w, 252, 34);
    for (let y = 20; y < 250; y += 40)
      for (let x = 0; x < w; x += 80) this.soft(y === 140 ? mint : 0xc4f0da, x + 40, y, 27, 78, 38, 5);
    this.soft(honey, w / 2, 252, 10, w + 6, 12, 42);
    this.soft(cream, w / 2, 12, h - 14, w, 24, 28);
    for (const x of [14, w - 14]) {
      this.soft(mint, x, 56, 245, 28, 112, 490);
      this.soft(cream, x, 112, 245, 32, 10, 490);
    }
    for (const o of arena.obstacles) {
      if (!o.prop) continue;
      const x = o.x + o.w / 2,
        z = o.y + o.h / 2;
      switch (o.prop) {
        case 'vanity':
          this.soft(teal, x, 36, z, 376, 65, 126);
          this.soft(cream, x, 72, z, 388, 12, 136);
          for (const i of [-3, -1, 1, 3]) {
            this.soft(mint, x + 46 * i, 37, z + 64, 89, 57, 6);
            this.soft(honey, x + 46 * i, 51, z + 69, 35, 5, 5);
          }
          for (const dx of [-93, 93]) {
            this.soft(honey, x + dx, 163, 39, 162, 144, 14);
            finish(mirror, x + dx, 163, 47, 150, 132, 8, 4);
            this.soft(0xeaffff, x + dx - 34, 182, 52, 9, 74, 2).z = -0.55;
            this.soft(cream, x + dx, 241, 52, 119, 9, 16);
            this.ball(porcelain, x + dx, 78, z, 138, 9, 78);
            this.ball(0xabe3ec, x + dx, 80, z, 112, 7, 62);
            this.round(teal, x + dx, 84, z, 10, 1, 10);
            tap(x + dx, 78, z - 45);
          }
          this.round(coral, x, 89, z, 20, 22, 20);
          for (const s of [-1, 1]) {
            this.soft(s === 1 ? sky : lemon, x + s * 5, 104, z, 4, 36, 4).z = -s * 0.2;
            this.soft(cream, x + s * 8, 120, z + 2, 6, 10, 5);
          }
          bottle(x - 174, 78, z - 28, coral);
          this.plant(x + 168, 78, z - 32);
          break;
        case 'bath': {
          const bathMeshes: THREE.Object3D[] = [];
          for (const [y, a, b, c] of [
            [27, 164, 298, porcelain],
            [51, 174, 314, cream],
            [54, 151, 288, 0x6bbccf],
            [55, 144, 280, 0x57cdec],
          ]) {
            bathMeshes.push(
              finish(
                new THREE.MeshStandardMaterial({ color: c, roughness: 0.2 }),
                x,
                y,
                z,
                a,
                y === 27 ? 54 : 10,
                b,
                22
              )
            );
          }
          const g = this.isolate(root, () => {
            bathMeshes.push(...tap(x, 55, z - 137));
            duck(x + 21, 60, z + 49);
            for (let i = 0; i < 33; i++)
              this.ball(
                i % 3 ? porcelain : 0xc9fcff,
                x + 52 * Math.sin(i * 4),
                60,
                z - 95 + i * 6,
                10 + (i % 12),
                9 + (i % 9),
                13
              );
            this.soft(honey, x, 67, z - 63, 184, 6, 46);
            bottle(x - 51, 70, z - 64, mint);
            bottle(x - 29, 70, z - 64, coral, 19);
          });
          fader.addBox([...bathMeshes, g], o, 96);
          break;
        }
        case 'washer':
          this.soft(cream, x, 48, z, 126, 96, 134);
          this.soft(mint, x, 82, z + 67, 117, 19, 4);
          this.soft(ink, x + 27, 82, z + 70, 37, 10, 4);
          this.round(teal, x - 38, 82, z + 72, 15, 7, 15).x = 1.57;
          for (const [r, c] of [
            [64, teal],
            [56, porcelain],
            [48, ink],
            [40, 0x347599],
          ])
            this.round(c, x, 39, z + 84 - r * 0.2, r, 8, r).x = 1.57;
          this.ball(sky, x - 9, 45, z + 81, 9, 14, 3).z = -0.5;
          bottle(x - 32, 96, z - 42, sky, 32);
          break;
        case 'linen':
          this.soft(honey, x, 91, z, 96, 182, 118);
          for (let j = 0; j < 3; j++) {
            this.soft(cream, x, 32 + j * 58, z + 58, 88, 53, 7);
            this.round(teal, x, 33 + j * 58, z + 64, 9, 7, 9).x = 1.57;
          }
          this.plant(x, 182, z);
          break;
        case 'toilet': {
          // `z` is the jumpable seat/bowl collider; the solid cistern ('toilet-tank') sits behind it
          const tz = z - 85.5;
          const g = this.isolate(root, () => {
            this.soft(cream, x, 55, tz, 109, 110, 43);
            this.soft(porcelain, x, 110, tz, 115, 8, 49);
            this.round(teal, x, 115, tz, 16, 4, 16);
            this.ball(cream, x, 23, z - 8.5, 110, 65, 134);
            this.ball(mint, x, 46, z - 8.5, 118, 13, 143);
            this.ball(porcelain, x, 50, z - 8.5, 105, 10, 130);
            for (const dx of [-27, 0, 27]) {
              this.round(porcelain, x + dx, 128, tz - 4, 26, 27, 26);
              this.round(honey, x + dx, 142, tz - 4, 10, 2, 10);
            }
          });
          fader.addBox(g, { x: o.x, y: tz - 25, w: o.w, h: o.y + o.h - (tz - 25) }, 143);
          break;
        }
        case 'hamper': {
          const g = this.isolate(root, () => {
            this.part('bowl', honey, x, 30, z, 105, 60, 96);
            for (let i = 0; i < 7; i++) this.round(0xf8c586, x, 8 + i * 8, z, 75 + i * 5, 4, 69 + i * 5);
            this.round(cream, x, 61, z, 107, 6, 99);
            for (let i = -1; i <= 1; i++)
              this.soft([mint, coral, cream][i + 1], x + i * 26, 64, z, 31, 13, 69).y = i * 0.3;
          });
          fader.addBox(g, o, 72);
          break;
        }
        case 'dryer-stand': {
          // Salon-style hood dryer on a chrome pole; warm air pours down around it.
          const g = this.isolate(root, () => {
            this.round(cream, x, 3, z, 46, 6, 46);
            this.round(coral, x, 7, z, 34, 3, 34);
            this.round(cream, x, 72, z, 60, 4, 60);
            this.round(ink, x, 70.5, z, 46, 1, 46);
            this.part('bowl', coral, x, 84, z, 58, 22, 58).x = Math.PI;
            this.ball(coral, x, 95, z, 34, 12, 34);
            this.round(lemon, x, 101, z, 10, 4, 10);
            for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2])
              this.soft(lemon, x + Math.cos(a) * 29, 80, z + Math.sin(a) * 29, 5, 6, 5);
          });
          const pole = finish(chrome, x, 40, z, 6, 66, 6);
          fader.addBox([g, pole], o, 103, { padX: 24 });
          break;
        }
        case 'bench': {
          // Sized from the collider (Large uses a bigger bench)
          const sx = o.w / 172,
            sz = o.h / 90;
          for (const dx of [-65, 65]) this.soft(honey, x + dx * sx, 20, z, 18, 40, 78 * sz);
          for (const dz of [-32, -11, 11, 32]) this.soft(0xf4bb77, x, 40, z + dz * sz, o.w, 10, 20 * sz);
          duck(x - 53 * sx, 45, z);
          for (let i = 0; i < 3; i++) this.soft([mint, cream, coral][i], x + 43 * sx, 49 + i * 8, z, 63, 9, 47);
          break;
        }
        case 'towel-shelf': {
          // Open wooden shelf piled with rolled towels: tall cover in the middle of the room
          const g = this.isolate(root, () => {
            for (const dx of [-1, 1]) this.soft(honey, x + dx * (o.w / 2 - 6), 60, z, 12, 120, o.h);
            for (const y of [8, 46, 84, 120]) this.soft(0xf4bb77, x, y, z, o.w, 7, o.h);
            for (let row = 0; row < 3; row++)
              for (let i = 0; i < 4; i++)
                this.round([mint, cream, coral, sky][(i + row) % 4], x - 48 + i * 32, 25 + row * 38, z, 28, o.h - 14, 28).x =
                  Math.PI / 2;
            this.plant(x + 40, 124, z);
            bottle(x - 44, 124, z, lemon, 24);
          });
          fader.addBox(g, o, 156);
          break;
        }
        case 'stool':
          // Round wooden bath stool with a little soap dish on top
          for (const a of [0.8, 2.4, 3.9, 5.5]) this.soft(honey, x + Math.cos(a) * 22, 15, z + Math.sin(a) * 22, 8, 30, 8);
          this.round(0xf4bb77, x, 31, z, o.w, 6, o.h);
          this.round(honey, x, 34, z, o.w - 14, 1, o.h - 14);
          this.ball(coral, x + 10, 38, z - 6, 22, 8, 15);
          break;
        case 'plant-pot': {
          // Big leafy floor plant: solid cover cats must go around
          const g = this.isolate(root, () => {
            this.part('bowl', coral, x, 24, z, o.w, 48, o.h);
            this.round(cream, x, 48, z, o.w + 4, 5, o.h + 4);
            this.round(0x864532, x, 50, z, o.w - 8, 2, o.h - 8);
            for (let i = 0; i < 9; i++) {
              const a = (i / 9) * Math.PI * 2;
              this.ball(i % 2 ? 0x55974a : 0x8bbb42, x + Math.cos(a) * 16, 92 - (i % 3) * 10, z + Math.sin(a) * 16, 22, 78, 18).z =
                Math.cos(a) * 0.5;
            }
          });
          fader.addBox(g, o, 132);
          break;
        }
      }
    }

    // Walk-in shower stall (top-left): glass on the right side and front-left, doorway front-right
    const sh = arena.bath?.shower;
    if (sh) {
      const x = sh.x + sh.w / 2,
        z = sh.y + sh.h / 2;
      const right = sh.x + sh.w,
        front = sh.y + sh.h;
      // Low tiled shower tray flush with the floor so cats can walk right in
      this.soft(porcelain, x, 1.5, z, sh.w, 3, sh.h);
      this.soft(teal, x, 3.2, z, sh.w - 26, 0.6, sh.h - 26);
      this.round(0xdaf7ff, x + 20, 3.6, z + 10, 18, 0.6, 18);
      const showerPanels: THREE.Object3D[] = [
        finish(glass, right - 4, 121, z, 5, 212, sh.h - 2),
      ];
      const panelW = sh.doorX0 - sh.x;
      showerPanels.push(finish(glass, sh.x + panelW / 2, 121, front - 4, panelW, 212, 6));
      for (const px of [sh.x + 3, sh.doorX0, right - 4]) {
        showerPanels.push(finish(chrome, px, 120, front - 3, 6, 216, 6));
      }
      showerPanels.push(
        finish(chrome, right - 4, 120, sh.y + 6, 6, 216, 6),
        finish(chrome, x, 228, front - 3, sh.w, 6, 6),
        finish(chrome, right - 4, 228, z, 6, 6, sh.h)
      );
      fader.addBox(showerPanels, { x: sh.x, y: front - 12, w: sh.w, h: 16 }, 232, { minAlpha: 0.42 });
      // Rain shower head on the back wall
      finish(chrome, x, 129, z - 82, 7, 188, 7);
      finish(chrome, x, 220, z - 52, 7, 7, 68);
      this.round(teal, x, 215, z - 19, 56, 9, 56);
      this.round(cream, x, 210, z - 19, 46, 3, 46);
      // Wall shelf with bottles
      this.soft(cream, x - 59, 66, z - 68, 78, 6, 44);
      bottle(x - 77, 69, z - 68, sky);
      bottle(x - 55, 69, z - 68, lemon, 35);
    }
    if (arena.size === 'large') {
      for (const x of [Math.round(614 * ARENA_LINEAR_SCALE), w - Math.round(560 * ARENA_LINEAR_SCALE)]) {
        this.soft(honey, x, 126, 44, 185, 12, 42);
        this.plant(x - 52, 132, 47);
        bottle(x + 19, 132, 49, coral, 38);
        bottle(x + 44, 132, 49, lemon, 24);
        this.soft(cream, x, 212, 44, 156, 12, 28);
      }
    }
    const cx = w * 0.506;
    finish(chrome, cx, 173, 52, 175, 8, 8);
    for (const s of [-1, 1]) {
      this.soft(s === 1 ? coral : teal, cx + s * 39, 132, 56, 67, 94, 11);
      for (const dy of [94, 102]) this.box(cream, cx + s * 39, dy, 62, 64, 4, 2);
    }
    this.finish(root);
  }
}
export class BathroomScene3D implements IArenaScene3D {
  readonly root = new THREE.Group();
  readonly backgroundHex = '#366369';
  readonly envIntensity = 0.43;
  readonly ambientKind = 'bubbles';
  readonly ambientColorHex = '#b5faff';
  private readonly sun = new THREE.DirectionalLight(0xffeccf, 1.95);
  private readonly occlusionFader = new OcclusionFader();

  constructor(readonly arena: ArenaMap) {
    const { width, height } = arena;

    new BathFurniture().build(arena, this.root, this.occlusionFader);
    const sun = this.sun;
    sun.target.position.set(width / 2, 0, height / 2);
    sun.position.copy(sun.target.position).add(new THREE.Vector3(-540, 1120, 410));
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
    const rim = new THREE.DirectionalLight(0xfff4da, 0.85);
    rim.position.set(3, 4, -5);
    this.root.add(sun, sun.target, rim, new THREE.HemisphereLight(0xe9f8ff, 0xb7784b, 0.67));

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
    this.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node instanceof THREE.InstancedMesh) node.dispose();
      node.geometry.dispose();
      node.material.map?.dispose();
      materials.add(node.material);
    });
    for (const mat of materials) mat.dispose();
  }
}
