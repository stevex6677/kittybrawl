import { BATH } from '../bathroom';
import { RUNOFF } from '../arena';
import * as THREE from 'three';
import { BREEDS } from '../render/cat';
import { computeView, View } from '../render/view';
import { ArenaMap, GameConfig, PlayerState } from '../types';
import { skillWantsFullRoomCamera } from '../skills';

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

export interface CameraRigDebugState {
  x: number;
  z: number;
  dist: number;
  maxDist: number;
  zoomRatio: number;
  targetX: number;
  targetZ: number;
  targetDist: number;
}

const FOV_DEG = 26;
const PITCH_DEG = 46.5;
const LOOK_CENTER_Y = 10;
const MARGIN_TOP = 0.985;
const MARGIN_BOT = 0.98;
const MARGIN_SIDE = 0.985;
const SIDE_OUTER_PAD = 28;

const MAX_LOOK_AHEAD_UNITS = 55;
const ZOOM_IN_HOLD_SEC = 0.2;

/**
 * Dynamic 3D Telephoto Perspective Camera Rig (26° vertical FOV, 46.5° tabletop
 * pitch from horizontal).
 *
 * Smoothly tracks and frames all characters in the arena:
 *   actual_view = clamp(max(area_min, area_chars), area_min, area_max)
 *
 * - `area_max` is the full-arena framing (including the north room backdrop).
 * - `area_min` is configured by `config.cameraMinViewPct` (% of full arena).
 * - Panning is geometrically clamped so the viewport stays anchored within the
 *   arena's outer walls without exposing exterior void.
 * - Asymmetric zoom smoothing (faster zoom-out than zoom-in with a brief hold)
 *   keeps fast-separating cats in frame while avoiding footsie breathing.
 */
export interface CameraDramaticFocus {
  x: number;
  z: number;
  /** Fraction of full-arena distance (e.g. 0.44 = tight dramatic close-up, 1.0 = full panorama) */
  zoomFrac: number;
  /** Camera distance in world units. Used instead of `zoomFrac` so a cat is equally big on every map. */
  dist?: number;
  /** Smoothing speed multiplier so camera snaps into dramatic shots swiftly */
  smoothBoost?: number;
  /** When true, applies the pre-eased (x, z, zoomFrac) directly without extra exponential damping lag */
  direct?: boolean;
}

export class ObliqueOrthoCameraRig {
  public readonly camera: THREE.PerspectiveCamera;
  private readonly lookTarget = new THREE.Vector3();
  private readonly projScratch = new THREE.Vector3();
  private currentView: View | null = null;

  // Smoothed camera state (shake is applied strictly after smoothing)
  private initialized = false;
  private smoothX = 600;
  private smoothZ = 436.5;
  private smoothDist = 1860;
  private zoomInHoldTimer = 0;

  /**
   * How far (world units) the view may slide past the side and south walls. Phones need it: a cat in a
   * corner would otherwise sit right under the player's thumbs.
   */
  public overscan = { x: 0, z: 0 };

  private lastState: CameraRigDebugState = {
    x: 600,
    z: 436.5,
    dist: 1860,
    maxDist: 1860,
    zoomRatio: 1,
    targetX: 600,
    targetZ: 436.5,
    targetDist: 1860,
  };

  constructor() {
    this.camera = new THREE.PerspectiveCamera(FOV_DEG, 16 / 10, 80, 7500);
    this.camera.up.set(0, 1, 0);
  }

  /** Resets smoothing so the next `update()` snaps cleanly to the target framing. */
  public reset(): void {
    this.initialized = false;
    this.zoomInHoldTimer = 0;
  }

