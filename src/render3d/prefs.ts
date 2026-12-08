import type { GameEngine } from '../engine';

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

export const SUPPORTED_3D_ARENA_ID = 'courtyard';

const R3D_ENABLED_KEY = 'body_brawl_r3d_enabled_v1';
const R3D_QUALITY_KEY = 'body_brawl_r3d_quality_v1';

export function is3DSupportedArena(arenaId: string): boolean {
  return arenaId === SUPPORTED_3D_ARENA_ID;
}

export function loadRender3DEnabled(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    const param = params.get('r3d');
    if (param !== null) {
      const normalized = param.trim().toLowerCase();
      const enabled = normalized === '1' || normalized === 'true' || normalized === 'yes';
      saveRender3DEnabled(enabled);
      return enabled;
    }
    return localStorage.getItem(R3D_ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveRender3DEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(R3D_ENABLED_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

export function loadRender3DQuality(): QualityPreset {
  try {
    const params = new URLSearchParams(window.location.search);
    const qParam = params.get('q3d')?.trim().toLowerCase();
    if (qParam === 'low' || qParam === 'med' || qParam === 'high') {
      saveRender3DQuality(qParam);
      return qParam;
    }
    const saved = localStorage.getItem(R3D_QUALITY_KEY);
    if (saved === 'low' || saved === 'med' || saved === 'high') {
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return 'med';
}

export function saveRender3DQuality(quality: QualityPreset): void {
  try {
    localStorage.setItem(R3D_QUALITY_KEY, quality);
  } catch {
    // Ignore storage errors
  }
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

export interface IRenderer3D {
  render(engine: GameEngine): void;
  setQuality(quality: QualityPreset): void;
  getQuality(): QualityPreset;
  getStats(): Render3DStats;
  setVisible(visible: boolean): void;
  syncFromEngine(engine: GameEngine): void;
  projectTestPoint?(x: number, y: number, z: number): { x: number; y: number } | null;
  dispose(): void;
}
