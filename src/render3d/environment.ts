import * as THREE from 'three';

/**
 * Generates a prefiltered sunlit living-room HDRI environment map (PMREM)
 * procedurally in a few milliseconds at startup (no external .hdr download).
 * Gives eyes, golden collar bells, water balloons, puddles, varnished oak
 * floorboards, and plush velvet fur realistic reflections and bounce light.
 */
export function createLivingRoomEnvironment(
  renderer: THREE.WebGLRenderer
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color('#d8b996');

  const disposables: { dispose: () => void }[] = [];
  const addPanel = (
    w: number,
    h: number,
    colorHex: string,
    intensity: number,
    pos: [number, number, number],
    look: [number, number, number]
  ) => {
    const geo = new THREE.PlaneGeometry(w, h);
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(look[0], look[1], look[2]);
    envScene.add(mesh);
    disposables.push(geo, mat);
  };

  // Warm cream ceiling bounce
  addPanel(40, 40, '#fff5e4', 1.45, [0, 16, 0], [0, 0, 0]);
  // Warm honey-oak floor bounce
  addPanel(44, 44, '#b8763e', 0.85, [0, -14, 0], [0, 0, 0]);

  // Two bright sunny daylight windows on the north/upper-left wall (creates crisp window catchlights!)
  addPanel(11, 9, '#fff9eb', 4.8, [-9, 7, -15], [0, 0, 0]);
  addPanel(10, 8, '#dff2ff', 3.6, [8, 7.5, -15], [0, 0, 0]);

  // Soft sky-blue upper rim panel
  addPanel(28, 10, '#bce2ff', 2.0, [0, 12, -14], [0, 0, 0]);

  // Warm golden afternoon key-sun card (upper-left)
  addPanel(8, 8, '#ffe2ad', 5.5, [-14, 11, -6], [0, 0, 0]);

  // Cozy warm room walls (east, west, south) so metallic/glossy surfaces never reflect black
  addPanel(36, 22, '#f2d3ad', 1.05, [-18, 2, 0], [0, 2, 0]);
  addPanel(36, 22, '#e6c39c', 0.95, [18, 2, 0], [0, 2, 0]);
  addPanel(36, 22, '#ebd0b0', 1.0, [0, 3, 18], [0, 2, 0]);

  const rt = pmrem.fromScene(envScene, 0.035);
  for (const d of disposables) d.dispose();
  pmrem.dispose();

  return rt.texture;
}
