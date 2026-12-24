import type { FloorMarkerSpot } from './floorMarker3d';
import type { GameEngine } from '../engine';
import type { PlayerId } from '../types';
import { isPhone } from '../device';
import { readStorage, writeStorage } from '../storage';

/** `phone` is what phones get, never offered on the big screen. */
export type QualityPreset = 'low' | 'med' | 'high' | 'phone';

export interface QualitySpec {
  id: QualityPreset;
  label: string;
  shells: number;
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Glow that skills and revives cast on their surroundings. Its lamps cost time even while they are off. */
  effectLights: boolean;
  /** Glass bends what is behind it. */
  refraction: boolean;
  postFx: boolean;
  msaaSamples: number;
  /** Sharpness of names, health bars and comic words when the whole room is in view. */
  overlayDpr: number;
  /** Draws the room's props together per material (they then get no shadows), and see-through surfaces in one pass. */
  fewerDraws: boolean;
}

export const QUALITY_ORDER: QualityPreset[] = ['low', 'med', 'high'];

export const QUALITY_SPECS: Record<QualityPreset, QualitySpec> = {
  phone: {
    id: 'phone',
    label: 'Phone',
    shells: 6,
    maxDpr: 1.5,
    shadows: false,
    shadowMapSize: 512,
    effectLights: false,
    refraction: false,
    postFx: false,
    msaaSamples: 0,
    overlayDpr: 1.5,
    fewerDraws: true,
  },
  low: {
    id: 'low',
    label: 'Low',
    shells: 8,
    maxDpr: 1.0,
    shadows: false,
    shadowMapSize: 512,
    effectLights: true,
    refraction: true,
    postFx: false,
    msaaSamples: 0,
    overlayDpr: 2,
    fewerDraws: false,
  },
  med: {
    id: 'med',
    label: 'Med',
    shells: 16,
    maxDpr: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    effectLights: true,
    refraction: true,
    postFx: false,
    msaaSamples: 4,
    overlayDpr: 2,
    fewerDraws: false,
  },
  high: {
    id: 'high',
    label: 'High',
    shells: 24,
    maxDpr: 2.0,
    shadows: true,
    shadowMapSize: 2048,
    effectLights: true,
    refraction: true,
    postFx: true,
    msaaSamples: 4,
    overlayDpr: 2,
    fewerDraws: false,
  },
};

const R3D_QUALITY_KEY = 'kitty_brawl_r3d_quality_v1';
const GROUND_FUR_KEY = 'kitty_brawl_ground_fur_seconds_v1';
export const MAX_GROUND_FUR_SECONDS = 15;
export const GROUND_FUR_FADE_SECONDS = 2;

function clampGroundFurSeconds(seconds: number): number {
  return Number.isFinite(seconds) ? Math.max(0, Math.min(MAX_GROUND_FUR_SECONDS, Math.round(seconds))) : 5;
}

export let groundFurSeconds = clampGroundFurSeconds(Number(readStorage(GROUND_FUR_KEY) ?? 5));

export function setGroundFurSeconds(seconds: number): void {
  groundFurSeconds = clampGroundFurSeconds(seconds);
  writeStorage(GROUND_FUR_KEY, String(groundFurSeconds));
}

export function loadRender3DQuality(): QualityPreset {
  try {
    const params = new URLSearchParams(window.location.search);
    const qParam = params.get('q3d')?.trim().toLowerCase();
    if (qParam === 'low' || qParam === 'med' || qParam === 'high') {
      saveRender3DQuality(qParam);
      return qParam;
    }
    if (isPhone()) return 'phone';
    const saved = readStorage(R3D_QUALITY_KEY);
    if (saved === 'low' || saved === 'med' || saved === 'high') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'med';
}

export function saveRender3DQuality(quality: QualityPreset): void {
  writeStorage(R3D_QUALITY_KEY, quality);
}

export interface Render3DStats {
  fps: number;
  frameTimeMs: number;
  quality: QualityPreset;
  shells: number;
  drawCalls: number;
  pixelRatio: number;
  active: boolean;
}

export type SceneState = 'loading' | 'ready' | 'failed';

export interface Renderer3DOptions {
  /** Keeps the camera close on this player instead of framing the whole arena (phone game view). */
  followPlayer?: () => PlayerId | null;
}

export interface IRenderer3D {
  prepareScene(engine: GameEngine): SceneState;
  setVisible(visible: boolean): void;
  setTelemetryVisible(visible: boolean): void;
  setQuality(quality: QualityPreset): void;
  getQuality(): QualityPreset;
  /** Lowers (or restores) the 3D resolution below the preset's limit. */
  setMaxPixelRatio(ratio: number): void;
  syncFromEngine(engine: GameEngine): void;
  render(engine: GameEngine): SceneState;
  /** How much of the current map and cats is loaded while `render` returns 'loading', 0..1. */
  readonly loadProgress: number;
  getStats(): Render3DStats;
  projectTestPoint(x: number, y: number, z: number): { x: number; y: number } | null;
  /** Gold ring on the floor that shows where to go; null takes it away. */
  setFloorMarker(spot: FloorMarkerSpot | null): void;
  dispose(): void;
}
