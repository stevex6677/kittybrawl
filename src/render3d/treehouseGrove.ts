import * as THREE from 'three';
import { mulberry32 } from '../render/view';
import type { ArenaMap } from '../types';

// Batch the ground cover with baked shade along each stem.
class Leaves {
  private positions: number[] = [];
  private colors: number[] = [];
  private indices: number[] = [];

  vertex(x: number, y: number, z: number, c: THREE.Color, value: number) {
    this.positions.push(x, y, z);
    this.colors.push(c.r * value, c.g * value, c.b * value);
  }

  leaf(x: number, y: number, z: number, angle: number, length: number, rise: number,
       width: number, color: THREE.Color) {
    const i = this.positions.length / 3;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const mx = x + dx * length * 0.48, mz = z + dz * length * 0.48;
    const my = y + rise * 0.64 + width * 0.65;
    this.vertex(x, y, z, color, 0.34);
    this.vertex(mx - dz * width, my, mz + dx * width, color, 0.83);
    this.vertex(mx, my + width * 0.48, mz, color, 1.08);
    this.vertex(mx + dz * width, my, mz - dx * width, color, 0.72);
    this.vertex(x + dx * length, y + rise, z + dz * length, color, 1.2);
    this.indices.push(i, i+1, i+2, i, i+2, i+3, i+2, i+1, i+4, i+2, i+4, i+3);
  }

  geometry() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.setIndex(this.indices);
    geo.computeVertexNormals();
    return geo;
  }
}

export function woodlandBorder(arena: ArenaMap) {
  const { width, height } = arena;
  const rand = mulberry32(1702);
  const leaves = new Leaves();
  const greens = [0x245538, 0x39753b, 0x68963a, 0x89ac39, 0x418549].map(c => new THREE.Color(c));
  const petals = [0xffc239, 0xff8655, 0xfff2cf].map(c => new THREE.Color(c));
  function tuft(x: number, z: number, scale: number) {
    const color = greens[Math.floor(rand() * greens.length)];
    for (let j = 0; j < 10; j++) {
      leaves.leaf(x, 0, z, j * 2.4 + x, (6 + rand() * 12) * scale, (4 + j + rand() * 4) * scale, 3.6 * scale, color);
    }
    if (rand() < 0.24) {
      const petal = petals[Math.floor(rand() * petals.length)];
      for (let j = 0; j < 5; j++) leaves.leaf(x, 13 * scale, z, 1.257 * j, 5 * scale, 2 * scale, 2.4 * scale, petal);
    }
  }
  for (let i = 0; i < width / 8; i++) tuft(i * 8, 10 - rand() * 39, 0.7 + rand() * 1.65);
  for (const side of [-1, 1]) {
    const edge = side < 0 ? 0 : width;
    for (let i = 0; i < height / 9; i++) {
      const z = i * 9;
      tuft(edge + side * (38 + Math.sin(z / 46) * 19 + rand() * 75), z, 0.9 + rand() * 1.65);
    }
  }
  for (const obs of arena.obstacles) {
    if (!obs.prop || obs.passUnder || obs.prop === 'treehouse-cabin-north') continue;
    const r = Math.min(obs.w, obs.h) / 2;
    for (let i = 0; i < 12; i++) {
      const a = 2 * Math.PI * i / 12;
      tuft(obs.x + obs.w / 2 + Math.cos(a) * r, obs.y + obs.h / 2 + Math.sin(a) * r, 0.55 + rand() * 0.63);
    }
  }
  return leaves.geometry();
}

// The Blender crown UVs run from the petiole at (0, .5) to the tip at (1, .5).
export function leafTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.beginPath();
  g.moveTo(0, 32);
  g.quadraticCurveTo(41, -12, 127, 32);
  g.quadraticCurveTo(41, 76, 0, 32);
  g.clip();
  const tint = g.createLinearGradient(0, 0, 0, 64);
  tint.addColorStop(0, '#afbe81');
  tint.addColorStop(.49, '#edf4da');
  tint.addColorStop(.51, '#bdcd9e');
  tint.addColorStop(1, '#faffd8');
  g.fillStyle = tint;
  g.fillRect(0, 0, 128, 64);
  g.strokeStyle = '#ffffdf';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(0, 32);
  g.lineTo(127, 32);
  for (let x = 5; x < 103; x += 13) {
    for (const sign of [-1, 1]) {
      g.moveTo(x, 32);
      g.lineTo(x + 26, 32 + sign * 20);
    }
  }
  g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
