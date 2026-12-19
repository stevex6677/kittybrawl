import * as THREE from 'three';

// Same dorsal coordinate frame as HealPackProp. X points toward the shoulders,
// Y points out of the fur, and signed angles wrap from the spine down each flank.
const HALF_WRAP = 2.35;
const RADIUS = 10.6;
/** The jacket is a round shell about an axis this far below the back. */
const AXIS_Y = -9;
const NAVY = new THREE.Color('#123056');
const BLUE = new THREE.Color('#1465b8');
const AQUA = new THREE.Color('#20dfeb');
const ICE = new THREE.Color('#dbffff');
const GOLD = new THREE.Color('#ffbf42');

/** One vertex-colored mesh for the padded jacket, binding and inset shield badges. */
function vestGeometry(): THREE.BufferGeometry {
  const vertices: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const point = (x: number, angle: number, lift: number, color: THREE.Color) => {
    const radius = RADIUS + lift;
    const shoulder = Math.max(0, x - 4) / 4;
    vertices.push(
      x,
      AXIS_Y + (radius + shoulder * shoulder * 1.5) * Math.cos(angle),
      radius * Math.sin(angle)
    );
    colors.push(color.r, color.g, color.b);
  };

  // Each strip runs in the direction of the spine. Triangle winding faces outward.
  function strip(rows: number, columns: number, vertex: (u: number, v: number) => void) {
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= columns; col++) {
        const i = vertices.length / 3;
        vertex(col / columns, row / rows);
        if (!row || !col) continue;
        const a = i - columns - 2;
        indices.push(a, i - 1, i, a, i, a + 1);
      }
    }
  }

  // Cut the armholes back from the front legs and round the hem above the hips.
  const hem = (a: number) => -9.8 + 5.6 * (a / HALF_WRAP) ** 2;
  const collar = (a: number) => 7.8 - 5.8 * (a / HALF_WRAP) ** 2;
  const wrap = (v: number) => (2 * v - 1) * HALF_WRAP;
  strip(40, 32, (u, v) => {
    const a = wrap(v);
    const quilt = Math.sin(4 * Math.PI * u) ** 2;
    point(THREE.MathUtils.lerp(hem(a), collar(a), u), a, 0.32 * quilt, BLUE);
  });

  // Rounded contrasts around both openings, with a bright center stripe.
  for (const front of [false, true]) {
    const edge = front ? collar : hem;
    const sign = front ? -1 : 1;
    // Fold both ends inward so there is no open gap over a curved spine.
    strip(40, 3, (u, v) => {
      const a = wrap(v);
      const t = front ? u : 1 - u;
      point(edge(a) - sign * (0.65 - 0.5 * t), a, -0.15 - 3.4 * t, NAVY);
    });
    strip(40, 8, (u, v) => {
      const a = wrap(v);
      const t = front ? 1 - u : u;
      const rim = Math.sin(t * Math.PI);
      point(edge(a) + sign * (t * 2.6 - 0.65), a, 0.85 * rim - 0.15, rim > 0.7 ? AQUA : NAVY);
    });
  }

  for (const side of [-1, 1]) {
    // Turn under the lower edge so the lining disappears into the belly fur.
    strip(4, 12, (u, v) => {
      const t = side > 0 ? v : 1 - v;
      const a = side * (HALF_WRAP - 0.12 + 0.27 * t);
      point(THREE.MathUtils.lerp(hem(a), collar(a), u), a, 0.45 - 3 * t ** 2, NAVY);
    });
    // Reflective piping stays visible on either side of the medical pack.
    strip(4, 16, (u, v) => {
      const a = side * 0.87 + (v - 0.5) * 0.15;
      point(THREE.MathUtils.lerp(hem(a) + 1, collar(a) - 1, u), a, 0.4, AQUA);
    });
  }

  // Shield-shaped appliqués conform to the curved panels. The side badges
  // remain readable when the larger dorsal patch sits under a healing pack.
  for (const side of [-1, 0, 1]) {
    const size = side ? 0.74 : 1;
    const patch = (x: number, z: number, lift: number, color: THREE.Color) => {
      if (side) point(-1 + side * z * size, side * (1.49 - x * size / 11), lift, color);
      else point(-1 + x, z / 11, lift, color);
    };
    for (const [scale, lift, color] of [[1, 0.46, NAVY], [0.88, 0.55, ICE], [0.7, 0.64, BLUE]] as const) {
      strip(12, 12, (u, v) => {
        const z = (v - 0.5) * 10;
        const tip = -5.6 + 3.9 * (Math.abs(z) / 5) ** 1.6;
        patch(THREE.MathUtils.lerp(tip, 4.8 - Math.abs(z) * 0.32, u) * scale, z * scale, lift, color);
      });
    }
    strip(12, 4, (u, v) => {
      const z = (v - 0.5) * 5.5;
      patch((u - 0.5) * 5.8 * (1 - Math.sqrt(Math.abs(z) / 2.75)), z, 0.73, GOLD);
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Height of the worn jacket over the back at sideways offset `z`. */
export function vestHeight(z: number, widthScale: number): number {
  const s = Math.min(1, Math.abs(z) / (RADIUS * widthScale));
  return AXIS_Y + (RADIUS + 0.4) * Math.sqrt(1 - s * s);
}

/** How far out a strap point at (y, z) has to move to lie on top of the jacket (1 = stays put). */
export function vestClearance(y: number, z: number, widthScale: number): number {
  const u = y - AXIS_Y;
  const v = z / widthScale;
  const r = Math.hypot(u, v);
  if (r < 1e-3) return 1;
  // Past the lower hem the strap returns to the belly
  const worn = 1 - THREE.MathUtils.smoothstep(Math.abs(Math.atan2(v, u)), HALF_WRAP + 0.1, HALF_WRAP + 0.45);
  return 1 + Math.max(0, (RADIUS + 0.5) / r - 1) * worn;
}

export const VEST_AXIS_Y = AXIS_Y;

export class ShieldVestProp {
  readonly mesh = new THREE.Mesh(vestGeometry(), new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.72, emissive: '#66eeff', emissiveIntensity: 0,
    side: THREE.DoubleSide,
  }));

  constructor() {
    this.mesh.name = 'Nine Lives vest';
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
  }

  update(active: boolean, torsoHalfWidth: number, hit: number): void {
    this.mesh.visible = active;
    if (!active) return;
    this.mesh.scale.z = (Math.max(8.3, torsoHalfWidth) + 1.55) / RADIUS;
    this.mesh.material.emissiveIntensity = 0.1 + hit * 1.8;
  }

  /** Sideways stretch of the worn jacket, or 0 while it is off. */
  get widthScale(): number {
    return this.mesh.visible ? this.mesh.scale.z : 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
