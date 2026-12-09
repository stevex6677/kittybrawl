/**
 * Code-made sounds. Used for interface clicks, and as fallbacks for any game sound whose
 * recorded files are missing or still loading (so the game is never silent).
 */

type Out = AudioNode;

function noiseBuffer(ctx: BaseAudioContext, seconds: number, curve = 1): AudioBuffer {
  const size = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / size, curve);
  }
  return buffer;
}

function tone(
  ctx: AudioContext,
  out: Out,
  type: OscillatorType,
  from: number,
  to: number,
  seconds: number,
  level: number,
  delay = 0
): void {
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, now);
  osc.frequency.exponentialRampToValueAtTime(to, now + seconds * 0.9);
  gain.gain.setValueAtTime(level, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
  osc.connect(gain);
  gain.connect(out);
  osc.start(now);
  osc.stop(now + seconds + 0.01);
}

function noiseBurst(
  ctx: AudioContext,
  out: Out,
  seconds: number,
  filterType: BiquadFilterType,
  fromHz: number,
  toHz: number,
  level: number,
  curve = 1
): void {
  const now = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, seconds, curve);
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(fromHz, now);
  filter.frequency.exponentialRampToValueAtTime(toHz, now + seconds * 0.95);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(level, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.start(now);
}

export const synth = {
  step(ctx: AudioContext, out: Out, freqRatio: number): void {
    const base = 210 + freqRatio * 240;
    tone(ctx, out, 'triangle', base, base * 1.25, 0.05, 0.05);
  },

  brake(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sawtooth', 190, 75, 0.07, 0.055);
  },

  dash(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.14, 'bandpass', 620, 1750, 0.14);
    tone(ctx, out, 'sine', 240, 560, 0.11, 0.08);
  },

  /** Light springy feline leap whoosh */
  jump(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 210, 480, 0.13, 0.09);
    noiseBurst(ctx, out, 0.1, 'bandpass', 480, 1300, 0.08);
  },

  /** Soft padded paw landing thump */
  land(ctx: AudioContext, out: Out, onFurniture: boolean): void {
    tone(ctx, out, 'triangle', onFurniture ? 165 : 135, 62, 0.08, 0.085);
    noiseBurst(ctx, out, 0.055, 'lowpass', onFurniture ? 520 : 380, 140, 0.065);
  },

  /** Cartoon "boi-oi-oing" for springs */
  boing(ctx: AudioContext, out: Out): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const wobble = ctx.createOscillator();
    const wobbleDepth = ctx.createGain();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.05);
    osc.frequency.exponentialRampToValueAtTime(300, now + 0.28);
    wobble.frequency.setValueAtTime(28, now);
    wobbleDepth.gain.setValueAtTime(70, now);
    wobbleDepth.gain.exponentialRampToValueAtTime(4, now + 0.28);
    wobble.connect(wobbleDepth);
    wobbleDepth.connect(osc.frequency);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    wobble.start(now);
    osc.stop(now + 0.31);
    wobble.stop(now + 0.31);
  },

  swipe(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.14, 'bandpass', 900, 320, 0.22);
  },

  /** Crisp parry / claw-clash ring + spark snap */
  clash(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.08, 'highpass', 2400, 1200, 0.2);
    tone(ctx, out, 'triangle', 1240, 740, 0.13, 0.14);
    tone(ctx, out, 'sine', 1860, 1120, 0.14, 0.09, 0.015);
  },

  springThrow(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 780, 340, 0.085, 0.11);
  },

  hit(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'square', 160, 52, 0.15, 0.16);
  },

  splash(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 135, 28, 0.35, 0.32);
    noiseBurst(ctx, out, 0.3, 'lowpass', 850, 140, 0.26, 1.5);
  },

  jingle(ctx: AudioContext, out: Out): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ctx, out, 'triangle', f, f, 0.25, 0.12, i * 0.085));
  },

  /** Interface click: tiny wooden "tok" */
  click(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 1400, 700, 0.045, 0.08);
    noiseBurst(ctx, out, 0.02, 'highpass', 3000, 2000, 0.03);
  },

  /** Soft gentle drop/sparkle when a cat treat stick spawns on the floor */
  treatSpawn(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 540, 820, 0.09, 0.06);
    tone(ctx, out, 'triangle', 880, 1180, 0.11, 0.045, 0.04);
  },

  /** Crisp foil tear + pop when a cat swipes open a treat stick */
  treatOpen(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.13, 'bandpass', 2400, 5200, 0.18, 0.8);
    tone(ctx, out, 'triangle', 320, 760, 0.09, 0.11, 0.03);
    tone(ctx, out, 'sine', 960, 1320, 0.11, 0.07, 0.06);
  },

  /** Cute soft wet cat tongue lap ("mlem") while licking puree */
  treatLick(ctx: AudioContext, out: Out): void {
    const jitter = 0.92 + Math.random() * 0.18;
    tone(ctx, out, 'sine', 260 * jitter, 510 * jitter, 0.075, 0.055);
    noiseBurst(ctx, out, 0.055, 'bandpass', 1500 * jitter, 2700 * jitter, 0.05, 1.4);
  },

  /** Happy little chime when a cat licks a treat stick clean */
  treatFinish(ctx: AudioContext, out: Out): void {
    [659.25, 880, 1174.66].forEach((f, i) =>
      tone(ctx, out, 'triangle', f, f * 1.03, 0.16, 0.08, i * 0.055)
    );
  },
};
