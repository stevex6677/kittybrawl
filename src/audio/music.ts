/**
 * Looping music/ambience playback.
 *
 * The generated tracks don't loop perfectly, so each loop iteration is a separate source
 * that overlaps the previous one by LOOP_XFADE seconds with a crossfade.
 *
 * A "layered" loop plays a normal and an intense version of the same-length track in sync;
 * `setIntensity` crossfades between them without either track restarting.
 */
import { LoadedClip } from './library';

const LOOP_XFADE = 2;
/** Schedule the next iteration this far ahead of time */
const LOOKAHEAD = 1.5;

interface Voice {
  src: AudioBufferSourceNode;
  gain: GainNode;
  end: number;
}

/** One looping buffer with crossfaded iterations. */
class LoopLane {
  readonly out: GainNode;
  private voices: Voice[] = [];
  private timer: number | null = null;
  private stopped = false;

  constructor(
    private ctx: AudioContext,
    private clip: LoadedClip,
    dest: AudioNode,
    level: number
  ) {
    this.out = ctx.createGain();
    this.out.gain.value = level;
    this.out.connect(dest);
  }

  start(when: number, fadeIn: number): void {
    this.iterate(when, fadeIn);
  }

  private iterate(when: number, fadeIn: number): void {
    if (this.stopped) return;
    const now = this.ctx.currentTime;
    // Guard against tab-backgrounding / OS sleep where `when` falls behind currentTime
    const startAt = when < now ? now + 0.02 : when;
    const { buffer, gain: clipGain } = this.clip;
    const dur = buffer.duration;
    const xfade = Math.min(LOOP_XFADE, dur / 4);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startAt);
    g.gain.linearRampToValueAtTime(clipGain, startAt + Math.max(0.01, fadeIn));
    const end = startAt + dur;
    g.gain.setValueAtTime(clipGain, end - xfade);
    g.gain.linearRampToValueAtTime(0.0001, end);
    src.connect(g);
    g.connect(this.out);
    src.start(startAt);
    src.stop(end + 0.05);
    const voice: Voice = { src, gain: g, end };
    this.voices.push(voice);
    src.onended = () => {
      this.voices = this.voices.filter((v) => v !== voice);
      try {
        g.disconnect();
      } catch {
        /* already disconnected */
      }
    };
    const next = end - xfade;
    const delayMs = Math.max(50, (next - this.ctx.currentTime - LOOKAHEAD) * 1000);
    this.timer = window.setTimeout(() => this.iterate(next, xfade), delayMs);
  }

  setLevel(level: number, seconds: number): void {
    const now = this.ctx.currentTime;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setValueAtTime(this.out.gain.value, now);
    if (seconds <= 0.005) {
      this.out.gain.setValueAtTime(level, now);
    } else {
      this.out.gain.linearRampToValueAtTime(level, now + seconds);
    }
  }

  stop(fadeOut: number): void {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer !== null) {
      window.clearTimeout(this.timer);
      this.timer = null;
    }
    const fade = Math.max(0.02, fadeOut);
    this.setLevel(0, fade);
    const stopAt = this.ctx.currentTime + fade + 0.05;
    for (const v of this.voices) {
      try {
        v.src.stop(stopAt);
      } catch {
        /* already stopped */
      }
    }
    window.setTimeout(() => {
      try {
        this.out.disconnect();
      } catch {
        /* already disconnected */
      }
    }, (fade + 0.2) * 1000);
  }
}

/** A looping track, optionally with an intense layer that can be crossfaded in. */
export class MusicLoop {
  private base: LoopLane;
  private intense: LoopLane | null = null;
  private intensity = 0;

  constructor(
    ctx: AudioContext,
    readonly key: string,
    baseClip: LoadedClip,
    intenseClip: LoadedClip | null,
    dest: AudioNode,
    fadeIn: number
  ) {
    const when = ctx.currentTime + 0.05;
    this.base = new LoopLane(ctx, baseClip, dest, 1);
    this.base.start(when, fadeIn);
    // Only layer tracks of matching length, so the loops stay in sync
    if (intenseClip && Math.abs(intenseClip.buffer.duration - baseClip.buffer.duration) < 0.25) {
      this.intense = new LoopLane(ctx, intenseClip, dest, 0);
      this.intense.start(when, fadeIn);
    }
  }

  /** 0 = normal, 1 = intense */
  setIntensity(value: number, seconds = 1.5): void {
    if (!this.intense || value === this.intensity) return;
    this.intensity = value;
    this.base.setLevel(1 - value, seconds);
    this.intense.setLevel(value, seconds);
  }

  stop(fadeOut: number): void {
    this.base.stop(fadeOut);
    this.intense?.stop(fadeOut);
  }
}
