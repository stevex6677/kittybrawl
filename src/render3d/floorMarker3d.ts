import * as THREE from 'three';

/** A spot to point out, `z` above the floor. */
export interface FloorMarkerSpot {
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** Deeper than the menu gold: the picture's color grading washes it out. */
const GOLD = '#ffbe2e';
const LINE_WIDTH = 4.6;
/** Dark edge on both sides of the line, so it stands out on pale rugs too. */
const EDGE_WIDTH = 1.5;
const EDGE_OPACITY = 0.5;
const FILL_OPACITY = 0.26;
const PULSE_SECONDS = 1.6;

/** The gold "go here" ring of the tutorial. It lies on the floor of the room, so cats and furniture stand in front of it. */
export class FloorMarker3D {
  public readonly root = new THREE.Group();
  private readonly fill = this.flat(GOLD, 0);
  private readonly edge = this.flat('#2f1530', 1);
  private readonly line = this.flat(GOLD, 2);
  private readonly still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private readonly parts = [this.fill, this.edge, this.line];
  private radius = 0;

  constructor() {
    this.root.visible = false;
    this.root.add(this.fill, this.edge, this.line);
  }

  private flat(color: string, order: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const material = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      toneMapped: false,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>(new THREE.BufferGeometry(), material);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = order * 0.05;
    return mesh;
  }

  public set(spot: FloorMarkerSpot | null): void {
    this.root.visible = spot !== null;
    if (!spot) return;
    this.root.position.set(spot.x, spot.z + 1, spot.y);
    if (spot.radius === this.radius) return;
    this.radius = spot.radius;
    const ring = (width: number) => new THREE.RingGeometry(spot.radius - width / 2, spot.radius + width / 2, 64);
    for (const { geometry } of this.parts) geometry.dispose();
    this.fill.geometry = new THREE.CircleGeometry(spot.radius, 64);
    this.edge.geometry = ring(LINE_WIDTH + EDGE_WIDTH * 2);
    this.line.geometry = ring(LINE_WIDTH);
  }

  public update(time: number): void {
    if (!this.root.visible) return;
    const glow = this.still ? 1 : 0.775 + 0.225 * Math.cos((time / PULSE_SECONDS) * Math.PI * 2);
    this.fill.material.opacity = FILL_OPACITY * glow;
    this.edge.material.opacity = EDGE_OPACITY * glow;
    this.line.material.opacity = glow;
  }

  public dispose(): void {
    for (const { geometry, material } of this.parts) {
      geometry.dispose();
      material.dispose();
    }
  }
}
