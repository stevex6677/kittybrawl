import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface Casements {
  centers: number[];
  y: number;
  width: number;
  height: number;
}

/** Split each storey at the reveals. Keep the plaster UVs continuous across
 * all pieces and bake the falloff under the cornice and behind the drapes. */
export function windowWall(width: number, bottom: number, top: number, depth: number, windows: Casements) {
  const pieces: THREE.BufferGeometry[] = [];
  const height = top - bottom;
  function add(left: number, right: number, low: number, high: number) {
    if (right <= left || high <= low) return;
    const part = new THREE.BoxGeometry(right - left, high - low, depth,
      Math.ceil((right - left) / 9), Math.ceil((high - low) / 8), 1);
    part.translate((left + right - width) / 2, (low + high - top - bottom) / 2, 0);
    const { position, uv } = part.attributes;
    const color = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) + width / 2;
      const y = position.getY(i) + (top + bottom) / 2;
      uv.setXY(i, x / width, (y - bottom) / height);
      const corner = Math.max(0, Math.min(x, width - x) - depth);
      const edge = Math.min(y - bottom, top - y);
      let light = (1 - .38 * Math.exp(-corner / 28)) * (1 - .31 * Math.exp(-edge / 14));
      for (const center of windows.centers) {
        const curtain = Math.abs(x - center) - windows.width / 2 - 14;
        light *= 1 - .42 * Math.exp(-((curtain / 24) ** 2) - Math.max(0, y - windows.y - 78) / 8);
      }
      color.setXYZ(i, light, light * .986, light * .952);
    }
    part.setAttribute('color', color);
    pieces.push(part);
  }

  let start = 0;
  for (const center of windows.centers) {
    const left = center - windows.width / 2;
    const right = center + windows.width / 2;
    add(start, left, bottom, top);
    add(left, right, bottom, Math.min(top, windows.y - windows.height / 2));
    add(left, right, Math.max(bottom, windows.y + windows.height / 2), top);
    start = right;
  }
  add(start, width, bottom, top);
  const wall = mergeGeometries(pieces);
  for (const piece of pieces) piece.dispose();
  return wall;
}

/** Mitered picture-frame moulding. Duplicate each profile edge so the
 * adjacent bevels keep their own normals even on a shallow painted panel. */
export function panelMoulding() {
  const points: number[] = [];
  const colors: number[] = [];
  const profile = [[0, -.7, .58], [.9, 1, .96], [1.6, 1.6, 1], [2.2, 1.6, 1],
    [3, .4, .85], [4.5, .1, .74], [5, .7, .97], [5.7, .7, 1], [6.5, -.3, .7]];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  function vertex(i: number, j: number) {
    const [x, y] = corners[i % 4];
    const [inset, z, light] = profile[j];
    points.push(x * (29 - inset), y * (26 - inset), z);
    colors.push(light, light, light);
  }
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < profile.length - 1; j++) {
      vertex(i, j); vertex(i + 1, j); vertex(i, j + 1);
      vertex(i + 1, j); vertex(i + 1, j + 1); vertex(i, j + 1);
    }
  }
  const panel = new THREE.BufferGeometry();
  panel.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  panel.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  panel.computeVertexNormals();
  return panel;
}
