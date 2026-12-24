import * as THREE from 'three';

/** Hidden when their turn came, so they missed any move of the objects above them. */
const missed = new WeakSet<THREE.Object3D>();

/**
 * `scene.updateMatrixWorld()` for what is on show. three.js also keeps every hidden effect, spare prop and
 * shadow clone up to date, which on a phone costs more than moving the cats.
 */
export function updateVisibleMatrices(object: THREE.Object3D, force = false): void {
  if (!object.visible) {
    missed.add(object);
    return;
  }
  if (missed.delete(object)) force = true;
  // Skinned meshes, bones and cameras do more than the default
  if (object.updateMatrixWorld !== THREE.Object3D.prototype.updateMatrixWorld) {
    object.updateMatrixWorld(force);
    return;
  }
  if (object.matrixAutoUpdate) object.updateMatrix();
  if (object.matrixWorldNeedsUpdate || force) {
    if (object.matrixWorldAutoUpdate) {
      if (object.parent) object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
      else object.matrixWorld.copy(object.matrix);
    }
    object.matrixWorldNeedsUpdate = false;
    force = true;
  }
  for (const child of object.children) updateVisibleMatrices(child, force);
}
