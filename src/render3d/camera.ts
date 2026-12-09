import * as THREE from 'three';
import { computeView, View } from '../render/view';
import { ArenaMap } from '../types';

/**
 * Converts gameplay floor coordinates (x, y) and height z into Three.js Y-up
 * right-handed world space: (X = x, Y = z, Z = y).
 */
export function toWorld3D(
  x: number,
  y: number,
  z = 0,
  target = new THREE.Vector3()
): THREE.Vector3 {
  return target.set(x, z, y);
}

/**
 * Natural 3D Telephoto Perspective Camera Rig (25° vertical FOV, 48° tabletop
 * pitch from horizontal).
 *
 * Eliminates oblique shear completely so cats, water balloons, cat trees, and
 * room architecture stand upright with genuine 3D depth, perspective parallax,
 * and inner wall/furniture faces, while fitting 100% of the arena + sunlit
 * living-room backdrop across any aspect ratio (including with Gesture Dock open).
 */
export class ObliqueOrthoCameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private readonly lookTarget = new THREE.Vector3();
  private readonly projScratch = new THREE.Vector3();
  private currentView: View | null = null;

  constructor() {
    this.camera = new THREE.PerspectiveCamera(25, 16 / 10, 120, 5200);
    this.camera.up.set(0, 1, 0);
  }

  public update(
    cw: number,
    ch: number,
    arena: ArenaMap,
    shakeX = 0,
    shakeY = 0
  ): View {
    const safeW = Math.max(1, cw);
    const safeH = Math.max(1, ch);
    const aspect = safeW / safeH;

    const view = computeView(safeW, safeH, arena);
    this.currentView = view;

    const fovDeg = 26;
    const fovRad = THREE.MathUtils.degToRad(fovDeg);
    const tanHalfV = Math.tan(fovRad * 0.5);
    const tanHalfH = Math.max(0.15, tanHalfV * aspect);

    const pitch = THREE.MathUtils.degToRad(46.5);
    const sinP = Math.sin(pitch);
    const cosP = Math.cos(pitch);

    const centerX = arena.width * 0.5;
    const centerY = 10;
    const centerZ = arena.height * 0.485;

    // Tight, bold tabletop framing:
    //  1) Top of north windows/backdrop (courtyard features full-scale 8ft room wall & tall casement windows)
    const topBackdropY = arena.id === 'courtyard' ? 212 : 108;
    const topBackdropZ = arena.id === 'courtyard' ? 28 : 0;
    const dYTop = topBackdropY - centerY;
    const dZTop = topBackdropZ - centerZ;
    const vyTop = dYTop * cosP - dZTop * sinP;
    const vzOffTop = -(dYTop * sinP + dZTop * cosP);
    const distTop = vyTop / (0.985 * tanHalfV) - vzOffTop;

    //  2) Front-bottom edge of south wall (Y = 0, Z = arena.height + 6)
    const dYBot = -centerY;
    const dZBot = arena.height + 6 - centerZ;
    const vyBot = Math.abs(dYBot * cosP - dZBot * sinP);
    const vzOffBot = dYBot * sinP + dZBot * cosP;
    const distBot = vyBot / (0.975 * tanHalfV) + vzOffBot;

    //  3) Front-left / front-right corners of south wall (X = ±(width/2 + 12))
    const halfFrontW = arena.width * 0.5 + 12;
    const distWidth = halfFrontW / (0.985 * tanHalfH) + vzOffBot;

    const camDist = Math.max(distTop, distBot, distWidth);

    const worldShakeX = -shakeX / Math.max(0.2, view.s);
    const worldShakeY = shakeY / Math.max(0.2, view.s);

    this.lookTarget.set(
      centerX + worldShakeX,
      centerY + worldShakeY * 0.55,
      centerZ + worldShakeY * 0.7
    );

    this.camera.fov = fovDeg;
    this.camera.aspect = aspect;
    this.camera.near = Math.max(120, camDist - 1500);
    this.camera.far = camDist + 1800;
    this.camera.position.set(
      this.lookTarget.x,
      this.lookTarget.y + camDist * sinP,
      this.lookTarget.z + camDist * cosP
    );
    this.camera.lookAt(this.lookTarget);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);

    return view;
  }

  public getView(): View | null {
    return this.currentView;
  }

  public projectWorldToScreen(
    worldX: number,
    worldY: number,
    worldZ: number,
    cw: number,
    ch: number
  ): { x: number; y: number } {
    this.projScratch.set(worldX, worldY, worldZ).project(this.camera);
    return {
      x: (this.projScratch.x * 0.5 + 0.5) * cw,
      y: (0.5 - this.projScratch.y * 0.5) * ch,
    };
  }
}