  /**
   * Advances dynamic camera tracking and updates the Three.js PerspectiveCamera.
   *
   * @param cw Viewport width in pixels (or CSS pixels; only aspect ratio affects 3D)
   * @param ch Viewport height in pixels
   * @param arena Active arena geometry
   * @param players Active characters to keep framed
   * @param config Live tunable camera settings
   * @param dt Delta time in seconds for smoothing (pass 0 during hitstop freeze)
   * @param shakeWorldX Transient horizontal screen-shake offset in baseline world units
   * @param shakeWorldY Transient vertical screen-shake offset in baseline world units
   */
  public update(
    cw: number,
    ch: number,
    arena: ArenaMap,
    players: readonly PlayerState[],
    config: GameConfig,
    dt = 0,
    shakeWorldX = 0,
    shakeWorldY = 0,
    extraCats?: readonly PlayerState[],
    dramaticFocus?: CameraDramaticFocus | null
  ): View {
    const safeW = Math.max(1, cw);
    const safeH = Math.max(1, ch);
    const aspect = safeW / safeH;

    const view = computeView(safeW, safeH, arena);
    this.currentView = view;

    const fovRad = THREE.MathUtils.degToRad(FOV_DEG);
    const tanHalfV = Math.tan(fovRad * 0.5);
    const tanHalfH = Math.max(0.15, tanHalfV * aspect);

    const pitch = THREE.MathUtils.degToRad(PITCH_DEG);
    const sinP = Math.sin(pitch);
    const cosP = Math.cos(pitch);

    const kTop = MARGIN_TOP * tanHalfV;
    const kBot = MARGIN_BOT * tanHalfV;
    const kSide = MARGIN_SIDE * tanHalfH;

    // --- 1. Full-arena reference framing (area_max, tightly frames the playable field) ---
    const southPad = arena.id === 'kitchen' ? 36 : 4;
    const fullCenterX = arena.width * 0.5;
    const centerY = LOOK_CENTER_Y;

    // The lodge chimney rises 140 cm above the canopy. Leave a little
    // headroom at full zoom without changing the other arenas' framing.
    const topBackdropY = arena.treehouse ? arena.treehouse.canopyZ + 155 : 212;
    const topBackdropZ = 28;
    const botFloorZ = arena.height + southPad;
    // Analytically balance fullCenterZ so the north backdrop and south edge reach the viewport
    // bounds simultaneously, minimizing wasted top/bottom margin on every map size.
    const aTop =
      ((topBackdropY - centerY) * cosP - topBackdropZ * sinP) / kTop +
      (topBackdropY - centerY) * sinP +
      topBackdropZ * cosP;
    const aBot =
      (centerY * cosP + botFloorZ * sinP) / kBot -
      centerY * sinP +
      botFloorZ * cosP;
    const fullCenterZ = (aBot - aTop) / (sinP / kTop + sinP / kBot);

    const dYTopFull = topBackdropY - centerY;
    const dZTopFull = topBackdropZ - fullCenterZ;
    const vyTopFull = dYTopFull * cosP - dZTopFull * sinP;
    const depthOffTopFull = dYTopFull * sinP + dZTopFull * cosP;
    const distTopFull = vyTopFull / kTop + depthOffTopFull;

    const dYBotFull = -centerY;
    const dZBotFull = botFloorZ - fullCenterZ;
    const vyBotFull = Math.abs(dYBotFull * cosP - dZBotFull * sinP);
    const depthOffBotFull = dYBotFull * sinP + dZBotFull * cosP;
    const distBotFull = vyBotFull / kBot + depthOffBotFull;

    const halfFrontWFull = arena.width * 0.5 + SIDE_OUTER_PAD;
    const distWidthFull = halfFrontWFull / kSide + depthOffBotFull;

    const maxCamDist = Math.max(distTopFull, distBotFull, distWidthFull);

    // Effective top-of-frame elevation at Z = topBackdropZ for the full-arena camera.
    // Keep the north horizon in the fixed view while panning to cats along the wall.
    const effectiveTopY = Math.max(
      topBackdropY,
      centerY +
        (kTop * (maxCamDist - dZTopFull * cosP) + dZTopFull * sinP) /
          Math.max(0.05, cosP + kTop * sinP)
    );
    const dYTopClamp = effectiveTopY - centerY;

    // Helper: clamps (x, z) so the viewport stays inside the arena's outer walls at `camDist`
    const clampCenterForDist = (
      x: number,
      z: number,
      camDist: number
    ): { x: number; z: number } => {
      // Exact visible floor distance from lookTarget to south screen edge
      const dZBotVis =
        (kBot * (camDist + centerY * sinP) - centerY * cosP) /
        Math.max(0.05, sinP + kBot * cosP);
      const depthBotVis = Math.max(
        10,
        camDist - (-centerY * sinP + dZBotVis * cosP)
      );
      const visHalfXAtBot = kSide * depthBotVis;
      const maxPanX = Math.max(0, halfFrontWFull - visHalfXAtBot) + this.overscan.x;
      const clampedX = THREE.MathUtils.clamp(
        x,
        fullCenterX - maxPanX,
        fullCenterX + maxPanX
      );

      // South Z limit: keep south floor edge inside arena.height + southPad
      const maxTargetZ = Math.max(
        fullCenterZ,
        arena.height + southPad - dZBotVis
      ) + this.overscan.z;

      // North Z limit: never expose more sky above the north wall than the full-arena view
      const denomNorth = sinP - kTop * cosP;
      let minTargetZ = fullCenterZ;
      if (denomNorth > 0.05) {
        const rawMinZ =
          topBackdropZ +
          (kTop * (camDist - dYTopClamp * sinP) - dYTopClamp * cosP) /
            denomNorth;
        minTargetZ = Math.min(fullCenterZ, rawMinZ);
      }

      const safeMinZ = Math.min(minTargetZ, maxTargetZ);
      const clampedZ = THREE.MathUtils.clamp(z, safeMinZ, maxTargetZ);
      return { x: clampedX, z: clampedZ };
    };

    // Helper: minimum camera distance needed from `(cx, centerY, cz)` to fit a world box
    const distToFitBoxFrom = (
      cx: number,
      cz: number,
      minX: number,
      maxX: number,
      minZ: number,
      maxZ: number,
      topY: number
    ): number => {
      // Top-north edge (including cat height + overhead HP bar)
      const dYTop = topY - centerY;
      const dZTop = minZ - cz;
      const vyTop = Math.max(0, dYTop * cosP - dZTop * sinP);
      const dTop = vyTop / kTop + (dYTop * sinP + dZTop * cosP);

      // Bottom-south floor edge
      const dYBot = -centerY;
      const dZBot = maxZ - cz;
      const vyBot = Math.max(0, -(dYBot * cosP - dZBot * sinP));
      const dBot = vyBot / kBot + (dYBot * sinP + dZBot * cosP);

      // Left / right bounds evaluated at the closer south floor edge (strictest perspective width)
      const halfSpanX = Math.max(Math.abs(minX - cx), Math.abs(maxX - cx));
      const dSide = halfSpanX / kSide + (dYBot * sinP + dZBot * cosP);

      return Math.max(dTop, dBot, dSide);
    };

    // --- 2. Compute desired dynamic target framing ---
    let desiredX = fullCenterX;
    let desiredZ = fullCenterZ;
    let desiredDist = maxCamDist;

    const minFrac = THREE.MathUtils.clamp(
      (config.cameraMinViewPct ?? 58) / 100,
      0.35,
      1.0
    );
    const dynamicActive =
      config.cameraDynamicEnabled !== false &&
      players.length > 0 &&
      // Full-room view while a cat skill (e.g. the Hairball Storm) blankets the map
      !players.some((p) => skillWantsFullRoomCamera(p.skillActive)) &&
      minFrac < 0.995;

    if (dramaticFocus) {
      const targetDist = Math.min(
        maxCamDist,
        dramaticFocus.dist ?? maxCamDist * THREE.MathUtils.clamp(dramaticFocus.zoomFrac, 0.22, 1.0)
      );
      const clamped = clampCenterForDist(dramaticFocus.x, dramaticFocus.z, targetDist);
      desiredDist = targetDist;
      desiredX = clamped.x;
      desiredZ = clamped.z;
      this.zoomInHoldTimer = 0;
    } else if (dynamicActive) {
      const pad = Math.max(40, config.cameraCharPadding ?? 165);
      const lookAheadSec = Math.max(0, config.cameraLookAhead ?? 0.1);

      let rawMinX = Infinity;
      let rawMaxX = -Infinity;
      let rawMinZ = Infinity;
      let rawMaxZ = -Infinity;
      let maxBaseTopHeight = 96;
      let maxFullTopHeight = 96;

      // In 3+ player brawls, exclude eliminated cats from framing bounds (unless being revived) so active cats stay centered
      const livingPlayers =
        players.length > 2 ? players.filter((p) => p.hp > 0 || p.revivedById !== null) : players;
      const framingPlayers = livingPlayers.length > 0 ? livingPlayers : players;
      const trackedCats: readonly PlayerState[] =
        extraCats && extraCats.length > 0 ? [...framingPlayers, ...extraCats] : framingPlayers;
      for (const p of trackedCats) {
        const alive = p.hp > 0;
        const leadX = alive
          ? THREE.MathUtils.clamp(
              p.vel.x * lookAheadSec,
              -MAX_LOOK_AHEAD_UNITS,
              MAX_LOOK_AHEAD_UNITS
            )
          : 0;
        const leadZ = alive
          ? THREE.MathUtils.clamp(
              p.vel.y * lookAheadSec,
              -MAX_LOOK_AHEAD_UNITS,
              MAX_LOOK_AHEAD_UNITS
            )
          : 0;
        const px = THREE.MathUtils.clamp(p.pos.x + leadX, -RUNOFF, arena.width + RUNOFF);
        const pz = THREE.MathUtils.clamp(p.pos.y + leadZ, 0, arena.height + southPad);

        if (px < rawMinX) rawMinX = px;
        if (px > rawMaxX) rawMaxX = px;
        if (pz < rawMinZ) rawMinZ = pz;
        if (pz > rawMaxZ) rawMaxZ = pz;

        // Ground-referenced height keeps normal jumps from bobbing the zoom, while
        // full height is checked in the post-clamp safety pass so high jumps near the
        // north wall never clip the overhead HP bar.
        const isGlbCat =
          p.breed === 'milky' ||
          p.breed === 'maki' ||
          p.breed === 'maodie' ||
          p.breed === 'hana' ||
          p.breed === 'mocha' ||
          p.breed === 'coco' ||
          p.breed === 'pico' ||
          p.breed === 'didi' ||
          p.breed === 'yolo' ||
          p.breed === 'momo';
        const baseOverhead = p.bath ? BATH.statusHeight * BREEDS[p.breed].scale : alive ? (isGlbCat ? 118 : 108) : 62;
        const baseTopH = p.groundZ + baseOverhead;
        const fullTopH = p.z + baseOverhead;
        if (baseTopH > maxBaseTopHeight) maxBaseTopHeight = baseTopH;
        if (fullTopH > maxFullTopHeight) maxFullTopHeight = fullTopH;
      }

      // Keep Hana's red dot on screen too (it can run off ahead of every cat)
      for (const p of players) {
        if (p.skillActive !== 'laser-pointer' || p.hp <= 0) continue;
        const dx = THREE.MathUtils.clamp(p.laserDot.x, 0, arena.width);
        const dz = THREE.MathUtils.clamp(p.laserDot.y, 0, arena.height);
        if (dx < rawMinX) rawMinX = dx;
        if (dx > rawMaxX) rawMaxX = dx;
        if (dz < rawMinZ) rawMinZ = dz;
        if (dz > rawMaxZ) rawMaxZ = dz;
      }

      // Apply breathing room around the character group, clamped to the arena's outer edges
      // so cats hugging a wall don't pull the camera outward to frame exterior void.
      const padNorth = pad * 0.92;
      const padSouth = pad * 0.98;
      const fitMinX = Math.max(-SIDE_OUTER_PAD, rawMinX - pad);
      const fitMaxX = Math.min(arena.width + SIDE_OUTER_PAD, rawMaxX + pad);
      const fitMinZ = Math.max(0, rawMinZ - padNorth);
      const fitMaxZ = Math.min(arena.height + southPad, rawMaxZ + padSouth);

      // Center on the padded character box
      const boxCenterX = 0.5 * (fitMinX + fitMaxX);
      const boxCenterZ = 0.5 * (fitMinZ + fitMaxZ);

      // Enforce area_min: view span is at least minFrac of the full arena
      const minCamDist = maxCamDist * minFrac;
      const minSpanX = arena.width * minFrac;
      const minSpanZ = arena.height * minFrac;
      const halfReqX = Math.max(minSpanX, fitMaxX - fitMinX) * 0.5;
      const halfReqZ = Math.max(minSpanZ, fitMaxZ - fitMinZ) * 0.5;

      const baseReqDist = distToFitBoxFrom(
        boxCenterX,
        boxCenterZ,
        boxCenterX - halfReqX,
        boxCenterX + halfReqX,
        boxCenterZ - halfReqZ,
        boxCenterZ + halfReqZ,
        maxBaseTopHeight
      );

      desiredDist = THREE.MathUtils.clamp(
        Math.max(minCamDist, baseReqDist),
        minCamDist,
        maxCamDist
      );

      // Clamp target center into arena-safe pan bounds for desiredDist
      let clamped = clampCenterForDist(boxCenterX, boxCenterZ, desiredDist);

      // Safety pass: verify both the padded floor box and actual jumping head/HP bars
      // fit inside the clamped frustum; widen desiredDist if clamping pushed a cat near an edge.
      const fitAfterClamp = Math.max(
        distToFitBoxFrom(
          clamped.x,
          clamped.z,
          fitMinX,
          fitMaxX,
          fitMinZ,
          fitMaxZ,
          maxBaseTopHeight
        ),
        distToFitBoxFrom(
          clamped.x,
          clamped.z,
          rawMinX - 28,
          rawMaxX + 28,
          rawMinZ - 28,
          rawMaxZ + 28,
          maxFullTopHeight
        )
      );
      if (fitAfterClamp > desiredDist) {
        desiredDist = THREE.MathUtils.clamp(fitAfterClamp, minCamDist, maxCamDist);
        clamped = clampCenterForDist(boxCenterX, boxCenterZ, desiredDist);
      }

      desiredX = clamped.x;
      desiredZ = clamped.z;
    }

    // --- 3. Framerate-independent asymmetric smoothing ---
    if (!this.initialized || dramaticFocus?.direct) {
      this.smoothX = desiredX;
      this.smoothZ = desiredZ;
      this.smoothDist = desiredDist;
      this.zoomInHoldTimer = 0;
      this.initialized = true;
    } else if (dt > 0) {
      const boost = dramaticFocus?.smoothBoost ?? 1;
      const zoomOutRate = Math.max(0.5, config.cameraZoomOutSmooth ?? 7.5) * boost;
      const zoomInRate = Math.max(0.25, config.cameraZoomInSmooth ?? 2.8) * (dramaticFocus ? boost * 1.45 : 1);
      const panRate = Math.max(0.5, config.cameraPanSmooth ?? 5.5) * boost;

      if (desiredDist > this.smoothDist + 3) {
        // Zooming out: fast response + brief hold before allowing zoom-in again
        const aOut = 1 - Math.exp(-zoomOutRate * dt);
        this.smoothDist += (desiredDist - this.smoothDist) * aOut;
        this.zoomInHoldTimer = ZOOM_IN_HOLD_SEC;
      } else if (desiredDist < this.smoothDist - 1.5) {
        // Zooming in: wait out brief hold, then glide in gently
        if (this.zoomInHoldTimer > 0) {
          this.zoomInHoldTimer = Math.max(0, this.zoomInHoldTimer - dt);
        } else {
          const aIn = 1 - Math.exp(-zoomInRate * dt);
          this.smoothDist += (desiredDist - this.smoothDist) * aIn;
        }
      } else {
        this.zoomInHoldTimer = Math.max(0, this.zoomInHoldTimer - dt);
        const aSettle = 1 - Math.exp(-zoomInRate * dt);
        this.smoothDist += (desiredDist - this.smoothDist) * aSettle;
      }

      const aPan = 1 - Math.exp(-panRate * dt);
      this.smoothX += (desiredX - this.smoothX) * aPan;
      this.smoothZ += (desiredZ - this.smoothZ) * aPan;
    }

    // Post-smooth clamp guarantees the viewport never exposes exterior void mid-transition
    this.smoothDist = THREE.MathUtils.clamp(
      this.smoothDist,
      maxCamDist * 0.3,
      maxCamDist
    );
    const safeSmooth = clampCenterForDist(
      this.smoothX,
      this.smoothZ,
      this.smoothDist
    );
    this.smoothX = safeSmooth.x;
    this.smoothZ = safeSmooth.z;

    const camDist = this.smoothDist;
    const zoomRatio = camDist / Math.max(1, maxCamDist);

    // Apply transient camera shake strictly after smoothing, scaled with zoom so
    // screen-pixel shake amplitude stays consistent whether zoomed in or out.
    const worldShakeX = -shakeWorldX * zoomRatio;
    const worldShakeY = shakeWorldY * zoomRatio;

    this.lookTarget.set(
      this.smoothX + worldShakeX,
      centerY + worldShakeY * 0.55,
      this.smoothZ + worldShakeY * 0.7
    );

    this.camera.fov = FOV_DEG;
    this.camera.aspect = aspect;
    this.camera.near = Math.max(40, camDist - 1500);
    this.camera.far = camDist + 1800;
    this.camera.position.set(
      this.lookTarget.x,
      this.lookTarget.y + camDist * sinP,
      this.lookTarget.z + camDist * cosP
    );
    this.camera.lookAt(this.lookTarget);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld(true);

    this.lastState = {
      x: this.smoothX,
      z: this.smoothZ,
      dist: camDist,
      maxDist: maxCamDist,
      zoomRatio,
      targetX: desiredX,
      targetZ: desiredZ,
      targetDist: desiredDist,
    };

    return view;
  }

  public getView(): View | null {
    return this.currentView;
  }

  public getDebugState(): CameraRigDebugState {
    return this.lastState;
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
