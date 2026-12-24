/**
 * Game audio: turns engine events into sounds, and runs music + ambience.
 *
 * Signal flow:  clip -> clip gain -> stereo pan -> group (sfx / voice / ui / ambience / music)
 *               -> master -> limiter -> speakers
 *
 * Design notes live in docs/audio-design.md. Any sound whose files are missing or still
 * loading falls back to a code-made sound from ./synth, so the game is never silent.
 */
import type { GameEngine, HitCause, SoundEvent, SoundHooks } from '../engine';
import type { CatBuffKind, KitchenKind, PlayerId, PushablePropKind } from '../types';
import { AudioLibrary } from './library';
import { MusicLoop } from './music';
import { synth } from './synth';
import { isPhone } from '../device';
import { readStorageJson, writeStorageJson } from '../storage';
import { isReplayModeUrl } from '../ui/replaySource';

export type AudioGroup = 'music' | 'sfx' | 'voice' | 'ambience' | 'ui';

export interface AudioVolumes {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  ambience: number;
  ui: number;
}

const VOLUMES_STORAGE_KEY = 'kitty_brawl_audio_volumes_v1';
const DEFAULT_VOLUMES: AudioVolumes = { master: 0.9, music: 0.55, sfx: 0.8, voice: 0.85, ambience: 0.3, ui: 0.6 };

/** Per-arena floor surface, music track and ambience loop */
const ARENA_AUDIO: Record<string, { surface: string; music: string; ambience: string }> = {
  'living-room': { surface: 'carpet', music: 'living-room', ambience: 'living-room' },
  bathroom: { surface: 'wet-tile', music: 'bathroom', ambience: 'bathroom' },
  kitchen: { surface: 'tile', music: 'kitchen', ambience: 'kitchen' },
  playground: { surface: 'carpet', music: 'playground', ambience: 'playground' },
  bedroom: { surface: 'wood', music: 'bedroom', ambience: 'bedroom' },
  backyard: { surface: 'grass', music: 'backyard', ambience: 'backyard' },
  'snow-backyard': { surface: 'snow', music: 'snow-backyard', ambience: 'snow-backyard' },
  waterpark: { surface: 'planks', music: 'waterpark', ambience: 'waterpark' },
  whirlpool: { surface: 'planks', music: 'waterpark', ambience: 'waterpark' },
  treehouse: { surface: 'planks', music: 'treehouse', ambience: 'treehouse' },
};
const FALLBACK_MUSIC = 'living-room';

/** Cats without their own voice files borrow this one at a different pitch */
const VOICE_FALLBACK_BREED = 'american-shorthair';
const BREED_PITCH: Record<string, number> = {
  milky: 1.05,
  maki: 0.96,
  maodie: 0.92,
  hana: 1.1,
  mocha: 0.84,
  coco: 1.16,
  pico: 0.94,
  didi: 1.22,
  yolo: 0.98,
  momo: 1,
};

/** HP fraction below which the battle music switches to its intense version */
const LOW_HP_FRAC = 0.3;

interface PlayOptions {
  group?: AudioGroup;
  /** 0..1 across the arena; omitted = centre */
  x?: number;
  volume?: number;
  /** Base playback rate (pitch) */
  rate?: number;
  /** Random ± rate variation, default 0.05 */
  jitter?: number;
  delay?: number;
}

/** Replays have no results screen, so the 19 MB of decoded results music would be loaded for nothing. */
const inReplayMode = (): boolean => isReplayModeUrl(new URL(window.location.href));

export class SoundEffects implements SoundHooks {
  private ctx: AudioContext | null = null;
  private lib: AudioLibrary | null = null;
  private master!: GainNode;
  private groups = {} as Record<AudioGroup, GainNode>;
  /** Extra music gain used to dip the music under big moments */
  private musicDuck!: GainNode;
  private volumes: AudioVolumes;
  private _muted = false;
  private unlocked = false;

  private active = new Map<string, AudioBufferSourceNode[]>();
  private voiceCooldown = new Map<string, number>();
  private sfxCooldown = new Map<string, number>();

  private activeStingers: { src: AudioBufferSourceNode; gain: GainNode }[] = [];
  private stingerTimers: number[] = [];

  private music: MusicLoop | null = null;
  private musicWanted: string | null = null;
  private musicGen = 0;
  private musicHoldUntil = 0;
  private resultsMusicActive = false;
  private musicLoadingCount = 0;
  private musicIdleWaiters: (() => void)[] = [];
  private lastFailedMusic: string | null = null;
  private musicRetryAt = 0;
  private ambience: MusicLoop | null = null;
  private ambienceWanted: string | null = null;
  private ambienceGen = 0;
  private arenaId = '';
  private roundLive = false;

  constructor() {
    this.volumes = this.loadVolumes();
    // Browsers only allow audio after a user gesture; listen broadly (including click/touchend/
    // mousedown for Safari/WebKit) so the first interaction reliably starts Web Audio.
    const onGesture = () => this.unlock();
    for (const ev of ['pointerdown', 'mousedown', 'click', 'keydown', 'touchstart', 'touchend']) {
      window.addEventListener(ev, onGesture, { capture: true });
    }
    // Interface click on any button, plus crisp toggle feedback on checkboxes
    document.addEventListener(
      'click',
      (e) => {
        if ((e.target as HTMLElement | null)?.closest?.('button')) this.uiClick();
      },
      { capture: true }
    );
    document.addEventListener(
      'change',
      (e) => {
        const el = e.target as HTMLInputElement | null;
        if (el?.tagName === 'INPUT' && el.type === 'checkbox') this.uiToggle(el.checked);
      },
      { capture: true }
    );
  }

  // ---------------------------------------------------------------------------
  // Setup, volumes & mute
  // ---------------------------------------------------------------------------

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (!this.unlocked) return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    const ctx = new AudioCtx();
    this.ctx = ctx;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    limiter.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.connect(limiter);
    for (const g of ['music', 'sfx', 'voice', 'ambience', 'ui'] as AudioGroup[]) {
      const node = ctx.createGain();
      node.connect(this.master);
      this.groups[g] = node;
    }
    // BGM loops route through musicDuck -> groups.music, while stingers connect straight to
    // groups.music so ducking lowers the looping BGM underneath stingers without ducking stingers.
    this.musicDuck = ctx.createGain();
    this.musicDuck.connect(this.groups.music);
    this.applyVolumes();

