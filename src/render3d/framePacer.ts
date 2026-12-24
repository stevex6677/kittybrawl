/** Resolution steps, sharpest first. The picture steps down when the phone can't keep up. */
const PIXEL_RATIOS = [1.5, 1.25, 1];
const CHECK_SECONDS = 2;
/** At 60 fps the picture gets no blurrier than this step; a phone that needs more does better at a sharp 30. */
const LAST_STEP_AT_60 = 1;
/** Slow checks in a row before 60 fps is given up or made less sharp: one can be a hiccup. */
const PATIENCE_AT_60 = 2;
/** A blurrier picture has to win this many fps, or the pixels were not what held the phone back. */
const WORTHWHILE_FPS = 4;

export interface SpeedCheck {
  fps: number;
  /** Script time per picture. */
  workMs: number;
  /** Too slow, with nothing left to turn down. */
  exhausted: boolean;
}

/** Finds the resolution and frame rate a phone can hold: an even 30 fps looks smoother than an uneven 45. */
export class FramePacer {
  public targetFps = 60;
  private ratioStep = 0;
  /** Speed before the picture was made less sharp, to see whether that helped. */
  private fpsBeforeStep: number | null = null;
  private lastFrameAt = 0;
  private checkStart = 0;
  private frames = 0;
  private workMs = 0;
  private slowChecks = 0;

  constructor(private readonly onPixelRatio: (ratio: number) => void) {}

  public get pixelRatio(): number {
    return PIXEL_RATIOS[this.ratioStep];
  }

  /** Time for the next picture? Half a 60 Hz frame of slack, so 30 fps lands on every second frame. */
  public isDue(now: number): boolean {
    if (now - this.lastFrameAt < 1000 / this.targetFps - 8) return false;
    this.lastFrameAt = now;
    return true;
  }

  public aimFor(fps: number): void {
    this.targetFps = fps;
    this.fpsBeforeStep = null;
    this.restartCheck();
  }

  /** Skips the next second: shaders and textures are still settling. */
  public restartCheck(): void {
    this.checkStart = performance.now() + 1000;
    this.frames = 0;
    this.workMs = 0;
    this.slowChecks = 0;
  }

  /** Counts a finished picture. Returns the result whenever a check is complete. */
  public record(workMs: number): SpeedCheck | null {
    this.frames++;
    this.workMs += workMs;
    const now = performance.now();
    if (now < this.checkStart) {
      this.frames = 0;
      this.workMs = 0;
      return null;
    }
    const seconds = (now - this.checkStart) / 1000;
    if (seconds < CHECK_SECONDS) return null;
    const check: SpeedCheck = { fps: this.frames / seconds, workMs: this.workMs / this.frames, exhausted: false };
    this.checkStart = now;
    this.frames = 0;
    this.workMs = 0;

    // A pause in the app (lock screen, call) is not a slow phone
    const interrupted = seconds > CHECK_SECONDS * 2;
    if (interrupted || check.fps >= this.targetFps * 0.85) {
      this.slowChecks = 0;
      this.fpsBeforeStep = null;
    } else if (this.targetFps === 60) {
      // The processor alone needs longer than a frame: waiting or fewer pixels won't change that
      if (check.workMs > 1000 / 60) this.holdAt30();
      else if (++this.slowChecks >= PATIENCE_AT_60) this.easeOffFrom60(check.fps);
    } else if (this.ratioStep < PIXEL_RATIOS.length - 1) {
      this.setRatioStep(this.ratioStep + 1);
    } else {
      check.exhausted = true;
    }
    return check;
  }

  /** Fewer pixels first. If that doesn't help (busy processor, Low Power Mode), a sharp 30 fps instead. */
  private easeOffFrom60(fps: number): void {
    this.slowChecks = 0;
    const helped = this.fpsBeforeStep === null || fps >= this.fpsBeforeStep + WORTHWHILE_FPS;
    if (helped && this.ratioStep < LAST_STEP_AT_60) {
      this.fpsBeforeStep = fps;
      this.setRatioStep(this.ratioStep + 1);
      return;
    }
    this.holdAt30();
  }

  private holdAt30(): void {
    this.slowChecks = 0;
    this.fpsBeforeStep = null;
    this.targetFps = 30;
    this.setRatioStep(0);
  }

  private setRatioStep(step: number): void {
    this.ratioStep = step;
    this.onPixelRatio(this.pixelRatio);
  }
}
