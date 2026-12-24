/**
 * Loads the generated audio files listed in public/audio/index.json, evens out their
 * loudness, and picks a random variation of a sound (never the same one twice in a row).
 */

import { isPhone } from '../device';

export interface LoadedClip {
  buffer: AudioBuffer;
  /** Gain that brings this clip to the library's common level */
  gain: number;
}

/** Decoded sound is 10-20x the size of its file. A phone's speakers play one channel anyway, at half the memory. */
function toMono(ctx: BaseAudioContext, stereo: AudioBuffer): AudioBuffer {
  if (stereo.numberOfChannels < 2) return stereo;
  const mono = ctx.createBuffer(1, stereo.length, stereo.sampleRate);
  const out = mono.getChannelData(0);
  const left = stereo.getChannelData(0);
  const right = stereo.getChannelData(1);
  for (let i = 0; i < out.length; i++) out[i] = (left[i] + right[i]) / 2;
  return mono;
}

type Index = Record<string, string[]>;

const BASE = `${import.meta.env.BASE_URL}audio/`;

/** Clips are measured on load: short effects by peak, long loops (music/ambience) by RMS */
const TARGET_PEAK = 0.8;
const TARGET_RMS = 0.12;
/** Ambience beds sit gently under BGM instead of being boosted to full music loudness */
const AMBIENCE_TARGET_RMS = 0.025;

function measureGain(buffer: AudioBuffer, byRms: boolean, targetRms = TARGET_RMS): number {
  let peak = 0;
  let sumSq = 0;
  let count = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    // Every 4th sample is plenty for a level estimate
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.abs(data[i]);
      if (v > peak) peak = v;
      sumSq += v * v;
      count++;
    }
  }
  if (peak < 1e-4) return 1;
  const peakGain = TARGET_PEAK / peak;
  if (!byRms) return Math.min(peakGain, 30);
  const rms = Math.sqrt(sumSq / Math.max(1, count));
  // Never boost music/ambience so far that it clips
  return Math.min(targetRms / Math.max(rms, 1e-4), 0.98 / peak, 30);
}

export class AudioLibrary {
  private index: Index = {};
  private clips = new Map<string, LoadedClip[]>();
  private loading = new Map<string, Promise<LoadedClip[]>>();
  private lastPick = new Map<string, number>();
  public ready: Promise<void>;
  /** True once index.json has been fetched (or failed) */
  public isReady = false;

  constructor(private ctx: AudioContext) {
    this.ready = fetch(`${BASE}index.json`)
      .then((r) => (r.ok ? (r.json() as Promise<Index>) : {}))
      .then((idx) => {
        this.index = idx;
      })
      .catch(() => {
        this.index = {};
      })
      .finally(() => {
        this.isReady = true;
      });
  }

  has(key: string): boolean {
    return key in this.index;
  }

  keys(prefix: string): string[] {
    return Object.keys(this.index).filter((k) => k.startsWith(prefix));
  }

  /** Start fetching + decoding every variation of a sound (safe to call repeatedly). */
  load(key: string): Promise<LoadedClip[]> {
    const existing = this.loading.get(key);
    if (existing) return existing;
    const isAmbience = key.includes('/ambience/');
    const byRms = key.startsWith('music/') || isAmbience;
    const targetRms = isAmbience ? AMBIENCE_TARGET_RMS : TARGET_RMS;
    // Wait for the index so a load requested early doesn't resolve to nothing
    const p = this.ready
      .then(() =>
        Promise.all(
          (this.index[key] ?? []).map(async (file) => {
            const res = await fetch(BASE + file);
            if (!res.ok) throw new Error(`HTTP ${res.status} for ${file}`);
            const decoded = await this.ctx.decodeAudioData(await res.arrayBuffer());
            const buffer = isPhone() ? toMono(this.ctx, decoded) : decoded;
            return { buffer, gain: measureGain(buffer, byRms, targetRms) };
          })
        )
      )
      .then((clips) => {
        // Not if it was forgotten while loading
        if (this.loading.get(key) === p) this.clips.set(key, clips);
        return clips;
      })
      .catch((err) => {
        console.warn(`[audio] failed to load ${key}`, err);
        if (this.loading.get(key) === p) this.loading.delete(key);
        return [];
      });
    this.loading.set(key, p);
    return p;
  }

  /** Lets go of loops that are no longer wanted: a map's music is 20 MB decoded, too much to keep for every map seen. */
  forgetLoops(prefix: string, keep: string[]): void {
    for (const key of this.loading.keys()) {
      if (!key.startsWith(prefix) || key.startsWith('music/stinger-') || keep.includes(key)) continue;
      this.loading.delete(key);
      this.clips.delete(key);
    }
  }

  /** A random loaded variation, avoiding the one played last time. Null if not loaded yet. */
  pick(key: string): LoadedClip | null {
    const clips = this.clips.get(key);
    if (!clips || clips.length === 0) return null;
    if (clips.length === 1) return clips[0];
    const last = this.lastPick.get(key);
    let i: number;
    if (last === undefined) {
      i = Math.floor(Math.random() * clips.length);
    } else {
      i = Math.floor(Math.random() * (clips.length - 1));
      if (i >= last) i++;
    }
    this.lastPick.set(key, i);
    return clips[i];
  }

  /** First (or only) variation, for music/ambience tracks */
  first(key: string): LoadedClip | null {
    return this.clips.get(key)?.[0] ?? null;
  }
}