    const lib = new AudioLibrary(ctx);
    this.lib = lib;
    // Let update() / switchMusic() grab the network & decoder for the active BGM first,
    // then background-preload short SFX/voices in small batches so BGM never waits behind ~195 files.
    void lib.ready.then(() => {
      window.setTimeout(() => void this.preloadShortClips(lib), 50);
    });
    return ctx;
  }

  private beginMusicLoad(): void {
    this.musicLoadingCount++;
  }

  private endMusicLoad(): void {
    this.musicLoadingCount = Math.max(0, this.musicLoadingCount - 1);
    if (this.musicLoadingCount === 0 && this.musicIdleWaiters.length > 0) {
      const waiters = this.musicIdleWaiters;
      this.musicIdleWaiters = [];
      for (const resolve of waiters) resolve();
    }
  }

  private waitForMusicIdle(): Promise<void> {
    if (this.musicLoadingCount === 0) return Promise.resolve();
    return new Promise((resolve) => this.musicIdleWaiters.push(resolve));
  }

  private async preloadShortClips(lib: AudioLibrary): Promise<void> {
    const keys = [
      ...lib.keys('music/stinger-'),
      ...(lib.has('music/victory') && !inReplayMode() ? ['music/victory'] : []),
      ...lib.keys('sfx/').filter((k) => !k.startsWith('sfx/ambience/')),
      ...lib.keys('cats/'),
    ];
    let cursor = 0;
    const workers = Array.from({ length: 4 }, async () => {
      while (cursor < keys.length) {
        await this.waitForMusicIdle();
        if (this.lib !== lib) return;
        const key = keys[cursor++];
        if (key) await lib.load(key);
      }
    });
    await Promise.all(workers);
  }

  private loadVolumes(): AudioVolumes {
    const saved = readStorageJson(VOLUMES_STORAGE_KEY);
    if (saved && typeof saved === 'object') {
      return { ...DEFAULT_VOLUMES, ...(saved as Partial<AudioVolumes>) };
    }
    return { ...DEFAULT_VOLUMES };
  }

  private applyVolumes(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this._muted ? 0 : this.volumes.master, now, 0.02);
    for (const g of Object.keys(this.groups) as AudioGroup[]) {
      this.groups[g].gain.setTargetAtTime(this.volumes[g], now, 0.02);
    }
  }

  getVolumes(): AudioVolumes {
    return { ...this.volumes };
  }

  setVolume(group: keyof AudioVolumes, value: number): void {
    this.volumes[group] = Math.min(1, Math.max(0, value));
    writeStorageJson(VOLUMES_STORAGE_KEY, this.volumes);
    this.applyVolumes();
  }

  get muted(): boolean {
    return this._muted;
  }

  set muted(value: boolean) {
    this._muted = value;
    this.applyVolumes();
  }

  // ---------------------------------------------------------------------------
  // Core playback
  // ---------------------------------------------------------------------------

  /** Play a random variation of `key`. Returns false if it isn't loaded (caller may fall back). */
  private play(key: string, opts: PlayOptions = {}): boolean {
    const ctx = this.ctx;
    const clip = this.lib?.pick(key);
    if (!ctx || !clip || this._muted) return !!clip;
    const when = ctx.currentTime + (opts.delay ?? 0);

    const src = ctx.createBufferSource();
    src.buffer = clip.buffer;
    const jitter = opts.jitter ?? 0.05;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (Math.random() * 2 - 1) * jitter);

    const gain = ctx.createGain();
    gain.gain.value = clip.gain * (opts.volume ?? 1);
    src.connect(gain);
    let tail: AudioNode = gain;
    if (opts.x !== undefined) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.7, Math.min(0.7, (opts.x - 0.5) * 1.4));
      gain.connect(pan);
      tail = pan;
    }
    tail.connect(this.groups[opts.group ?? 'sfx']);

    // At most 3 copies of one sound at once: a new copy replaces the oldest
    const list = this.active.get(key) ?? [];
    if (list.length >= 3) {
      try {
        list.shift()?.stop();
      } catch {
        /* already ended */
      }
    }
    list.push(src);
    this.active.set(key, list);
    src.onended = () => {
      const l = this.active.get(key);
      if (l) this.active.set(key, l.filter((s) => s !== src));
      tail.disconnect();
    };
    src.start(when);
    return true;
  }

  /** Play a sample, or run the code-made fallback (with stereo panning & volume) if unavailable. */
  private playOr(key: string, opts: PlayOptions, fallback: (ctx: AudioContext, out: AudioNode) => void): void {
    if (this.play(key, opts)) return;
    this.playSynth(opts, fallback);
  }

  /** Run a synthesized SFX with stereo panning & volume routing. */
  private playSynth(opts: PlayOptions, fn: (ctx: AudioContext, out: AudioNode) => void): void {
    const ctx = this.ctx;
    if (!ctx || this._muted) return;
    const dest = this.groups[opts.group ?? 'sfx'];
    const vol = opts.volume ?? 1;
    if (opts.x === undefined && vol === 1) {
      fn(ctx, dest);
      return;
    }
    const gain = ctx.createGain();
    gain.gain.value = vol;
    let tail: AudioNode = gain;
    if (opts.x !== undefined) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.7, Math.min(0.7, (opts.x - 0.5) * 1.4));
      gain.connect(pan);
      tail = pan;
    }
    tail.connect(dest);
    fn(ctx, gain);
    window.setTimeout(() => {
      try {
        tail.disconnect();
      } catch {
        /* already disconnected */
      }
    }, 3500);
  }

  /** Simple per-key cooldown gate for continuous arena cues */
  private allowCooldown(key: string, seconds: number): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    if ((this.sfxCooldown.get(key) ?? 0) > now) return false;
    this.sfxCooldown.set(key, now + seconds);
    return true;
  }

  /** Cancel any playing or queued music stingers so they never stack across state transitions. */
  private cancelStingers(fade = false): void {
    for (const id of this.stingerTimers) window.clearTimeout(id);
    this.stingerTimers = [];
    const ctx = this.ctx;
    const list = this.activeStingers;
    this.activeStingers = [];
    if (!ctx) return;
    const now = ctx.currentTime;
    const fadeSec = fade ? 0.22 : 0.03;
    for (const entry of list) {
      try {
        entry.gain.gain.cancelScheduledValues(now);
        entry.gain.gain.setValueAtTime(entry.gain.gain.value, now);
        entry.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);
        entry.src.stop(now + fadeSec + 0.02);
      } catch {
        /* already stopped */
      }
    }
  }

  /** Play a tracked music stinger directly into groups.music (bypassing musicDuck) and duck BGM. */
  private playStingerClip(key: string, delay = 0, duckDb = 0): number {
    const ctx = this.ctx;
    const clip = this.lib?.pick(key);
    if (!ctx || !clip || this._muted) return 0;
    const when = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = clip.buffer;
    const gain = ctx.createGain();
    gain.gain.value = clip.gain;
    src.connect(gain);
    gain.connect(this.groups.music);
    const entry = { src, gain };
    this.activeStingers.push(entry);
    src.onended = () => {
      this.activeStingers = this.activeStingers.filter((e) => e !== entry);
      try {
        gain.disconnect();
      } catch {
        /* already disconnected */
      }
    };
    src.start(when);
    if (duckDb > 0) this.duck(duckDb, Math.min(clip.buffer.duration + delay, 5));
    return clip.buffer.duration;
  }

  /** Briefly lower the music under a big moment */
  private duck(amountDb: number, holdSeconds: number): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const g = this.musicDuck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(Math.pow(10, -amountDb / 20), now + 0.04);
    g.setValueAtTime(Math.pow(10, -amountDb / 20), now + holdSeconds);
    g.linearRampToValueAtTime(1, now + holdSeconds + 0.4);
  }

  /** A cat vocalisation, with a per-cat cooldown so voices don't pile up */
  private catVoice(ev: SoundEvent, type: 'hiss' | 'hurt' | 'ko' | 'win', cooldown: number, delay = 0): void {
    if (!this.ctx || ev.playerId === undefined) return;
    const breed = ev.breed ?? VOICE_FALLBACK_BREED;
    const cdKey = `${ev.playerId}`;
    const now = this.ctx.currentTime;
    // KO and win always play; hiss/hurt respect the cooldown
    if (type === 'hiss' || type === 'hurt') {
      if ((this.voiceCooldown.get(cdKey) ?? 0) > now) return;
    }
    this.voiceCooldown.set(cdKey, now + delay + cooldown);

    const own = `cats/${breed}/${type}`;
    const hasOwn = this.lib?.has(own);
    const key = hasOwn ? own : `cats/${VOICE_FALLBACK_BREED}/${type}`;
    const rate = hasOwn ? 1 : BREED_PITCH[breed] ?? 1;
    this.play(key, { group: 'voice', x: ev.x, rate, jitter: 0.03, delay });
  }

  private surface(): string {
    const s = ARENA_AUDIO[this.arenaId]?.surface ?? 'carpet';
    if (this.lib?.isReady && !this.lib.has(`sfx/steps/${s}`)) return 'carpet';
    return s;
  }

  /** Unlock / resume Web Audio (called on DOM user gestures and gamepad/phone navigation). */
  unlock(): void {
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (ctx && ctx.state !== 'running') {
      void ctx.resume().catch(() => {
        /* Browser autoplay policy still requires a click or key press */
      });
    }
  }

  /**
   * iPhones silence web pages while the ring switch is off, unless the page says it plays media.
   * That also pauses the player's own music, so only ask for it while there is sound to hear.
   */
  setMediaPlayback(on: boolean): void {
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = on ? 'playback' : 'auto';
  }

  /** The phone is locked or another app is in front: let go of its sound output until the page is back. */
  sleep(asleep: boolean): void {
    if (!this.ctx) return;
    if (asleep) void this.ctx.suspend().catch(() => {});
    else this.unlock();
  }

  /** True once Web Audio is actually running (not blocked or suspended by autoplay policy). */
  isUnlocked(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  /** Enter or leave the dedicated looping victory results BGM on the Match Results screen. */
  setResultsMusic(active: boolean): void {
    this.resultsMusicActive = active;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (active) {
      this.musicHoldUntil = 0;
      this.cancelStingers(true);
      if (this.lib?.has('music/victory')) {
        this.switchMusic('victory', 0.2, 0.18);
      } else {
        this.playStinger('match-win');
      }
    }
  }

  /** Warm up victory results BGM in memory so it launches with zero delay on match end. */
  preloadVictoryMusic(): void {
    if (inReplayMode() || !this.lib?.isReady || !this.lib.has('music/victory')) return;
    void this.lib.load('music/victory');
  }

  /** Front-end jingles (title confirm, match victory). */
  playStinger(kind: 'match-win' | 'round-start'): void {
    const ctx = this.ensureContext();
    if (!ctx || this._muted) return;
    this.cancelStingers(true);
    if (kind === 'match-win') {
      // Stop any running BGM and hold menu music until the victory fanfare nearly finishes
      this.switchMusic(null);
      const dur = this.playStingerClip('music/stinger-match-win', 0, 0);
      if (dur > 0) {
        this.musicHoldUntil = ctx.currentTime + Math.max(1.5, dur - 1.2);
      } else {
        synth.jingle(ctx, this.groups.music);
        this.musicHoldUntil = ctx.currentTime + 1.2;
      }
      return;
    }
    const dur = this.playStingerClip(`music/stinger-${kind}`, 0, 6);
    if (dur === 0) {
      // Title screen first-click happens before index.json finishes fetching; play a crisp chime
      synth.uiConfirm(ctx, this.groups.ui);
    }
  }

  private uiClick(): void {
    const ctx = this.ensureContext();
    if (ctx && !this._muted) synth.click(ctx, this.groups.ui);
  }

  private uiToggle(on: boolean): void {
    const ctx = this.ensureContext();
    if (ctx && !this._muted) synth.uiToggle(ctx, this.groups.ui, on);
  }

  // ---------------------------------------------------------------------------
  // Engine events (SoundHooks)
  // ---------------------------------------------------------------------------

  public onMoveTap = (freqRatio: number, ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      `sfx/steps/${this.surface()}`,
      { x: ev.x, volume: 0.35 + 0.35 * freqRatio, rate: 0.95 + freqRatio * 0.15, jitter: 0.08 },
      (c, o) => synth.step(c, o, freqRatio)
    );
  };

  public onBrake = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    const key = this.surface() === 'snow' ? 'sfx/movement/skid-snow' : 'sfx/movement/skid';
    this.playOr(key, { x: ev.x, volume: 0.45 }, synth.brake);
  };

  public onDash = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/movement/dash', { x: ev.x, volume: 0.65 }, synth.dash);
  };

  public onJump = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/movement/jump', { x: ev.x, volume: 0.6 }, synth.jump);
  };

  public onLand = (ev: SoundEvent, onFurniture: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      `sfx/steps/${onFurniture ? 'wood' : this.surface()}`,
      { x: ev.x, volume: onFurniture ? 0.62 : 0.52, rate: onFurniture ? 0.88 : 0.82, jitter: 0.06 },
      (c, o) => synth.land(c, o, onFurniture)
    );
  };

  public onMelee = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/swipe', { x: ev.x, volume: 0.8 }, synth.swipe);
    this.catVoice(ev, 'hiss', 1.4);
  };

  public onMeleeClash = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/clash', { x: ev.x, volume: 0.85 }, synth.clash);
    this.play('sfx/combat/thump', { x: ev.x, volume: 0.35, rate: 1.35 });
    this.duck(3, 0.18);
  };

  public onItemMelee = (ev: SoundEvent, kind: 'pan' | 'pillow'): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      kind === 'pan' ? 'sfx/combat/pan-swing' : 'sfx/combat/pillow-swing',
      { x: ev.x, volume: 0.82 },
      (c, o) => synth.itemMelee(c, o, kind)
    );
  };

  public onItemPickup = (ev: SoundEvent, kind: KitchenKind): void => {
    if (!this.ensureContext()) return;
    const key =
      kind === 'pillow'
        ? 'sfx/combat/pillow-pickup'
        : kind === 'pan' || kind === 'can'
          ? 'sfx/combat/metal-pickup'
          : 'sfx/combat/dish-pickup';
    this.playOr(key, { x: ev.x, volume: 0.65 }, (c, o) => synth.itemPickup(c, o, kind));
  };

  public onItemThrow = (ev: SoundEvent, kind: KitchenKind): void => {
    if (!this.ensureContext()) return;
    const key =
      kind === 'pillow'
        ? 'sfx/combat/pillow-throw'
        : kind === 'pan' || kind === 'can'
          ? 'sfx/combat/metal-throw'
          : 'sfx/combat/dish-throw';
    this.playOr(key, { x: ev.x, volume: 0.72 }, (c, o) => synth.itemThrow(c, o, kind));
  };

  public onWaterReady = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/bath/water-ready', { x: ev.x, volume: 0.72 }, synth.waterReady);
  };

  public onWaterRefill = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/bath/water-refill', { x: ev.x, volume: 0.65 }, synth.waterRefill);
  };

  public onDryerFluff = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/bath/dryer-fluff', { x: ev.x, volume: 0.82 }, synth.dryerFluff);
  };

  public onDartThrow = (ev: SoundEvent, powerShot = false): void => {
    if (!this.ensureContext()) return;
    if (powerShot) {
      this.playOr('sfx/bath/water-power', { x: ev.x, volume: 0.88 }, synth.powerSplash);
      return;
    }
    if (this.arenaId === 'bathroom' || this.arenaId === 'waterpark' || this.arenaId === 'whirlpool') {
      this.playOr('sfx/bath/water-shot', { x: ev.x, volume: 0.78 }, synth.splash);
      return;
    }
    if (this.arenaId === 'snow-backyard') {
      this.playOr('sfx/snow/throw', { x: ev.x, volume: 0.72 }, synth.snowballThrow);
      return;
    }
    this.playOr('sfx/combat/spring-throw', { x: ev.x, volume: 0.7 }, synth.springThrow);
  };

  public onSpringBounce = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/spring-ricochet', { x: ev.x, volume: 0.7 }, synth.boing);
  };

  public onSpringFlop = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.play('sfx/combat/spring-wobble', { x: ev.x, volume: 0.35 });
  };

  public onSpringPickup = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.play('sfx/combat/spring-ricochet', { x: ev.x, volume: 0.42, rate: 1.55 });
  };

  public onSpringEmpty = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.play('sfx/combat/spring-wobble', { x: ev.x, volume: 0.28, rate: 0.72 });
  };

  public onHitPlayer = (ev: SoundEvent, cause: HitCause, hpFrac: number): void => {
    if (!this.ensureContext()) return;
    if (cause === 'melee' || cause === 'shadow-clone') {
      this.playOr('sfx/combat/scratch-hit', { x: ev.x }, synth.hit);
      this.play('sfx/combat/thump', { x: ev.x, volume: 0.55 });
      this.duck(4, 0.25);
    } else if (cause === 'pan') {
      this.playOr('sfx/combat/thump', { x: ev.x, rate: 0.84 }, synth.hit);
      this.onSpringBounce(ev);
    } else if (cause === 'pillow') {
      // Soft, deep plush pillow WHUMP!
      this.playOr('sfx/combat/thump', { x: ev.x, volume: 0.85, rate: 0.68 }, synth.hit);
      this.play('sfx/combat/shake-off', { x: ev.x, volume: 0.35, rate: 1.25 });
      this.duck(3, 0.2);
    } else if (cause === 'dish' || cause === 'can') {
      // Impact sound (ceramic break or metallic can bonk) is played once by the item's impact.
    } else if (cause === 'prop' || cause === 'bowling') {
      // Shatter plays in onPropBreak; add a crisp cartoon bonk thump when it stuns a cat on the floor or bowls over a teammate.
      this.playOr('sfx/combat/thump', { x: ev.x, volume: 0.78, rate: cause === 'bowling' ? 1.24 : 1.12 }, synth.hit);
      this.duck(3, 0.22);
    } else if (cause === 'spring' && (this.arenaId === 'bathroom' || this.arenaId === 'waterpark' || this.arenaId === 'whirlpool')) {
      this.playOr('sfx/combat/balloon-burst', { x: ev.x, volume: 0.48, rate: 1.45 }, synth.splash);
    } else if (cause === 'spring' && this.arenaId === 'snow-backyard') {
      this.playOr('sfx/snow/splat', { x: ev.x, volume: 0.78 }, synth.snowballSplat);
    } else if (cause === 'spring') {
      this.playOr('sfx/combat/spring-hit', { x: ev.x }, synth.hit);
    } else if (cause === 'hiss') {
      // The blast and the "wah-wah" confusion play in onHiss / onConfused
    } else if (cause === 'scratcher') {
      this.playOr('sfx/skills/scratcher-bonk', { x: ev.x, volume: 0.8 }, synth.scratcherBonk);
      this.duck(4, 0.25);
    } else if (cause === 'slam' || cause === 'laser-crash' || cause === 'bunny-kick' || cause === 'roomba') {
      // Impact cues play in onRampageSlam / onLaserCrash / onBunnyKickHit & onBunnyLaunch / onRoombaBump
    } else if (cause === 'hairball') {
      // The plop plays in onHairballLand; the cat shakes the hairball "hat" off a moment later
      this.play('sfx/combat/shake-off', { x: ev.x, volume: 0.5, delay: 1.0, rate: 1.1 });
    } else {
      // The burst itself plays in onBombExplode; the soaked cat shakes off afterwards
      this.play('sfx/combat/shake-off', { x: ev.x, volume: 0.6, delay: 0.45 });
    }
    // The KO sound replaces the hurt voice on the final hit
    if (hpFrac > 0) this.catVoice(ev, 'hurt', 0.45, 0.05);
  };

  public onTrampolineBounce = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/playground/trampoline-bounce', { x: ev.x }, synth.trampolineBounce);
  };

  public onTunnelEnter = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/playground/tunnel-enter', { x: ev.x }, synth.tunnelEnter);
  };

  public onTunnelExit = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/playground/tunnel-exit', { x: ev.x }, synth.tunnelExit);
  };

  public onCanBonk = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/playground/can-bonk', { x: ev.x }, synth.canBonk);
    this.duck(4, 0.28);
  };

  public onCanPopOpen = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/playground/can-pop', { x: ev.x }, synth.canPopOpen);
  };

  public onBombSpawn = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.play('sfx/combat/balloon-spawn', { x: ev.x, volume: 0.5 });
  };

  public onBombExplode = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/balloon-burst', { x: ev.x }, synth.splash);
    this.duck(5, 0.35);
  };

  public onTreatSpawn = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/treat-spawn', { x: ev.x, volume: 0.55 }, synth.treatSpawn);
  };

  public onTreatOpen = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/treat-open', { x: ev.x, volume: 0.75 }, synth.treatOpen);
  };

  public onTreatLick = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/treat-lick', { x: ev.x, volume: 0.65 }, synth.treatLick);
  };

  public onTreatFinish = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/treat-finish', { x: ev.x, volume: 0.75 }, synth.treatFinish);
  };

  public onFeederMotor = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    // Play at 2.0x rate (~1.05s) to match the crisp 0.9s motor spin-up in the 2.0s dispense cycle
    this.playOr('sfx/combat/feeder-motor', { x: ev.x, volume: 0.85, rate: 2.0 }, synth.feederMotor);
  };

  public onFeederDispense = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    // Play at 1.65x rate (~1.09s) to match the brisk 0.95s kibble cascade window
    this.playOr('sfx/combat/feeder-kibble', { x: ev.x, volume: 0.9, rate: 1.65 }, synth.feederDispense);
  };

  public onFeederCrunch = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/feeder-crunch', { x: ev.x, volume: 0.68 }, synth.feederCrunch);
  };

  public onFeederEmpty = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/feeder-empty', { x: ev.x, volume: 0.72 }, synth.feederEmpty);
  };

  public onBoxBreak = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/box-break', { x: ev.x, volume: 0.78 }, synth.boxBreak);
  };

  public onPropPush = (ev: SoundEvent, kind: PushablePropKind): void => {
    if (!this.ensureContext()) return;
    const isCup = kind !== 'remote';
    this.playOr('sfx/combat/prop-push', { x: ev.x, volume: 0.65 }, (c, o) =>
      synth.propPush(c, o, isCup)
    );
  };

  public onPropBreak = (ev: SoundEvent, kind: PushablePropKind): void => {
    if (!this.ensureContext()) return;
    const isGlassOrCeramic = kind !== 'remote';
    this.playOr('sfx/combat/prop-break', { x: ev.x, volume: 0.82 }, (c, o) =>
      synth.propBreak(c, o, isGlassOrCeramic)
    );
  };

  public onTomeSpawn = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/tome-spawn', { x: ev.x, volume: 0.7 }, synth.tomeSpawn);
  };

  public onTomePickup = (ev: SoundEvent, buff: CatBuffKind): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/tome-pickup', { x: ev.x, volume: 0.85 }, (c, o) =>
      synth.tomePickup(c, o, buff)
    );
    this.duck(4, 0.3);
  };

  public onMegaBlast = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/mega-blast', { x: ev.x, volume: 0.92 }, synth.megaBlast);
  };

  public onHealLick = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/heal-lick', { x: ev.x, volume: 0.72 }, synth.healLick);
  };

  public onHealFinish = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/heal-finish', { x: ev.x, volume: 0.78 }, synth.healFinish);
  };

  public onReviveStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playSynth({ x: ev.x, volume: 0.78 }, synth.reviveStart);
  };

  public onReviveTick = (ev: SoundEvent, progress: number): void => {
    if (!this.ensureContext()) return;
    const playedSample = this.play('sfx/combat/heal-lick', {
      x: ev.x,
      volume: 0.4,
      rate: 0.94 + progress * 0.16,
      jitter: 0.04,
    });
    this.playSynth({ x: ev.x, volume: 0.76 }, (c, o) =>
      synth.reviveTick(c, o, progress, !playedSample)
    );
  };

  public onReviveInterrupt = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playSynth({ x: ev.x, volume: 0.85 }, synth.reviveInterrupt);
  };

  public onReviveComplete = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playSynth({ x: ev.x, volume: 0.92 }, synth.reviveComplete);
    this.catVoice(ev, 'win', 0.4, 0.08);
    this.duck(3.5, 0.45);
  };

  public onSkillStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/skill-start', { x: ev.x, volume: 0.8 }, synth.skillStart);
    this.duck(6, 1.2);
  };

  public onSkillReady = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/skill-ready', { x: ev.x, volume: 0.6 }, synth.skillReady);
  };

  /** Milky begins hunching & gagging ("huck, huck, huck!") at Hairball Storm cast start */
  public onHairballStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/hairball-start',
      { group: 'voice', x: ev.x, volume: 0.98, rate: 1.0, jitter: 0.03 },
      synth.hairballStart
    );
    this.duck(6, 1.1);
  };

  public onHairballHeave = (ev: SoundEvent, mega: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      mega ? 'sfx/skills/hairball-hurk' : 'sfx/skills/hairball-heave',
      {
        group: mega ? 'voice' : 'sfx',
        x: ev.x,
        volume: mega ? 0.96 : 0.72,
        rate: mega ? 1.0 : BREED_PITCH[ev.breed ?? ''] ?? 1,
        jitter: mega ? 0.03 : 0.06,
      },
      (c, o) => synth.hairballHeave(c, o, mega)
    );
    if (mega) this.duck(5.5, 0.6);
  };

  /** Maki jumps out of his fur and pees (`isCast` = dramatic initial ultimate cast vs mid-aura hit) */
  public onScarePee = (ev: SoundEvent, isCast = false): void => {
    if (!this.ensureContext()) return;
    if (isCast) {
      this.playOr(
        'sfx/skills/scare-pee-start',
        { group: 'voice', x: ev.x, volume: 1.0, rate: 1.0, jitter: 0.03 },
        synth.scarePeeStart
      );
      this.playOr('sfx/skills/pee-stream', { x: ev.x, volume: 0.68, delay: 0.22, jitter: 0.05 }, (c, o) =>
        synth.peeStream(c, o, 0.22)
      );
      this.duck(6, 1.2);
      return;
    }
    this.playOr('sfx/skills/scare-startle', { x: ev.x, volume: 0.75, jitter: 0.08 }, synth.scareStartle);
    this.playOr('sfx/skills/pee-stream', { x: ev.x, volume: 0.6, delay: 0.14, jitter: 0.06 }, (c, o) =>
      synth.peeStream(c, o, 0.14)
    );
  };

  /** Maodie's furious supersonic super-hiss ("FFT—KHHHHAAAAH!!") */
  public onHiss = (ev: SoundEvent, hit: boolean): void => {
    if (!this.ensureContext()) return;
    this.voiceCooldown.delete(`${ev.playerId}`);
    this.playOr(
      'sfx/skills/hiss-blast',
      { group: 'voice', x: ev.x, volume: 1.0, rate: 1.0, jitter: 0.03 },
      (c, o) => synth.hissBlast(c, o, hit)
    );
    this.duck(7, 1.0);
  };

  /** Mocha rears up, inflates huge, and unsheathes his giant cardboard scratcher */
  public onRampageStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/rampage-grow',
      { group: 'sfx', x: ev.x, volume: 0.92, rate: 1.0, jitter: 0.03 },
      synth.rampageGrow
    );
    this.duck(6, 1.5);
  };

  /** Giant Maine Coon kaiju-cat battle roar mid-growth */
  public onRampageRoar = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.voiceCooldown.delete(`${ev.playerId}`);
    this.playOr(
      'sfx/skills/rampage-roar',
      { group: 'voice', x: ev.x, volume: 1.0, rate: 1.0, jitter: 0.03 },
      synth.rampageRoar
    );
    this.duck(6, 1.2);
  };

  public onScratcherSwing = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/scratcher-swing', { x: ev.x, volume: 0.6, jitter: 0.1 }, synth.scratcherSwing);
  };

  /** Finale ground slam */
  public onRampageSlam = (ev: SoundEvent, hit: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/rampage-slam', { x: ev.x, volume: 0.92 }, (c, o) => synth.rampageSlam(c, o, hit));
    this.duck(7, 0.65);
  };

  /** Hana sits up with a sly calico chirp and draws her laser pointer */
  public onLaserStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/laser-start',
      { group: 'voice', x: ev.x, volume: 0.96, rate: 1.0, jitter: 0.03 },
      synth.laserStart
    );
    this.duck(5.5, 1.0);
  };

  public onLaserClick = (ev: SoundEvent, on: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      on ? 'sfx/skills/laser-on' : 'sfx/skills/laser-off',
      { x: ev.x, volume: on ? 0.9 : 0.7, jitter: 0.03 },
      (c, o) => synth.laserClick(c, o, on)
    );
  };

  public onLaserFlick = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/laser-flick', { x: ev.x, volume: 0.55, jitter: 0.1 }, synth.laserFlick);
  };

  public onLaserHooked = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/laser-chatter',
      { group: 'voice', x: ev.x, volume: 0.85, jitter: 0.05 },
      synth.laserHooked
    );
  };

  public onLaserFree = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/laser-free', { x: ev.x, volume: 0.55 }, synth.laserFree);
  };

  public onLaserCrash = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/laser-crash', { x: ev.x, volume: 0.85 }, synth.laserCrash);
    this.play('sfx/combat/wall-bump', { x: ev.x, volume: 0.7 });
    this.duck(4, 0.3);
  };

  public onLaserPounce = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/laser-pounce', { x: ev.x, volume: 0.5, jitter: 0.12 }, synth.laserPounce);
  };

  public onBunnyWiggle = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/bunny-wiggle',
      { group: 'voice', x: ev.x, volume: 0.96, rate: 1.0, jitter: 0.03 },
      synth.bunnyWiggle
    );
    this.duck(5.5, 0.9);
  };

  public onBunnyPounce = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/bunny-pounce',
      { x: ev.x, volume: 0.95, rate: 1.0, jitter: 0.04 },
      synth.bunnyPounce
    );
    this.duck(4.5, 0.55);
  };

  public onBunnyGrab = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/bunny-grab', { x: ev.x, volume: 0.85 }, synth.bunnyGrab);
  };

  public onBunnyKickHit = (ev: SoundEvent, kickIndex: number): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/bunny-kick',
      { x: ev.x, volume: 0.78, rate: 1 + Math.min(5, kickIndex) * 0.06, jitter: 0.03 },
      (ctx, out) => synth.bunnyKickHit(ctx, out, kickIndex)
    );
  };

  public onBunnyLaunch = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/bunny-launch', { x: ev.x, volume: 0.95, jitter: 0.03 }, synth.bunnyLaunch);
    this.duck(6, 0.55);
  };

  public onBunnyWhiff = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/bunny-whiff', { x: ev.x, volume: 0.65 }, synth.bunnyWhiff);
  };

  /**
   * Pico's Zoomies Yowl battle cry + fiery team Zoomies rally burst
   * (ElevenLabs SFX v3 clips in `public/audio/sfx/skills/zoomies-*`, with synth fallback).
   */
  public onZoomiesYowl = (ev: SoundEvent, phase: 'yowl1' | 'rally'): void => {
    if (!this.ensureContext()) return;
    if (phase === 'yowl1') {
      // Complete two-beat angry cat standoff caterwaul ("MRROWW~ MRROOOWW~~") played uninterrupted
      this.playOr(
        'sfx/skills/zoomies-yowl',
        { group: 'voice', x: ev.x, volume: 1.0, rate: 1.0, jitter: 0.03 },
        (ctx, out) => synth.zoomiesYowl(ctx, out, true)
      );
      this.duck(6, 1.4);
    } else {
      // Fiery team buff shockwave complements the second yowl without stomping the voice
      this.playOr(
        'sfx/skills/zoomies-rally',
        { group: 'sfx', x: ev.x, volume: 0.72, delay: 0.04, jitter: 0.04 },
        synth.zoomiesRally
      );
    }
  };

  /** Didi's cute chilly Devon Rex shiver right as she reaches down to deploy her Space Heater */
  public onSpaceHeaterCast = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/space-heater-cast',
      { group: 'voice', x: ev.x, volume: 0.85, rate: 1.0, jitter: 0.04 },
      synth.spaceHeaterCast
    );
    this.duck(3.5, 0.4);
  };

  /** Didi sets down & clicks ON her red-glowing mini Space Heater */
  public onSpaceHeaterPlace = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/space-heater-place',
      { group: 'sfx', x: ev.x, volume: 0.98, rate: 1.0, jitter: 0.03 },
      synth.spaceHeaterPlace
    );
    this.duck(5.5, 1.3);
  };

  /** Soft cozy chime pulse while Didi or an ally recovers HP/Energy inside a Space Heater */
  public onSpaceHeaterPulse = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/space-heater-pulse',
      { group: 'sfx', x: ev.x, volume: 0.35, jitter: 0.08 },
      synth.spaceHeaterPulse
    );
  };

  public onRoombaStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/roomba-start',
      { x: ev.x, volume: 0.96, rate: 1.0, jitter: 0.02 },
      synth.roombaStart
    );
    this.duck(5.5, 0.9);
  };

  public onRoombaBump = (ev: SoundEvent, hitCat: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/roomba-bump',
      { x: ev.x, volume: hitCat ? 0.85 : 0.65, jitter: 0.06 },
      (c, o) => synth.roombaBump(c, o, hitCat)
    );
    if (hitCat) this.duck(3, 0.2);
  };

  public onRoombaEnd = (ev: SoundEvent, zapped: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      zapped ? 'sfx/skills/roomba-zap' : 'sfx/skills/roomba-end',
      { x: ev.x, volume: zapped ? 0.9 : 0.72 },
      (c, o) => synth.roombaEnd(c, o, zapped)
    );
    if (zapped) this.duck(5, 0.4);
  };

  /** Cartoon "wah-wah-wahhh" for a cat whose controls just got scrambled */
  public onConfused = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/confused', { x: ev.x, volume: 0.6, delay: 0.12 }, (c, o) => synth.confused(c, o, 0.12));
  };

  public onPeeSquelch = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/skills/pee-squelch', { x: ev.x, volume: 0.45, jitter: 0.2 }, synth.peeSquelch);
  };

  /** Yolo's Shadow Clones cast: lights dim + ninja smoke split + echoing black-cat mrrrow */
  public onShadowClonesStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/shadow-clones-start',
      { x: ev.x, volume: 0.98, rate: 1.0, jitter: 0.03 },
      synth.shadowClonesStart
    );
    this.duck(6.5, 1.3);
  };

  /** A Shadow Clone pops into smoke when struck */
  public onShadowClonePop = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      'sfx/skills/shadow-clone-pop',
      { x: ev.x, volume: 0.82, jitter: 0.08 },
      synth.shadowClonePop
    );
  };

  public onHairballLand = (ev: SoundEvent, mega: boolean, hit: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      mega ? 'sfx/skills/hairball-mega-land' : 'sfx/skills/hairball-plop',
      { x: ev.x, volume: mega ? 0.95 : hit ? 0.7 : 0.4, jitter: 0.15 },
      (c, o) => synth.hairballPlop(c, o, mega)
    );
  };

  public onShieldBlock = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/shield-block', { x: ev.x, volume: 0.75 }, synth.shieldBlock);
  };

  public onWallBump = (ev: SoundEvent, impactSpeed: number): void => {
    if (!this.ensureContext()) return;
    const volume = Math.min(1, 0.3 + (impactSpeed - 230) / 500);
    this.play('sfx/combat/wall-bump', { x: ev.x, volume });
  };

  public onKO = (ev: SoundEvent, _attackerId?: PlayerId, wetKO = false): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/combat/ko-impact', { x: ev.x }, synth.hit);
    if (wetKO) {
      this.play('sfx/combat/shake-off', { x: ev.x, volume: 0.55, delay: 0.15 });
    }
    this.catVoice(ev, 'ko', 0, 0.3);
  };

  public onDramaticPreSlowMo = (ev: SoundEvent): void => {
    const ctx = this.ensureContext();
    if (!ctx || this._muted) return;
    this.duck(9, 0.55);
    synth.dramaticSlowMoWhoosh(ctx, this.groups.sfx);
    void ev;
  };

  public onDramaticFinish = (ev: SoundEvent, isMatchWin: boolean): void => {
    const ctx = this.ensureContext();
    if (!ctx || this._muted) return;
    if (isMatchWin) {
      this.cancelStingers(false);
      this.switchMusic(null, 0.22);
      this.preloadVictoryMusic();
    } else {
      this.duck(8, 0.65);
    }
    synth.dramaticKoBoom(ctx, this.groups.sfx, isMatchWin);
    this.play('sfx/combat/ko-impact', { x: ev.x, volume: isMatchWin ? 1.0 : 0.85, rate: isMatchWin ? 0.88 : 1.0 });
  };

  public onVictorySpotlight = (ev: SoundEvent): void => {
    const ctx = this.ensureContext();
    if (!ctx || this._muted) return;
    synth.confettiPop(ctx, this.groups.sfx);
    this.catVoice(ev, 'win', 0, 0.12);
  };

  public onIntroSpotlight = (ev: SoundEvent, index: number): void => {
    const ctx = this.ensureContext();
    if (!ctx || this._muted) return;
    synth.introSpotlight(ctx, this.groups.ui, index);
    this.catVoice(ev, 'win', 0, 0.04);
  };

  public onIntroCountdown = (num: number): void => {
    const ctx = this.ensureContext();
    if (!ctx || this._muted) return;
    synth.introCountdown(ctx, this.groups.ui, num);
  };

  public onRoundStart = (): void => {
    this.roundLive = true;
    this.resultsMusicActive = false;
    this.musicHoldUntil = 0;
    this.cancelStingers(true);
    this.music?.setIntensity(0, 0.5);
    if (!this.ensureContext()) return;
    this.play('sfx/round/bell', { group: 'sfx', volume: 0.7 });
    this.playStingerClip('music/stinger-round-start', 0.15, 6);
  };

  public onRoundOver = (winner: PlayerId | 'draw', isMatchWin = false): void => {
    this.roundLive = false;
    if (!this.ensureContext()) return;
    this.cancelStingers(true);
    // Match-winning dramatic finishes are scored by onDramaticFinish -> onVictorySpotlight -> victory BGM.
    if (isMatchWin) {
      this.switchMusic(null, 0.25);
      return;
    }
    // Battle music fades out (handled in update); stingers carry the moment cleanly in sequence.
    this.playStingerClip('music/stinger-ko', 0.15, 0);
    const resultKey = winner === 'draw' ? 'music/stinger-draw' : 'music/stinger-round-win';
    // Schedule after RESULTS_DELAY_MS (2600ms) so match-ending KOs cleanly cancel this for match-win!
    const timerId = window.setTimeout(() => {
      this.stingerTimers = this.stingerTimers.filter((id) => id !== timerId);
      if (this.roundLive || this.resultsMusicActive) return;
      this.cancelStingers(true);
      if (this.playStingerClip(resultKey, 0, 0) === 0 && this.ctx && !this._muted) {
        synth.jingle(this.ctx, this.groups.sfx);
      }
    }, 2700);
    this.stingerTimers.push(timerId);
  };

  /** Called by the game when a round winner should celebrate (after the KO beat). */
  private celebrate(engine: GameEngine): void {
    if (engine.winnerId === null || engine.winnerId === 'draw') return;
    // Match-winning finishes trigger the winner's voice during the dedicated Victory Spotlight beat.
    if (engine.dramaticFinish?.isMatchWin) return;
    const p = engine.players[engine.winnerId];
    this.catVoice({ x: p.pos.x / engine.arena.width, playerId: p.id, breed: p.breed }, 'win', 0, 2.6);
  }

  // ---------------------------------------------------------------------------
  // Per-frame state: music choice, intensity, ambience
  // ---------------------------------------------------------------------------

  public onSprinklerWarn = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/backyard/sprinkler-warn', { x: ev.x, volume: 0.8 }, synth.sprinklerWarn);
  };

  public onSprinklerStart = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/backyard/sprinkler-start', { x: ev.x, volume: 0.85 }, synth.sprinklerStart);
  };

  public onSprinklerHit = (ev: SoundEvent, outcome: 'activated' | 'reversed'): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/backyard/sprinkler-hit', { x: ev.x, volume: 0.9 }, (c, o) =>
      synth.sprinklerHit(c, o, outcome === 'activated')
    );
  };

  public onSprinklerSoak = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/backyard/sprinkler-soak', { x: ev.x, volume: 0.88 }, synth.splash);
  };

  public onBbqDryFinish = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/backyard/bbq-dry', { x: ev.x, volume: 0.85 }, synth.bbqDryFinish);
  };

  public onSnowballPack = (ev: SoundEvent, completed: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      completed ? 'sfx/snow/pack-done' : 'sfx/snow/pack',
      { x: ev.x, volume: completed ? 0.78 : 0.62 },
      (c, o) => synth.snowballPack(c, o, completed)
    );
  };

  public onSnowballSplat = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/snow/splat', { x: ev.x, volume: 0.76 }, synth.snowballSplat);
  };

  public onSnowChill = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    if (!this.allowCooldown(`snow-chill:${ev.playerId ?? 'g'}`, 1.4)) return;
    this.playOr('sfx/snow/chill', { x: ev.x, volume: 0.45 }, synth.snowChill);
  };

  public onSnowWarm = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    if (!this.allowCooldown(`snow-warm:${ev.playerId ?? 'g'}`, 1.6)) return;
    this.playOr('sfx/snow/warm', { x: ev.x, volume: 0.48 }, synth.snowWarm);
  };

  public onPaddleStroke = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/waterpark/paddle', { x: ev.x, volume: 0.72 }, synth.paddleStroke);
  };

  public onBoatBoard = (ev: SoundEvent, disembark: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/waterpark/board', { x: ev.x, volume: 0.85 }, (c, o) =>
      synth.boatBoard(c, o, disembark)
    );
  };

  public onBoatSwap = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/waterpark/swap', { x: ev.x, volume: 0.8 }, synth.boatSwap);
  };

  public onKayakBump = (ev: SoundEvent, impactSpeed: number): void => {
    if (!this.ensureContext()) return;
    if (!this.allowCooldown('kayak-bump', 0.16)) return;
    const volume = Math.min(0.95, 0.35 + (impactSpeed - 75) / 260);
    this.playOr('sfx/waterpark/bump', { x: ev.x, volume }, synth.kayakBump);
  };

  public onWaterSplash = (ev: SoundEvent, big: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/waterpark/splash', { x: ev.x, volume: big ? 0.92 : 0.78 }, (c, o) =>
      synth.waterParkSplash(c, o, big)
    );
  };

  public onFishEat = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/waterpark/fish-eat', { x: ev.x, volume: 0.8 }, synth.fishEat);
  };

  public onFishSchoolSpawn = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/waterpark/fish-school', { x: ev.x, volume: 0.88 }, synth.fishSchoolSpawn);
  };

  public onSeesawSlam = (ev: SoundEvent, highPower: boolean): void => {
    if (!this.ensureContext()) return;
    this.playOr(
      highPower ? 'sfx/treehouse/seesaw-launch' : 'sfx/treehouse/seesaw-tap',
      { x: ev.x, volume: highPower ? 0.94 : 0.72 },
      (c, o) => synth.seesawSlam(c, o, highPower)
    );
  };

  public onSeesawHint = (ev: SoundEvent): void => {
    if (!this.ensureContext()) return;
    this.playOr('sfx/treehouse/seesaw-tap', { x: ev.x, volume: 0.55, rate: 0.85 }, synth.seesawHint);
  };
  private dryerStop?: () => void;
  private sprinklerLoopStop?: () => void;

  private updateSprinklerLoop(ctx: AudioContext, running: boolean) {
    if (!running) {
      this.sprinklerLoopStop?.();
      this.sprinklerLoopStop = undefined;
      return;
    }
    if (this.sprinklerLoopStop) return;
    const noise = ctx.createBufferSource();
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noise.buffer = buffer;
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 2600;
    filter.Q.value = 0.85;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 2.6;
    lfoGain.gain.value = 650;
    lfo.connect(lfoGain).connect(filter.frequency);
    const gain = ctx.createGain();
    noise.connect(filter).connect(gain).connect(this.groups.sfx);
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0, t).linearRampToValueAtTime(0.085, t + 0.14);
    noise.start();
    lfo.start();
    this.sprinklerLoopStop = () => {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(gain.gain.value, now);
      gain.gain.linearRampToValueAtTime(0, now + 0.22);
      noise.stop(now + 0.25);
      lfo.stop(now + 0.25);
    };
  }

  private updateDryer(ctx: AudioContext, running: boolean) {
    if (!running) {
      this.dryerStop?.();
      this.dryerStop = undefined;
      return;
    }
    if (this.dryerStop) return;
    const fan = ctx.createOscillator(),
      noise = ctx.createBufferSource();
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noise.buffer = buffer;
    noise.loop = true;
    const filter = ctx.createBiquadFilter(),
      gain = ctx.createGain(),
      motor = ctx.createGain();
    filter.type = 'bandpass';
    filter.frequency.value = 1350;
    motor.gain.value = 0.12;
    fan.connect(motor).connect(gain);
    noise.connect(filter).connect(gain);
    gain.connect(this.groups.sfx);
    const t = ctx.currentTime;
    gain.gain.setValueAtTime(0, t).linearRampToValueAtTime(0.16, t + 0.09);
    fan.frequency.setValueAtTime(95, t).exponentialRampToValueAtTime(310, t + 0.15);
    noise.start();
    fan.start();
    this.dryerStop = () => {
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + 0.18);
      fan.frequency.cancelScheduledValues(t);
      fan.frequency.setValueAtTime(fan.frequency.value, t);
      fan.frequency.exponentialRampToValueAtTime(80, t + 0.18);
      noise.stop(t + 0.2);
      fan.stop(t + 0.2);
    };
  }

  private lastWinner: GameEngine['winnerId'] = null;

  public update(engine: GameEngine): void {
    if (engine.winnerId !== this.lastWinner) {
      if (this.lastWinner === null && engine.winnerId !== null) this.celebrate(engine);
      this.lastWinner = engine.winnerId;
    }
    if (!this.ctx || !this.lib?.isReady) return;
    this.arenaId = engine.arena.id;
    this.updateDryer(this.ctx,!!engine.arena.bath && !engine.paused && engine.winnerId===null &&
      // Fixed dryer stands hum while drying a wet cat.
      engine.players.some((p) => p.hp > 0 && !!p.bath?.nearDryer && p.bath.wet > 0));
    this.updateSprinklerLoop(
      this.ctx,
      !!engine.arena.backyard &&
        !engine.paused &&
        engine.winnerId === null &&
        engine.sprinklers.some((sp) => sp.phase === 'active')
    );
    const arena = ARENA_AUDIO[this.arenaId];

    // Music: dedicated victory theme on match results, menu theme while paused,
    // arena battle track during a round, silence during the post-KO beat.
    if (!engine.paused && engine.winnerId === null) {
      this.musicHoldUntil = 0;
    }
    let wanted: string | null;
    if (this.resultsMusicActive) {
      wanted = this.lib.has('music/victory') ? 'victory' : 'menu';
    } else if (engine.paused) {
      wanted = this.ctx.currentTime < this.musicHoldUntil ? null : 'menu';
    } else if (engine.winnerId !== null) {
      wanted = null;
    } else {
      wanted = arena && this.lib.has(`music/${arena.music}`) ? arena.music : FALLBACK_MUSIC;
    }
    if (
      wanted !== this.musicWanted &&
      (wanted === null || wanted !== this.lastFailedMusic || performance.now() >= this.musicRetryAt)
    ) {
      this.switchMusic(wanted, undefined, wanted === 'victory' ? 0.18 : undefined);
    }

    if (this.music && wanted !== 'menu' && wanted !== 'victory' && wanted !== null) {
      const low = engine.players.some((p) => p.hp / Math.max(1, p.maxHp) < LOW_HP_FRAC);
      this.music.setIntensity(low && this.roundLive ? 1 : 0);
    }

    // Ambience follows the arena, and keeps playing (quietly) in the menu
    const amb = arena ? `sfx/ambience/${arena.ambience}` : null;
    const ambWanted = amb && this.lib.has(amb) ? amb : null;
    if (ambWanted !== this.ambienceWanted) this.switchAmbience(ambWanted);
  }

  private switchMusic(name: string | null, fadeOutSec?: number, fadeInSec?: number): void {
    const gen = ++this.musicGen;
    this.musicWanted = name;
    if (name !== this.lastFailedMusic) {
      this.lastFailedMusic = null;
      this.musicRetryAt = 0;
    }
    const old = this.music;
    this.music = null;
    old?.stop(fadeOutSec ?? (name === null ? 0.8 : 1.2));
    if (!name || !this.lib || !this.ctx) return;
    const baseKey = `music/${name}`;
    const intenseKey = `music/${name}-intense`;
    const lib = this.lib;
    const ctx = this.ctx;
    if (isPhone()) lib.forgetLoops('music/', [baseKey, intenseKey]);
    this.beginMusicLoad();
    const loads = [lib.load(baseKey), lib.has(intenseKey) ? lib.load(intenseKey) : Promise.resolve([])];
    void Promise.all(loads)
      .then(([base, intense]) => {
        // Ignore stale loads even if the user switched A -> B -> A while A was still decoding
        if (gen !== this.musicGen || this.musicWanted !== name) return;
        if (!base[0]) {
          // Transient load failure: back off briefly and allow update() to retry
          this.musicWanted = null;
          this.lastFailedMusic = name;
          this.musicRetryAt = performance.now() + 2000;
          return;
        }
        this.lastFailedMusic = null;
        this.musicRetryAt = 0;
        this.music?.stop(0.2);
        this.music = new MusicLoop(ctx, baseKey, base[0], intense[0] ?? null, this.musicDuck, fadeInSec ?? 1.5);
      })
      .finally(() => {
        this.endMusicLoad();
      });
  }

  private switchAmbience(key: string | null): void {
    const gen = ++this.ambienceGen;
    this.ambienceWanted = key;
    const old = this.ambience;
    this.ambience = null;
    old?.stop(1.5);
    if (!key || !this.lib || !this.ctx) return;
    const ctx = this.ctx;
    if (isPhone()) this.lib.forgetLoops('sfx/ambience/', [key]);
    void this.lib.load(key).then((clips) => {
      if (gen !== this.ambienceGen || this.ambienceWanted !== key || !clips[0]) return;
      this.ambience?.stop(0.2);
      this.ambience = new MusicLoop(ctx, key, clips[0], null, this.groups.ambience, 2.5);
    });
  }
}
