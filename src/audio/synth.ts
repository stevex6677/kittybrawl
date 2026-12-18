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
  curve = 1,
  delay = 0
): void {
  const now = ctx.currentTime + delay;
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

  waterReady(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 680, 1040, 0.09, 0.09);
    tone(ctx, out, 'sine', 1240, 1380, 0.15, 0.07, 0.055);
  },

  powerSplash(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 190, 45, 0.28, 0.32);
    noiseBurst(ctx, out, 0.38, 'bandpass', 2300, 455, 0.32);
    noiseBurst(ctx, out, 0.21, 'lowpass', 1600, 240, 0.21, 1.2, 0.06);
  },

  jingle(ctx: AudioContext, out: Out): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ctx, out, 'triangle', f, f, 0.25, 0.12, i * 0.085));
  },

  /** Interface click: tiny wooden "tok" */
  click(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 1400, 700, 0.045, 0.08);
    noiseBurst(ctx, out, 0.02, 'highpass', 3000, 2000, 0.03);
  },

  /** Crisp bright UI confirm fanfare (also fallback for Title Screen before stingers load) */
  uiConfirm(ctx: AudioContext, out: Out): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(ctx, out, 'triangle', f, f * 1.02, 0.22, 0.09, i * 0.055)
    );
  },

  /** Soft toggle flip for checkboxes / switches */
  uiToggle(ctx: AudioContext, out: Out, on: boolean): void {
    tone(ctx, out, 'sine', on ? 620 : 880, on ? 980 : 540, 0.055, 0.07);
  },

  /** Metallic pan or soft plush pillow melee swing */
  itemMelee(ctx: AudioContext, out: Out, kind: 'pan' | 'pillow'): void {
    if (kind === 'pan') {
      noiseBurst(ctx, out, 0.16, 'bandpass', 720, 320, 0.2, 1.0);
      tone(ctx, out, 'triangle', 420, 260, 0.12, 0.09);
    } else {
      noiseBurst(ctx, out, 0.19, 'lowpass', 680, 210, 0.22, 0.8);
      tone(ctx, out, 'sine', 220, 110, 0.12, 0.08);
    }
  },

  /** Picking up a kitchen / bedroom / bath / playground prop */
  itemPickup(ctx: AudioContext, out: Out, kind: string): void {
    if (kind === 'pillow') {
      noiseBurst(ctx, out, 0.09, 'lowpass', 750, 300, 0.12, 1.0);
      tone(ctx, out, 'sine', 240, 360, 0.07, 0.06);
    } else if (kind === 'pan' || kind === 'can') {
      tone(ctx, out, 'triangle', 760, 1080, 0.08, 0.09);
      tone(ctx, out, 'sine', 1320, 1180, 0.06, 0.05, 0.015);
    } else {
      // Ceramic plate / bowl clink
      tone(ctx, out, 'sine', 1560, 1840, 0.075, 0.08);
      tone(ctx, out, 'triangle', 980, 1120, 0.06, 0.05, 0.01);
    }
  },

  /** Throwing a kitchen / bedroom / playground prop */
  itemThrow(ctx: AudioContext, out: Out, kind: string): void {
    if (kind === 'pillow') {
      noiseBurst(ctx, out, 0.16, 'lowpass', 900, 280, 0.18, 0.9);
      tone(ctx, out, 'sine', 280, 150, 0.11, 0.07);
    } else if (kind === 'pan' || kind === 'can') {
      noiseBurst(ctx, out, 0.14, 'bandpass', 1100, 480, 0.16, 1.1);
      tone(ctx, out, 'triangle', 560, 290, 0.1, 0.08);
    } else {
      // Ceramic dish frisbee whoosh
      noiseBurst(ctx, out, 0.13, 'bandpass', 1800, 700, 0.16, 1.2);
      tone(ctx, out, 'sine', 740, 420, 0.08, 0.06);
    }
  },

  /** Water gun refill bubble pop at a bathroom water source */
  waterRefill(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 420, 860, 0.085, 0.09);
    noiseBurst(ctx, out, 0.06, 'bandpass', 1400, 2600, 0.06, 1.5, 0.01);
  },

  /** Fluffy poof chime when a fixed bathroom dryer stand finishes drying a wet cat */
  dryerFluff(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.16, 'bandpass', 1200, 2400, 0.1, 1.0);
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(ctx, out, 'sine', f, f * 1.03, 0.16, 0.065, i * 0.035)
    );
  },

  /** Soft icy shiver tinkle in Snowy Backyard */
  snowChill(ctx: AudioContext, out: Out): void {
    [1760, 2093, 2349].forEach((f, i) =>
      tone(ctx, out, 'sine', f, f * 0.96, 0.11, 0.035, i * 0.04)
    );
  },

  /** Gentle cozy warmth steam sigh in Snowy Backyard */
  snowWarm(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.2, 'bandpass', 900, 1600, 0.045, 1.2);
    tone(ctx, out, 'sine', 440, 554.37, 0.15, 0.035, 0.02);
  },

  /** Hollow plastic kayak hull bump against another boat or reef/dock */
  kayakBump(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 190, 82, 0.13, 0.18);
    noiseBurst(ctx, out, 0.11, 'bandpass', 850, 320, 0.14, 1.0);
  },

  /** Soft wooden knock hint when trying to slam a Treehouse seesaw from ground level */
  seesawHint(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 260, 180, 0.08, 0.1);
    tone(ctx, out, 'triangle', 210, 140, 0.09, 0.08, 0.07);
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

  /** Realistic 2-second electric turntable / auger motor warm-up before dispensing kibble */
  feederMotor(ctx: AudioContext, out: Out): void {
    // Small DC gear-motor whirr ramping up and humming steadily for 2.0s
    tone(ctx, out, 'sawtooth', 95, 138, 0.35, 0.032, 0);
    tone(ctx, out, 'triangle', 138, 134, 1.68, 0.042, 0.32);
    tone(ctx, out, 'sine', 276, 268, 1.65, 0.022, 0.32);
    // Subtle rhythmic plastic carousel gear ticks & internal dry kibble shifting
    for (let i = 0; i < 12; i++) {
      const t = 0.14 + i * 0.155 + Math.random() * 0.02;
      noiseBurst(ctx, out, 0.022, 'bandpass', 1200 + Math.random() * 500, 700, 0.045, 2.8, t);
    }
  },

  /** Individual dry cat kibble pellets tumbling and clattering into the stainless-steel bowl */
  feederDispense(ctx: AudioContext, out: Out): void {
    // 22 staggered individual kibble pellets hitting stainless steel, tapering off naturally
    for (let i = 0; i < 22; i++) {
      const u = i / 21;
      const d = u * u * 0.25 + u * 1.18 + Math.random() * 0.03;
      const pitch = 1750 + Math.random() * 1650;
      const gain = (0.085 - u * 0.025) * (0.75 + Math.random() * 0.5);
      noiseBurst(ctx, out, 0.028, 'bandpass', pitch, pitch * 0.62, gain, 2.6, d);
      if (i % 2 === 0) {
        // Crisp metallic stainless-steel bowl ping from hard dry kibble
        tone(ctx, out, 'sine', 2100 + Math.random() * 1100, 1550, 0.042, gain * 0.45, d);
      }
    }
  },

  /** Crisp dry cat kibble crunch while munching from the automatic feeder bowl */
  feederCrunch(ctx: AudioContext, out: Out): void {
    const jitter = 0.9 + Math.random() * 0.22;
    noiseBurst(ctx, out, 0.06, 'bandpass', 2200 * jitter, 980 * jitter, 0.13, 1.5);
    tone(ctx, out, 'triangle', 380 * jitter, 175 * jitter, 0.05, 0.055);
    noiseBurst(ctx, out, 0.04, 'highpass', 3100 * jitter, 1900 * jitter, 0.07, 1.2, 0.028);
  },

  /** Hollow stainless-steel bowl clink when a cat tries to eat from an empty bowl */
  feederEmpty(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 1120, 960, 0.14, 0.09);
    tone(ctx, out, 'triangle', 640, 480, 0.12, 0.06, 0.045);
  },

  /** Crisp corrugated cardboard smash + pop */
  boxBreak(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.16, 'bandpass', 1100, 320, 0.24, 1.1);
    tone(ctx, out, 'triangle', 220, 74, 0.12, 0.16);
    tone(ctx, out, 'sine', 420, 190, 0.09, 0.08, 0.02);
  },

  /** Tactile paw-swat clack/slide on tabletop or sofa */
  propPush(ctx: AudioContext, out: Out, isCup: boolean): void {
    tone(ctx, out, 'triangle', isCup ? 920 : 480, isCup ? 640 : 280, 0.075, 0.1);
    noiseBurst(ctx, out, 0.09, 'bandpass', 1800, 900, 0.1, 1.3);
  },

  /** Shatter sound when a cup/mug/remote hits the floor */
  propBreak(ctx: AudioContext, out: Out, isGlassOrCeramic: boolean): void {
    if (isGlassOrCeramic) {
      noiseBurst(ctx, out, 0.22, 'highpass', 2600, 1400, 0.22, 1.2);
      [1980, 2640, 3120, 1540].forEach((f, i) =>
        tone(ctx, out, 'sine', f, f * 0.86, 0.11, 0.065, i * 0.018)
      );
      tone(ctx, out, 'triangle', 175, 68, 0.14, 0.12);
    } else {
      // TV remote plastic clatter & crack
      noiseBurst(ctx, out, 0.16, 'bandpass', 1600, 520, 0.22, 1.1);
      tone(ctx, out, 'square', 380, 130, 0.085, 0.08);
      tone(ctx, out, 'triangle', 620, 240, 0.07, 0.09, 0.045);
    }
  },

  /** Shimmering magical arpeggio when a Meowgic Tome pops out */
  tomeSpawn(ctx: AudioContext, out: Out): void {
    [587.33, 739.99, 880, 1174.66].forEach((f, i) =>
      tone(ctx, out, 'sine', f, f * 1.04, 0.2, 0.075, i * 0.045)
    );
  },

  /** Power-up fanfare when a cat absorbs a Meowgic Tome */
  tomePickup(
    ctx: AudioContext,
    out: Out,
    buff: 'zoomies' | 'nine-lives' | 'healing-pack' | 'mega-shot'
  ): void {
    if (buff === 'zoomies') {
      // Energetic fiery rising power chord
      [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) =>
        tone(ctx, out, 'sawtooth', f, f * 1.08, 0.18, 0.06, i * 0.04)
      );
      noiseBurst(ctx, out, 0.18, 'bandpass', 900, 3200, 0.1);
    } else if (buff === 'nine-lives') {
      // Crystalline protective Nine Lives Shield chime
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) =>
        tone(ctx, out, 'sine', f, f * 1.02, 0.28, 0.085, i * 0.045)
      );
    } else if (buff === 'mega-shot') {
      // Heavy cannon-charge thump + rising golden power chord for Mega Shot
      tone(ctx, out, 'sine', 150, 72, 0.18, 0.14);
      [392.0, 523.25, 659.25, 1046.5].forEach((f, i) => {
        tone(ctx, out, 'triangle', f, f * 1.05, 0.16, 0.09, 0.04 + i * 0.05);
      });
      noiseBurst(ctx, out, 0.14, 'bandpass', 1100, 2900, 0.075, 1.1, 0.12);
    } else {
      // Warm emerald restorative harp arpeggio for Healing Pack
      [392.0, 493.88, 587.33, 739.99, 987.77].forEach((f, i) =>
        tone(ctx, out, 'triangle', f, f * 1.015, 0.3, 0.085, i * 0.05)
      );
      tone(ctx, out, 'sine', 1174.66, 1244.5, 0.26, 0.05, 0.2);
    }
  },

  /** Punchy shockwave boom when an oversized Mega Shot detonates */
  megaBlast(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 165, 38, 0.32, 0.2);
    tone(ctx, out, 'triangle', 260, 62, 0.22, 0.12, 0.01);
    noiseBurst(ctx, out, 0.26, 'lowpass', 1600, 240, 0.18, 0.8);
    noiseBurst(ctx, out, 0.12, 'bandpass', 2400, 1200, 0.09, 1.0, 0.02);
  },

  /** Cozy cat self-grooming paw lick + soft restorative purr shimmer */
  healLick(ctx: AudioContext, out: Out): void {
    const jitter = 0.94 + Math.random() * 0.14;
    // Soft wet tongue brush
    tone(ctx, out, 'sine', 240 * jitter, 460 * jitter, 0.085, 0.045);
    noiseBurst(ctx, out, 0.065, 'bandpass', 1400 * jitter, 2400 * jitter, 0.042, 1.5);
    // Warm low purr hum + delicate emerald sparkle
    tone(ctx, out, 'triangle', 105 * jitter, 118 * jitter, 0.16, 0.032, 0.01);
    tone(ctx, out, 'sine', 784 * jitter, 988 * jitter, 0.12, 0.03, 0.04);
  },

  /** Gentle uplifting chime when self-healing reaches full HP or completes the pack */
  healFinish(ctx: AudioContext, out: Out): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(ctx, out, 'sine', f, f * 1.02, 0.2, 0.075, i * 0.05)
    );
  },

  /** Warm two-note chime + soft purr when a cat starts licking a downed teammate */
  reviveStart(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 112, 128, 0.22, 0.045);
    tone(ctx, out, 'sine', 523.25, 528, 0.22, 0.065, 0.01);
    tone(ctx, out, 'sine', 783.99, 792, 0.28, 0.075, 0.09);
  },

  /** Rhythmic affectionate lick + ascending pentatonic harmonic shimmer as revive builds (0..1) */
  reviveTick(ctx: AudioContext, out: Out, progress: number, includeLick = true): void {
    const p = Math.max(0, Math.min(1, progress));
    const jitter = 0.96 + Math.random() * 0.08;
    if (includeLick) {
      // Soft wet tongue brush + cozy purr rumble
      tone(ctx, out, 'sine', 235 * jitter, 445 * jitter, 0.08, 0.036);
      noiseBurst(ctx, out, 0.058, 'bandpass', 1450 * jitter, 2350 * jitter, 0.034, 1.6);
    }
    // Warm rising low purr hum
    tone(ctx, out, 'triangle', 102 + p * 26, 114 + p * 30, 0.16, 0.028 + p * 0.014, 0.01);

    // Ascending pentatonic chime note reflecting revive progress (no numbers needed — you hear it build!)
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];
    const idx = Math.min(scale.length - 1, Math.floor(p * scale.length));
    const freq = scale[idx];
    tone(ctx, out, 'sine', freq, freq * 1.012, 0.22, 0.046 + p * 0.028, 0.035);
    // Add delicate fifth harmonic shimmer once past halfway
    if (p > 0.45) {
      tone(ctx, out, 'sine', freq * 1.5, freq * 1.515, 0.18, 0.02 + (p - 0.45) * 0.03, 0.075);
    }
  },

  /** Broken halo chime: descending dissonant glass drop when an attack interrupts a revive */
  reviveInterrupt(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 190, 74, 0.16, 0.16);
    noiseBurst(ctx, out, 0.09, 'bandpass', 1900, 620, 0.12, 1.3);
    [783.99, 622.25, 466.16].forEach((f, i) =>
      tone(ctx, out, 'triangle', f, f * 0.92, 0.15, 0.072, i * 0.045)
    );
  },

  /** Triumphant radiant golden chord bloom when a downed teammate finishes reviving! */
  reviveComplete(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.28, 'bandpass', 900, 3200, 0.09, 0.8);
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51];
    notes.forEach((f, i) => {
      tone(ctx, out, 'sine', f, f * 1.015, 0.36, 0.078, i * 0.048);
      tone(ctx, out, 'triangle', f * 0.5, f * 0.505, 0.28, 0.032, i * 0.048);
    });
  },

  /** Radiant crystalline ping when Nine Lives Shield reduces damage */
  shieldBlock(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 1380, 1960, 0.14, 0.12);
    tone(ctx, out, 'triangle', 920, 1240, 0.16, 0.09, 0.015);
    noiseBurst(ctx, out, 0.06, 'highpass', 3200, 2200, 0.08);
  },

  /** Skill unleashed: rising whoosh with a throaty gulp */
  skillStart(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.45, 'bandpass', 300, 1800, 0.14, 0.6);
    tone(ctx, out, 'triangle', 160, 420, 0.4, 0.09);
    tone(ctx, out, 'sine', 300, 140, 0.12, 0.12, 0.2);
  },

  /** Skill meter full: sparkly two-step chime */
  skillReady(ctx: AudioContext, out: Out): void {
    [880, 1318.5, 1760].forEach((f, i) => tone(ctx, out, 'sine', f, f * 1.01, 0.22, 0.07, i * 0.06));
  },

  /** Milky's Hairball Storm cast start: rhythmic comedic cat pre-hairball retch ("huck-huck-huck-gulp!") */
  hairballStart(ctx: AudioContext, out: Out): void {
    for (let i = 0; i < 3; i++) {
      const d = i * 0.22;
      noiseBurst(ctx, out, 0.1, 'bandpass', 1450 - i * 120, 480, 0.22, 0.8, d);
      tone(ctx, out, 'sawtooth', 220 - i * 20, 95, 0.09, 0.075, d);
    }
    tone(ctx, out, 'sine', 280, 120, 0.14, 0.13, 0.68);
  },

  /** A cat's throaty "hk" heave (mega = the long final "HURK") */
  hairballHeave(ctx: AudioContext, out: Out, mega: boolean): void {
    const len = mega ? 0.32 : 0.1;
    noiseBurst(ctx, out, len, 'bandpass', mega ? 1100 : 1500, mega ? 320 : 520, mega ? 0.3 : 0.2, 0.7);
    tone(ctx, out, 'sawtooth', mega ? 150 : 210, mega ? 60 : 95, len * 0.9, mega ? 0.1 : 0.06);
    if (mega) tone(ctx, out, 'square', 95, 55, 0.2, 0.04, 0.12);
  },

  /** Maki's dramatic Scaredy Pee cast start: big cucumber-jump cartoon boing + panicked cat shock screech */
  scarePeeStart(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 160, 860, 0.2, 0.16);
    tone(ctx, out, 'sine', 860, 280, 0.28, 0.09, 0.18);
    tone(ctx, out, 'sawtooth', 740, 1680, 0.16, 0.09, 0.05);
    tone(ctx, out, 'triangle', 1680, 980, 0.24, 0.08, 0.2);
    noiseBurst(ctx, out, 0.14, 'bandpass', 2200, 1100, 0.14, 1.0, 0.03);
  },

  /** Cartoon startle: a springy "boi-oing" jump with a squeaky yelp on top */
  scareStartle(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 180, 720, 0.16, 0.12);
    tone(ctx, out, 'sine', 720, 260, 0.22, 0.07, 0.15);
    tone(ctx, out, 'triangle', 900, 1700, 0.09, 0.07, 0.02);
    tone(ctx, out, 'triangle', 1650, 1100, 0.12, 0.05, 0.1);
  },

  /** "Pssshhhhh" stream hitting the floor, plus a few trickly droplets */
  peeStream(ctx: AudioContext, out: Out, delay = 0): void {
    noiseBurst(ctx, out, 0.85, 'bandpass', 4200, 2600, 0.11, 0.35, delay);
    noiseBurst(ctx, out, 0.8, 'lowpass', 1300, 700, 0.05, 0.5, delay + 0.02);
    for (let i = 0; i < 5; i++) {
      const f = 1100 + Math.random() * 900;
      tone(ctx, out, 'sine', f, f * 0.6, 0.035, 0.035, delay + 0.1 + i * 0.13 + Math.random() * 0.05);
    }
  },

  /** Long airy spit-hiss with a low growl under it; a hit adds a punchy thump */
  hissBlast(ctx: AudioContext, out: Out, hit: boolean): void {
    noiseBurst(ctx, out, 0.08, 'highpass', 2500, 5000, 0.16, 1);
    noiseBurst(ctx, out, 0.75, 'bandpass', 5200, 3400, 0.18, 0.4, 0.04);
    noiseBurst(ctx, out, 0.7, 'highpass', 6500, 4500, 0.07, 0.5, 0.05);
    tone(ctx, out, 'sawtooth', 120, 85, 0.6, 0.05, 0.03);
    if (hit) tone(ctx, out, 'sine', 160, 55, 0.18, 0.2, 0.05);
  },

  /** Mocha's Scratcher Rampage cast start: inflating giant stretch-swell + heavy cardboard unsheathe */
  rampageGrow(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sawtooth', 65, 180, 0.65, 0.08);
    for (let i = 0; i < 4; i++) {
      tone(ctx, out, 'sine', 140 + i * 55, 210 + i * 70, 0.14, 0.075, i * 0.12);
    }
    noiseBurst(ctx, out, 0.32, 'bandpass', 320, 1450, 0.16, 0.7, 0.35);
  },

  /** Growing roar: a low growl sliding up into a big cartoon "RAWR", with a stretching creak */
  rampageRoar(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sawtooth', 70, 150, 0.55, 0.07);
    tone(ctx, out, 'sawtooth', 105, 220, 0.6, 0.05, 0.05);
    noiseBurst(ctx, out, 0.6, 'bandpass', 500, 1400, 0.09, 0.6, 0.04);
    // "boing-g-g" growth wobble
    for (let i = 0; i < 4; i++) tone(ctx, out, 'sine', 160 + i * 60, 220 + i * 70, 0.12, 0.05, 0.1 + i * 0.11);
  },

  /** Heavy cardboard whoosh */
  scratcherSwing(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.26, 'bandpass', 380, 1300, 0.14, 0.7);
    tone(ctx, out, 'sine', 140, 80, 0.2, 0.04);
  },

  /** Hollow cardboard "BONK" */
  scratcherBonk(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 320, 140, 0.14, 0.2);
    tone(ctx, out, 'sine', 120, 60, 0.18, 0.18);
    noiseBurst(ctx, out, 0.12, 'lowpass', 2200, 500, 0.12, 0.9);
  },

  /** Ground slam: deep boom, rumble, and the scratcher tearing in half */
  rampageSlam(ctx: AudioContext, out: Out, hit: boolean): void {
    tone(ctx, out, 'sine', 95, 32, 0.7, 0.35);
    noiseBurst(ctx, out, 0.9, 'lowpass', 700, 90, 0.22, 0.5);
    noiseBurst(ctx, out, 0.35, 'bandpass', 2400, 900, 0.12, 0.8, 0.03);
    noiseBurst(ctx, out, 0.18, 'highpass', 3000, 1800, 0.08, 1, 0.12);
    if (hit) tone(ctx, out, 'triangle', 300, 120, 0.15, 0.12, 0.02);
  },

  /** Hana's Laser Pointer cast start: sly calico chirp + rising sci-fi laser pen charge shimmer */
  laserStart(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 620, 1180, 0.14, 0.09, 0);
    tone(ctx, out, 'sine', 920, 2600, 0.42, 0.065, 0.14);
    noiseBurst(ctx, out, 0.24, 'bandpass', 2200, 4600, 0.06, 1.8, 0.16);
  },

  /** Laser pointer switch: a tiny plastic click and a faint electronic "pew" up (on) or down (off) */
  laserClick(ctx: AudioContext, out: Out, on: boolean): void {
    noiseBurst(ctx, out, 0.025, 'highpass', 4200, 3000, 0.16, 1.5);
    tone(ctx, out, 'square', 2400, 2200, 0.018, 0.035);
    if (on) tone(ctx, out, 'sine', 1500, 3200, 0.12, 0.04, 0.03);
    else tone(ctx, out, 'sine', 2800, 900, 0.14, 0.035, 0.02);
  },

  /** Flick: a quick bright zip */
  laserFlick(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 900, 3400, 0.08, 0.045);
    noiseBurst(ctx, out, 0.06, 'bandpass', 3500, 5500, 0.05, 2);
  },

  /** Hooked: the prey-chatter every cat makes at a red dot ("ek-ek-ek-ek") */
  laserHooked(ctx: AudioContext, out: Out): void {
    for (let i = 0; i < 5; i++) {
      const d = i * 0.062;
      const f = 1150 + (i % 2) * 140 + i * 25;
      tone(ctx, out, 'triangle', f, f * 0.82, 0.045, 0.07, d);
      noiseBurst(ctx, out, 0.03, 'bandpass', 2600, 1800, 0.035, 3, d);
    }
  },

  /** Mashing free: a pop and a falling slide */
  laserFree(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.05, 'highpass', 2500, 1500, 0.12, 1);
    tone(ctx, out, 'triangle', 900, 300, 0.18, 0.07, 0.02);
  },

  /** Face-first into the wall: thud, cartoon boing, and a little twinkle of stars */
  laserCrash(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 150, 48, 0.22, 0.3);
    noiseBurst(ctx, out, 0.16, 'lowpass', 900, 200, 0.22, 0.8);
    tone(ctx, out, 'sine', 260, 520, 0.09, 0.09, 0.05);
    tone(ctx, out, 'sine', 520, 230, 0.22, 0.08, 0.14);
    const notes = [2093, 2637, 3136];
    notes.forEach((f, i) => tone(ctx, out, 'sine', f, f, 0.12, 0.025, 0.26 + i * 0.07));
  },

  /** Pounce slap: two soft paws smacking the floor */
  laserPounce(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.05, 'bandpass', 900, 500, 0.12, 1.4);
    noiseBurst(ctx, out, 0.04, 'bandpass', 1100, 600, 0.09, 1.4, 0.03);
    tone(ctx, out, 'sine', 180, 90, 0.06, 0.06);
  },

  /** Pre-pounce butt wiggle: cute rapid paw-scuff trill */
  bunnyWiggle(ctx: AudioContext, out: Out): void {
    for (let i = 0; i < 4; i++) {
      const d = i * 0.05;
      noiseBurst(ctx, out, 0.035, 'bandpass', 1400 + i * 160, 900, 0.09, 2.2, d);
      tone(ctx, out, 'triangle', 320 + i * 45, 420 + i * 50, 0.04, 0.04, d);
    }
  },

  /** Predatory spring pounce: snappy whoosh + upward cat-spring boing */
  bunnyPounce(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.14, 'bandpass', 650, 2200, 0.18, 1.2);
    tone(ctx, out, 'sine', 240, 620, 0.16, 0.1);
  },

  /** Latching tackle thud: chunky plush wrestle impact */
  bunnyGrab(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 165, 58, 0.14, 0.22);
    noiseBurst(ctx, out, 0.09, 'lowpass', 700, 220, 0.2, 0.8);
  },

  /** One rapid rabbit-kick belly thump (rises slightly in pitch across the 6-hit combo!) */
  bunnyKickHit(ctx: AudioContext, out: Out, kickIndex = 0): void {
    const pitch = 1 + Math.min(5, kickIndex) * 0.07;
    tone(ctx, out, 'sine', 180 * pitch, 72 * pitch, 0.08, 0.2);
    tone(ctx, out, 'triangle', 340 * pitch, 190 * pitch, 0.06, 0.09);
    noiseBurst(ctx, out, 0.05, 'bandpass', 1100 * pitch, 500, 0.14, 1.4);
  },

  /** Finale double-leg springboard shove: elastic boing + chunky launch boom */
  bunnyLaunch(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 140, 48, 0.24, 0.26);
    tone(ctx, out, 'triangle', 220, 740, 0.22, 0.13, 0.02);
    noiseBurst(ctx, out, 0.18, 'bandpass', 1500, 420, 0.22, 0.9, 0.01);
  },

  /** Missed pounce: comical fluttering air-kick whooshes */
  bunnyWhiff(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 220, 95, 0.12, 0.12);
    for (let i = 0; i < 4; i++) {
      noiseBurst(ctx, out, 0.06, 'bandpass', 950 + i * 110, 450, 0.11, 1.8, 0.08 + i * 0.11);
    }
  },

  /** Descending "wah-wah-wahhh" (sad trombone), then a wobbly dizzy warble */
  confused(ctx: AudioContext, out: Out, delay = 0): void {
    tone(ctx, out, 'triangle', 392, 370, 0.2, 0.08, delay);
    tone(ctx, out, 'triangle', 370, 349, 0.2, 0.08, delay + 0.22);
    tone(ctx, out, 'triangle', 349, 262, 0.5, 0.09, delay + 0.44);
    for (let i = 0; i < 6; i++) {
      const f = 900 + (i % 2) * 240;
      tone(ctx, out, 'sine', f, f * 1.05, 0.07, 0.025, delay + 0.95 + i * 0.08);
    }
  },

  /** Soggy paw squelch in a puddle */
  peeSquelch(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.12, 'lowpass', 1100, 260, 0.09, 0.8);
    tone(ctx, out, 'sine', 260, 120, 0.08, 0.06);
  },

  /** Soft wet "plop" of a landing hairball */
  hairballPlop(ctx: AudioContext, out: Out, mega: boolean): void {
    tone(ctx, out, 'sine', mega ? 160 : 300, mega ? 45 : 90, mega ? 0.22 : 0.09, mega ? 0.22 : 0.1);
    noiseBurst(ctx, out, mega ? 0.18 : 0.07, 'lowpass', mega ? 900 : 1400, 200, mega ? 0.16 : 0.07);
  },

  /** Fallback synth warbling cat-fight yowl ("老—吴~~") when MP3 clips are unavailable */
  zoomiesYowl(ctx: AudioContext, out: Out, climax: boolean): void {
    const dur = climax ? 0.55 : 0.42;
    const base = climax ? 340 : 300;
    tone(ctx, out, 'sawtooth', base * 0.85, base * 1.45, dur * 0.45, climax ? 0.09 : 0.07);
    tone(ctx, out, 'triangle', base * 1.45, base * 1.05, dur * 0.55, climax ? 0.11 : 0.08, dur * 0.4);
    noiseBurst(ctx, out, dur * 0.5, 'bandpass', 1250, 720, climax ? 0.08 : 0.05, 2.2, 0.04);
  },

  /** Fallback fiery team-rally ignition burst layered on beat 2 */
  zoomiesRally(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.32, 'bandpass', 520, 2200, 0.22, 0.9);
    tone(ctx, out, 'triangle', 392, 784, 0.28, 0.11, 0.02);
    tone(ctx, out, 'sine', 587, 1175, 0.32, 0.09, 0.08);
  },

  /** Didi's Space Heater cast start: cute chilly Devon Rex shiver flutter */
  spaceHeaterCast(ctx: AudioContext, out: Out): void {
    for (let i = 0; i < 4; i++) {
      const d = i * 0.055;
      tone(ctx, out, 'triangle', 760 + (i % 2) * 140, 620, 0.048, 0.065, d);
    }
    noiseBurst(ctx, out, 0.18, 'highpass', 2400, 1600, 0.04, 1.4, 0.02);
  },

  /** Didi's Space Heater ("小太阳"): crisp rotary switch CLACK + warm coil hum swell + cozy chord */
  spaceHeaterPlace(ctx: AudioContext, out: Out): void {
    // Tactile plastic switch click/clack
    noiseBurst(ctx, out, 0.032, 'highpass', 2200, 1200, 0.22, 1.4);
    tone(ctx, out, 'square', 1100, 320, 0.028, 0.08);
    // Warm cozy quartz-coil power-on hum & sunbeam triad
    tone(ctx, out, 'sine', 165, 220, 0.42, 0.09, 0.03);
    tone(ctx, out, 'triangle', 440, 554, 0.28, 0.07, 0.06);
    tone(ctx, out, 'sine', 659, 880, 0.34, 0.06, 0.11);
  },

  /** Soft warm restorative sparkle pulse while Didi / allies recover HP & Energy inside the heater */
  spaceHeaterPulse(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 587, 740, 0.16, 0.035);
    tone(ctx, out, 'triangle', 880, 1046, 0.14, 0.022, 0.04);
  },

  /** Yolo's Shadow Clones: lights-out sub-drop + billowing dark smoke whoosh + twin golden chimes */
  shadowClonesStart(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 190, 48, 0.42, 0.24);
    noiseBurst(ctx, out, 0.38, 'bandpass', 1400, 280, 0.19, 1.3);
    tone(ctx, out, 'triangle', 523, 659, 0.22, 0.07, 0.05);
    tone(ctx, out, 'sine', 784, 1046, 0.24, 0.055, 0.11);
  },

  /** Shadow Clone shattered: crisp smoky pop + quick descending shadow shimmer */
  shadowClonePop(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.16, 'bandpass', 1900, 380, 0.17, 1.5);
    tone(ctx, out, 'triangle', 460, 145, 0.15, 0.13);
    tone(ctx, out, 'sine', 880, 330, 0.18, 0.06, 0.02);
  },

  /** Cheerful robot-vacuum startup chime (C5-E5-G5-C6) + smooth brushless turbine spin-up */
  roombaStart(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 523.25, 523.25, 0.075, 0.11, 0.0);
    tone(ctx, out, 'sine', 659.25, 659.25, 0.075, 0.11, 0.07);
    tone(ctx, out, 'sine', 783.99, 783.99, 0.085, 0.12, 0.14);
    tone(ctx, out, 'triangle', 1046.5, 1046.5, 0.18, 0.12, 0.22);
    // Smooth motor & suction spin-up whirr
    tone(ctx, out, 'triangle', 140, 340, 0.36, 0.06, 0.08);
    noiseBurst(ctx, out, 0.36, 'bandpass', 420, 1450, 0.08, 1.4, 0.08);
  },

  /** Spring-loaded bumper thock + cute 2-tone robot "beep-boop!" alert */
  roombaBump(ctx: AudioContext, out: Out, hitCat: boolean): void {
    tone(ctx, out, 'sine', 165, 58, 0.09, hitCat ? 0.18 : 0.12);
    noiseBurst(ctx, out, 0.07, 'lowpass', 950, 260, hitCat ? 0.14 : 0.09, 0.9);
    tone(ctx, out, 'sine', 880, 880, 0.065, 0.09, 0.03);
    tone(ctx, out, 'sine', 660, 620, 0.09, 0.09, 0.1);
  },

  /** Descending robot power-down chime, or fizzy electric short-circuit zap on water balloon hit */
  roombaEnd(ctx: AudioContext, out: Out, zapped: boolean): void {
    if (zapped) {
      noiseBurst(ctx, out, 0.28, 'bandpass', 2400, 600, 0.2, 2.4);
      tone(ctx, out, 'sawtooth', 720, 190, 0.14, 0.09, 0.0);
      tone(ctx, out, 'sawtooth', 540, 110, 0.18, 0.08, 0.12);
      return;
    }
    tone(ctx, out, 'sine', 783.99, 783.99, 0.08, 0.09, 0.0);
    tone(ctx, out, 'sine', 659.25, 659.25, 0.08, 0.09, 0.08);
    tone(ctx, out, 'sine', 523.25, 490, 0.16, 0.09, 0.16);
    tone(ctx, out, 'triangle', 320, 110, 0.26, 0.05, 0.04);
  },

  /** Backyard sprinkler telegraph: rhythmic brass impulse clicks rising in pitch */
  sprinklerWarn(ctx: AudioContext, out: Out): void {
    for (let i = 0; i < 4; i++) {
      const f = 920 + i * 140;
      tone(ctx, out, 'triangle', f, f * 0.72, 0.045, 0.085, i * 0.16);
      noiseBurst(ctx, out, 0.04, 'highpass', 2400, 1400, 0.05, 1.4, i * 0.16);
    }
  },

  /** Backyard sprinkler burst-open pressurized water whoosh */
  sprinklerStart(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.34, 'bandpass', 1800, 3400, 0.18, 0.9);
    tone(ctx, out, 'sine', 340, 620, 0.16, 0.07);
  },

  /** Crisp metallic brass clink + pressurized spray kick when a cat strikes the sprinkler */
  sprinklerHit(ctx: AudioContext, out: Out, activated: boolean): void {
    tone(ctx, out, 'triangle', activated ? 1320 : 1080, activated ? 1760 : 840, 0.12, 0.13);
    tone(ctx, out, 'sine', 2140, 1680, 0.09, 0.07, 0.015);
    noiseBurst(ctx, out, 0.14, 'bandpass', 2200, 1200, 0.14, 1.3, 0.02);
  },

  /** Warm cozy sparkle chime when a wet cat finishes drying off by the BBQ grill */
  bbqDryFinish(ctx: AudioContext, out: Out): void {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      tone(ctx, out, 'sine', f, f * 1.02, 0.18, 0.065, i * 0.04)
    );
    noiseBurst(ctx, out, 0.16, 'highpass', 2600, 1800, 0.06, 1.1);
  },

  /** Juicy elastic hammock trampoline launch "BOIIING!" */
  trampolineBounce(ctx: AudioContext, out: Out): void {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const wobble = ctx.createOscillator();
    const wobbleDepth = ctx.createGain();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.34);
    wobble.frequency.setValueAtTime(22, now);
    wobbleDepth.gain.setValueAtTime(55, now);
    wobbleDepth.gain.exponentialRampToValueAtTime(4, now + 0.32);
    wobble.connect(wobbleDepth);
    wobbleDepth.connect(osc.frequency);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    wobble.start(now);
    osc.stop(now + 0.36);
    wobble.stop(now + 0.36);
    noiseBurst(ctx, out, 0.12, 'bandpass', 520, 1450, 0.08);
  },

  /** Plush fabric rustle + zip when diving into a Cat Tunnel */
  tunnelEnter(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.16, 'bandpass', 420, 1300, 0.14, 1.3);
    tone(ctx, out, 'sine', 260, 480, 0.12, 0.07);
  },

  /** Playful cartoon pop + whoosh when bursting out of a Cat Tunnel */
  tunnelExit(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 310, 740, 0.11, 0.11);
    noiseBurst(ctx, out, 0.14, 'bandpass', 720, 1950, 0.11, 1.4, 0.02);
  },

  /** Heavy metallic tin-can bonk when a thrown Cat Can strikes an enemy */
  canBonk(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 420, 155, 0.16, 0.22);
    tone(ctx, out, 'sine', 920, 560, 0.13, 0.12, 0.01);
    noiseBurst(ctx, out, 0.09, 'bandpass', 1200, 380, 0.16, 1.1);
  },

  /** Crisp metal pull-tab "kacha!" pop when a Cat Can lands or is placed open on the ground */
  canPopOpen(ctx: AudioContext, out: Out): void {
    // Initial metal pull-tab snap-click ("ka-")
    noiseBurst(ctx, out, 0.045, 'highpass', 2400, 1600, 0.14, 1.8, 0.0);
    tone(ctx, out, 'triangle', 1240, 780, 0.04, 0.12, 0.0);
    // Lid rim pop + satisfying tin resonance ("-cha!")
    tone(ctx, out, 'sine', 660, 1180, 0.075, 0.13, 0.032);
    tone(ctx, out, 'triangle', 340, 175, 0.11, 0.1, 0.036);
    noiseBurst(ctx, out, 0.08, 'bandpass', 1900, 950, 0.09, 1.4, 0.03);
  },

  /**
   * Giant Seesaw slam SFX:
   * - highPower (dropped from Tier-2 stump): heavy hollow timber "DONK!" + wood creak + airy catapult "WHOOSH!"
   * - lowPower (ground-level tap): lighter wooden "clack-boing" short bounce cue
   */
  seesawSlam(ctx: AudioContext, out: Out, highPower: boolean): void {
    if (highPower) {
      // Heavy resonant timber impact ("DONK!")
      tone(ctx, out, 'sine', 155, 52, 0.19, 0.28, 0.0);
      tone(ctx, out, 'triangle', 260, 95, 0.13, 0.18, 0.0);
      noiseBurst(ctx, out, 0.1, 'lowpass', 720, 210, 0.2, 0.9, 0.0);
      // Lever wood creak ("zhi-ya")
      tone(ctx, out, 'sawtooth', 240, 390, 0.11, 0.06, 0.025);
      // Upward wind/leaf catapult sweep ("WHOOSH!")
      noiseBurst(ctx, out, 0.28, 'bandpass', 380, 2150, 0.18, 1.3, 0.045);
      tone(ctx, out, 'sine', 280, 740, 0.24, 0.12, 0.05);
      return;
    }
    // Lighter ground-level tap ("clack-boing")
    tone(ctx, out, 'triangle', 240, 145, 0.09, 0.14, 0.0);
    noiseBurst(ctx, out, 0.06, 'bandpass', 880, 420, 0.1, 1.1, 0.0);
    tone(ctx, out, 'sine', 290, 430, 0.12, 0.08, 0.035);
  },

  /** Crisp crunchy snow-scoop while packing a snowball, plus a bright frosty pop on +1 completion */
  snowballPack(ctx: AudioContext, out: Out, completed: boolean): void {
    const jitter = 0.92 + Math.random() * 0.16;
    noiseBurst(ctx, out, 0.095, 'bandpass', 1800 * jitter, 3100 * jitter, 0.11, 1.4);
    noiseBurst(ctx, out, 0.075, 'highpass', 3600 * jitter, 2400 * jitter, 0.055, 1.1, 0.015);
    if (completed) {
      tone(ctx, out, 'sine', 520, 880, 0.09, 0.095, 0.01);
      tone(ctx, out, 'triangle', 780, 1120, 0.08, 0.055, 0.035);
    }
  },

  /** Soft airy whoosh when pitching a hand-packed snowball */
  snowballThrow(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.13, 'bandpass', 950, 2200, 0.12, 1.2);
    tone(ctx, out, 'sine', 340, 190, 0.09, 0.06);
  },

  /** Powdery snow-burst splat when a snowball hits a wall, box, or cat */
  snowballSplat(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 195, 78, 0.09, 0.14);
    noiseBurst(ctx, out, 0.14, 'bandpass', 1900, 750, 0.16, 0.85);
    noiseBurst(ctx, out, 0.09, 'highpass', 3200, 1800, 0.085, 1.1, 0.01);
  },

  /** Soft rhythmic kayak paddle blade dipping & pulling through lake water */
  paddleStroke(ctx: AudioContext, out: Out): void {
    noiseBurst(ctx, out, 0.14, 'bandpass', 680, 1450, 0.09, 1.0);
    tone(ctx, out, 'sine', 240, 155, 0.09, 0.045);
  },

  /** Hollow kayak hull / wooden dock thump + crisp water ripple on boarding or disembarking */
  boatBoard(ctx: AudioContext, out: Out, disembark: boolean): void {
    tone(ctx, out, 'triangle', disembark ? 210 : 175, disembark ? 140 : 115, 0.11, 0.14);
    tone(ctx, out, 'sine', disembark ? 480 : 390, disembark ? 660 : 540, 0.09, 0.08, 0.03);
    noiseBurst(ctx, out, 0.15, 'bandpass', 1100, 620, 0.1, 1.1, 0.02);
  },

  /** Quick playful springy hop when single/tandem crew switches seats on a kayak */
  boatSwap(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 420, 740, 0.085, 0.09);
    tone(ctx, out, 'triangle', 580, 880, 0.08, 0.07, 0.055);
  },

  /** Water splash on hull impact, KO splashdown, or sea mine geyser */
  waterParkSplash(ctx: AudioContext, out: Out, big: boolean): void {
    noiseBurst(ctx, out, big ? 0.42 : 0.2, 'bandpass', big ? 1600 : 2100, big ? 420 : 880, big ? 0.24 : 0.14, 0.85);
    tone(ctx, out, 'sine', big ? 280 : 380, big ? 95 : 190, big ? 0.24 : 0.12, big ? 0.12 : 0.07);
    if (big) {
      noiseBurst(ctx, out, 0.34, 'highpass', 2400, 1200, 0.12, 1.0, 0.06);
    }
  },

  /** Happy splashy crunch when a cat chomps fish from a kayak */
  fishEat(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'triangle', 520, 780, 0.065, 0.085);
    noiseBurst(ctx, out, 0.09, 'bandpass', 1750, 950, 0.075, 1.5, 0.015);
  },

  /** Bubbly upward arpeggio + splashes as an Automatic Fish School leaps up */
  fishSchoolSpawn(ctx: AudioContext, out: Out): void {
    [440, 554.37, 659.25, 880].forEach((f, i) =>
      tone(ctx, out, 'sine', f, f * 1.08, 0.14, 0.07, i * 0.055)
    );
    noiseBurst(ctx, out, 0.28, 'bandpass', 1500, 2600, 0.12, 1.0, 0.04);
  },

  /** Tense slow-motion time-dilation swell right before a decisive final blow */
  dramaticSlowMoWhoosh(ctx: AudioContext, out: Out): void {
    tone(ctx, out, 'sine', 155, 48, 0.42, 0.22);
    tone(ctx, out, 'triangle', 320, 110, 0.34, 0.08, 0.02);
    noiseBurst(ctx, out, 0.38, 'lowpass', 1400, 220, 0.16, 0.9);
  },

  /** Heavy Smash-style dramatic impact boom + bright shimmer on a match-winning KO */
  dramaticKoBoom(ctx: AudioContext, out: Out, grand: boolean): void {
    // Deep sub-bass punch
    tone(ctx, out, 'sine', grand ? 170 : 140, grand ? 32 : 44, grand ? 0.72 : 0.38, grand ? 0.36 : 0.22);
    tone(ctx, out, 'triangle', grand ? 240 : 200, 52, grand ? 0.38 : 0.22, grand ? 0.18 : 0.11);
    // Crisp impact crack + air burst
    noiseBurst(ctx, out, grand ? 0.42 : 0.22, 'bandpass', 1600, 240, grand ? 0.26 : 0.16, 1.1);
    if (grand) {
      // Dramatic brassy flash shimmer
      noiseBurst(ctx, out, 0.55, 'highpass', 2800, 1100, 0.11, 1.3, 0.02);
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(ctx, out, 'triangle', f, f * 1.01, 0.48, 0.055, 0.03 + i * 0.022)
      );
    }
  },

  /** Festive party-popper burst + sparkling major-chord chime for the winner spotlight */
  confettiPop(ctx: AudioContext, out: Out): void {
    // Crisp pop
    tone(ctx, out, 'sine', 290, 95, 0.07, 0.2);
    noiseBurst(ctx, out, 0.18, 'bandpass', 2600, 900, 0.22, 1.4);
    noiseBurst(ctx, out, 0.24, 'highpass', 3800, 1900, 0.1, 1.2, 0.02);
    // Celebratory F-major sparkling arpeggio leading naturally into the F-major victory theme
    [349.23, 440.0, 523.25, 698.46, 880.0, 1046.5].forEach((f, i) =>
      tone(ctx, out, 'triangle', f, f * 1.005, 0.32, 0.075, 0.04 + i * 0.048)
    );
  },

  /** Crisp rising chime as the pre-round camera spotlights each human player (P1, P2, ...) */
  introSpotlight(ctx: AudioContext, out: Out, index: number): void {
    const scale = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77, 1046.5, 1174.66];
    const root = scale[index % scale.length];
    tone(ctx, out, 'triangle', root * 0.75, root, 0.14, 0.095);
    tone(ctx, out, 'sine', root * 1.5, root * 1.52, 0.18, 0.055, 0.045);
  },

  /** Classic fighting-game 3-2-1 countdown pip and bright GO! chord */
  introCountdown(ctx: AudioContext, out: Out, num: number): void {
    if (num <= 0) {
      // Bright triumphant GO! chord
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
        tone(ctx, out, 'triangle', f, f * 1.01, 0.36, 0.085, i * 0.018)
      );
      return;
    }
    const freq = num === 3 ? 440 : num === 2 ? 523.25 : 659.25;
    tone(ctx, out, 'triangle', freq, freq * 0.99, 0.18, 0.13);
    tone(ctx, out, 'sine', freq * 2, freq * 1.98, 0.12, 0.045, 0.01);
  },
};
