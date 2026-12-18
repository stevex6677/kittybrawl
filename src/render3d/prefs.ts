import type { GameEngine } from '../engine';
import { readStorage, writeStorage } from '../storage';

export type QualityPreset = 'low' | 'med' | 'high';

export interface QualitySpec {
  id: QualityPreset;
  label: string;
  shells: number;
  maxDpr: number;
  shadows: boolean;
  shadowMapSize: number;
  postFx: boolean;
  msaaSamples: number;
}

export const QUALITY_ORDER: QualityPreset[] = ['low', 'med', 'high'];

export const QUALITY_SPECS: Record<QualityPreset, QualitySpec> = {
  low: {
    id: 'low',
    label: 'Low',
    shells: 8,
    maxDpr: 1.0,
    shadows: false,
    shadowMapSize: 512,
    postFx: false,
    msaaSamples: 0,
  },
  med: {
    id: 'med',
    label: 'Med',
    shells: 16,
    maxDpr: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    postFx: false,
    msaaSamples: 4,
  },
  high: {
    id: 'high',
    label: 'High',
    shells: 24,
    maxDpr: 2.0,
    shadows: true,
    shadowMapSize: 2048,
    postFx: true,
    msaaSamples: 4,
  },
};

const R3D_QUALITY_KEY = 'kitty_brawl_r3d_quality_v1';

export function loadRender3DQuality(): QualityPreset {
  try {
    const params = new URLSearchParams(window.location.search);
    const qParam = params.get('q3d')?.trim().toLowerCase();
    if (qParam === 'low' || qParam === 'med' || qParam === 'high') {
      saveRender3DQuality(qParam);
      return qParam;
    }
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

export interface IRenderer3D {
  prepareScene(engine: GameEngine): SceneState;
  setVisible(visible: boolean): void;
  setTelemetryVisible(visible: boolean): void;
  setQuality(quality: QualityPreset): void;
  getQuality(): QualityPreset;
  syncFromEngine(engine: GameEngine): void;
  render(engine: GameEngine): SceneState;
  getStats(): Render3DStats;
  projectTestPoint(x: number, y: number, z: number): { x: number; y: number } | null;
  dispose(): void;
}
