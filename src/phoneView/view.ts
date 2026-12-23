import { DEFAULT_CONFIG } from '../config';
import { GameEngine } from '../engine';
import type { PlayerId, PlayerState } from '../types';
import { useMobileCatModels } from '../render3d/catGlbRig';
import { createPlushRenderer3D } from '../render3d/index';
import type { IRenderer3D } from '../render3d/prefs';
import { getSideColor } from '../ui/players';
import { EngineMirror } from './mirror';
import type { ViewMessage } from './protocol';

/** Resolution steps, sharpest first. The view steps down when the phone can't keep up. */
const PIXEL_RATIOS = [1.5, 1.25, 1];
const CHECK_SECONDS = 2;
/** At 60 fps the picture gets no blurrier than this step; a phone that needs more does better at a sharp 30. */
const LAST_STEP_AT_60 = 1;
/** Slow checks in a row before 60 fps is given up or made less sharp: one can be a hiccup. */
const PATIENCE_AT_60 = 2;
/** A blurrier picture has to win this many fps, or the pixels were not what held the phone back. */
const WORTHWHILE_FPS = 4;
/** Below this at the lowest resolution the plain controller is the better experience. */
const HOPELESS_FPS = 16;
const HOPELESS_CHECKS = 3;
/** Cat heads keep clear of the screen edges, the top bar, and the badge and pause button at the left (CSS px). */
const ARROW_INSET = { side: 34, top: 68, topLeft: 114, bottom: 34 };
/** A cat's head is this wide (CSS px), times the scale for how far away the cat is (world units). */
const ARROW_SIZE = 36;
const ARROW_NEAR = { dist: 450, scale: 1.25 };
const ARROW_FAR = { dist: 1100, scale: 0.8 };

interface Point {
  x: number;
  y: number;
}

/** The closed line the cat heads sit on. Positions along it are in CSS px from the first corner. */
class ArrowTrack {
  private readonly sides: { from: Point; to: Point; start: number; length: number }[] = [];
  private readonly length: number;

  constructor(corners: Point[]) {
    let start = 0;
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % corners.length];
      const length = Math.hypot(to.x - from.x, to.y - from.y);
      this.sides.push({ from, to, start, length });
      start += length;
    });
    this.length = start;
  }

  public nearest(p: Point): number {
    let best = Infinity;
    let along = 0;
    for (const { from, to, start, length } of this.sides) {
      if (length === 0) continue;
      const dx = (to.x - from.x) / length;
      const dy = (to.y - from.y) / length;
      const t = Math.min(length, Math.max(0, (p.x - from.x) * dx + (p.y - from.y) * dy));
      const d = Math.hypot(from.x + dx * t - p.x, from.y + dy * t - p.y);
      if (d >= best) continue;
      best = d;
      along = start + t;
    }
    return along;
  }

  public point(along: number): Point {
    const s = ((along % this.length) + this.length) % this.length;
    const side = this.sides.find((c) => s <= c.start + c.length) ?? this.sides[0];
    const t = side.length === 0 ? 0 : (s - side.start) / side.length;
    return {
      x: side.from.x + (side.to.x - side.from.x) * t,
      y: side.from.y + (side.to.y - side.from.y) * t,
    };
  }

  /** Slides heads along the line until none covers another. */
  public spread(heads: { along: number; scale: number }[]): void {
    if (heads.length < 2) return;
    heads.sort((a, b) => a.along - b.along);
    for (let pass = 0; pass < 12; pass++) {
      for (let i = 0; i < heads.length; i++) {
        const a = heads[i];
        const b = heads[(i + 1) % heads.length];
        const lap = i === heads.length - 1 ? this.length : 0;
        if (b.along + lap - a.along > this.length / 2) continue;
        // Straight across, not along the line: that is shorter around a corner
        const from = this.point(a.along);
        const to = this.point(b.along);
        const gap = Math.hypot(to.x - from.x, to.y - from.y);
        const overlap = (ARROW_SIZE * (a.scale + b.scale)) / 2 + 6 - gap;
        if (overlap <= 0) continue;
        a.along -= overlap / 2;
        b.along += overlap / 2;
      }
    }
  }
}

/** The match to draw: the big screen's (`EngineMirror`), or one that runs on this phone. */
export interface ViewSource {
  readonly engine: GameEngine;
  /** How far the picture trails the big screen. */
  readonly delayMs?: number;
  /** Called before each picture. */
  advance(now: number, dt: number): void;
}

export interface PhoneGameViewOptions {
  stage: HTMLElement;
  getPlayerId: () => PlayerId | null;
  /** First picture is on screen / the match left the screen. */
  onShown: (shown: boolean) => void;
  /** The map or a cat is loading (0..1), so the picture stands still; null = all there. */
  onLoading: (progress: number | null, map: string) => void;
  onStats: (text: string) => void;
  /** The phone is too slow, its browser took the graphics away, or a file did not arrive. */
  onFailed: (reason: 'slow' | 'lost' | 'load') => void;
  /** Before each picture, once the match moved on. */
  onFrame?: (engine: GameEngine) => void;
  /** Plays the big screen's sounds on this phone too. */
  sounds?: ConstructorParameters<typeof GameEngine>[1];
  /** There is no plain controller to fall back to: draw on, however slow. */
  neverGiveUp?: boolean;
}

/** Phone side of the game view: draws a close-up of this player's cat. */
export class PhoneGameView {
  private source: ViewSource | null = null;
  private mirror: EngineMirror | null = null;
  private renderer: IRenderer3D | null = null;
  private frame = 0;
  private lastFrameAt = 0;
  private shown = false;
  private loading = false;
  /** The game keeps running, but another screen hides the picture: don't draw. */
  public covered = false;
  private targetFps = 60;
  /** What the player asked for; every match starts with it, even if the last one had to slow down. */
  private wantedFps = 60;
  /** Speed before the picture was made less sharp, to see whether that helped. */
  private fpsBeforeStep: number | null = null;
  private ratioStep = 0;
  /** Notch and home bar, from the page's safe-area padding. */
  private safe = { left: 0, right: 0, bottom: 0 };
  /** Centre of the buttons, from the safe area's right and bottom edge, and how far they reach. */
  private keys = { right: 0, bottom: 0, reach: 0 };
  private readonly arrows = new Map<PlayerId, HTMLElement>();

  private checkStart = 0;
  private checkFrames = 0;
  private checkWorkMs = 0;
  private slowChecks = 0;

  constructor(private readonly options: PhoneGameViewOptions) {
    useMobileCatModels();
    if (import.meta.env.DEV) (window as unknown as { __kittyPhoneView: unknown }).__kittyPhoneView = this;
  }

  /**
   * Loads the map and cats of a match and compiles their shaders before anyone needs to see them. A
   * match that starts in the meantime takes over.
   */
  public prepare(
    engine = new GameEngine({ ...DEFAULT_CONFIG }),
    onProgress: (progress: number) => void = () => {}
  ): Promise<void> {
    const renderer = (this.renderer ??= this.createRenderer(engine));
    return new Promise((resolve, reject) => {
      const draw = (): void => {
        if (this.renderer !== renderer || this.source) return resolve();
        const state = renderer.render(engine);
        if (state === 'failed') return reject(new Error('A map or cat did not load'));
        if (state === 'loading') {
          onProgress(renderer.loadProgress);
          requestAnimationFrame(draw);
          return;
        }
        resolve();
      };
      requestAnimationFrame(draw);
    });
  }

  public receive(msg: ViewMessage): void {
    const now = performance.now();
    if (msg.k === 'd') {
      this.mirror?.receive(msg, now);
      return;
    }
    if (msg.k !== 'key') {
      this.stop();
      return;
    }
    if (this.mirror) this.mirror.restart(msg);
    else this.mirror = new EngineMirror(msg, now, this.options.sounds);
    this.play(this.mirror);
  }

  public play(source: ViewSource): void {
    this.source = source;
    this.renderer ??= this.createRenderer(source.engine);
    if (!this.frame) {
      this.lastFrameAt = 0;
      this.targetFps = this.wantedFps;
      this.fpsBeforeStep = null;
      this.resetChecks();
      this.frame = requestAnimationFrame(this.loop);
    }
  }

  /** 60 fps looks smooth; 30 saves battery and keeps the phone cooler. */
  public toggleFps(): void {
    this.targetFps = this.wantedFps = this.targetFps === 30 ? 60 : 30;
    this.fpsBeforeStep = null;
    this.resetChecks();
  }

  /** Where a spot in the room is in the picture (CSS px). */
  public project(x: number, y: number, z = 0): Point | null {
    return this.renderer?.projectTestPoint(x, y, z) ?? null;
  }

  /** Match over or menu open on the big screen: stop drawing but stay loaded. */
  public stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.setShown(false);
  }

  public dispose(): void {
    this.stop();
    const canvas = this.options.stage.querySelector<HTMLCanvasElement>('.r3d-webgl-canvas');
    canvas?.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer?.dispose();
    // iOS keeps the memory of a dropped canvas for a long time unless its context is released
    canvas?.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext();
    this.renderer = null;
    this.source = null;
    this.mirror = null;
    for (const el of this.arrows.values()) el.remove();
    this.arrows.clear();
  }

  private createRenderer(engine: GameEngine): IRenderer3D {
    const { stage, getPlayerId } = this.options;
    const renderer = createPlushRenderer3D(stage, engine, 'phone', { followPlayer: getPlayerId });
    renderer.setMaxPixelRatio(PIXEL_RATIOS[this.ratioStep]);
    stage
      .querySelector('.r3d-webgl-canvas')
      ?.addEventListener('webglcontextlost', this.onContextLost);
    return renderer;
  }

  private readonly onContextLost = (): void => {
    this.stop();
    this.options.onFailed('lost');
  };

  private setShown(shown: boolean): void {
    if (this.shown === shown) return;
    this.shown = shown;
    this.options.onShown(shown);
  }

  private readonly loop = (now: number): void => {
    this.frame = requestAnimationFrame(this.loop);
    // Half a 60 Hz frame of slack, so 30 fps lands on every second frame
    if (now - this.lastFrameAt < 1000 / this.targetFps - 8) return;
    const { source, renderer } = this;
    if (!source || !renderer) return;
    const dt = this.lastFrameAt ? Math.min(0.1, (now - this.lastFrameAt) / 1000) : 0;
    this.lastFrameAt = now;

    const start = performance.now();
    source.advance(start, dt);
    this.options.onFrame?.(source.engine);
    if (this.covered) {
      this.checkStart = start + 1000;
      return;
    }
    const state = renderer.render(source.engine);
    if (state === 'failed') {
      this.stop();
      this.options.onFailed('load');
      return;
    }
    const map = source.engine.arena.id;
    if (state === 'loading') {
      this.loading = true;
      this.options.onLoading(renderer.loadProgress, map);
      return;
    }
    if (this.loading || !this.shown) {
      this.loading = false;
      this.options.onLoading(null, map);
      this.resetChecks();
    }
    this.updateArrows(source.engine, renderer);
    if (!this.shown) {
      this.setShown(true);
      return;
    }
    this.checkFrames++;
    this.checkWorkMs += performance.now() - start;
    this.checkSpeed();
  };

  private readSafeArea(): void {
    const style = getComputedStyle(this.options.stage.parentElement!);
    const px = (name: string) => parseFloat(style.getPropertyValue(name)) || 0;
    this.safe = { left: px('padding-left'), right: px('padding-right'), bottom: px('padding-bottom') };
    this.keys = { right: px('--keys-right'), bottom: px('--keys-bottom'), reach: px('--keys-reach') };
  }

  private resetChecks(): void {
    this.readSafeArea();
    // Skip the first second: shaders and textures are still settling
    this.checkStart = performance.now() + 1000;
    this.checkFrames = 0;
    this.checkWorkMs = 0;
    this.slowChecks = 0;
  }

  private checkSpeed(): void {
    const now = performance.now();
    if (now < this.checkStart) {
      this.checkFrames = 0;
      this.checkWorkMs = 0;
      return;
    }
    const seconds = (now - this.checkStart) / 1000;
    if (seconds < CHECK_SECONDS) return;
    const fps = this.checkFrames / seconds;
    const work = this.checkWorkMs / Math.max(1, this.checkFrames);
    // A pause in the app (lock screen, call) is not a slow phone
    const interrupted = seconds > CHECK_SECONDS * 2;
    this.checkStart = now;
    this.checkFrames = 0;
    this.checkWorkMs = 0;
    this.readSafeArea(); // the phone may have been turned around

    const delay = this.source?.delayMs;
    this.options.onStats(
      [
        `${Math.round(fps)}/${this.targetFps} fps`,
        `${work.toFixed(0)} ms`,
        ...(delay === undefined ? [] : [`+${Math.round(delay)} ms`]),
        `${PIXEL_RATIOS[this.ratioStep]}x`,
      ].join(' · ')
    );
    if (interrupted || fps >= this.targetFps * 0.85) {
      this.slowChecks = 0;
      this.fpsBeforeStep = null;
    } else if (this.targetFps === 60) {
      if (++this.slowChecks >= PATIENCE_AT_60) this.easeOffFrom60(fps);
    } else if (this.ratioStep < PIXEL_RATIOS.length - 1) {
      this.setRatioStep(this.ratioStep + 1);
    } else if (!this.options.neverGiveUp && fps < HOPELESS_FPS && ++this.slowChecks >= HOPELESS_CHECKS) {
      this.stop();
      this.options.onFailed('slow');
    }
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
    this.fpsBeforeStep = null;
    this.targetFps = 30;
    this.setRatioStep(0);
  }

  private setRatioStep(step: number): void {
    this.ratioStep = step;
    this.renderer!.setMaxPixelRatio(PIXEL_RATIOS[step]);
  }

  /** Shows the heads of cats outside the close-up at the screen edge, so nobody gets jumped from nowhere. */
  private updateArrows(engine: GameEngine, renderer: IRenderer3D): void {
    const { stage, getPlayerId } = this.options;
    const ownId = getPlayerId();
    const own = ownId === null ? undefined : engine.players[ownId];
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    const heads: { p: PlayerState; mate: boolean; at: Point; along: number; scale: number }[] = [];
    const track = this.arrowTrack(w, h);
    // The match before this one may have had more cats
    for (const [id, el] of this.arrows) if (!engine.players[id]) el.hidden = true;
    for (const p of engine.players) {
      const mate = p.team !== null && p.team === own?.team;
      // A head must not give away which of Yolo's shadow clones is the real cat
      const hidden =
        p.id === ownId || (p.hp <= 0 && !mate) || (!mate && p.skillActive === 'shadow-clones') ||
        engine.winnerId !== null;
      const at = hidden ? null : renderer.projectTestPoint(p.pos.x, p.pos.y, p.z + 30);
      if (!at || (at.x >= 0 && at.x <= w && at.y >= 0 && at.y <= h)) {
        const el = this.arrows.get(p.id);
        if (el) el.hidden = true;
        continue;
      }
      const away = own ? Math.hypot(p.pos.x - own.pos.x, p.pos.y - own.pos.y) : ARROW_FAR.dist;
      const far = Math.min(1, Math.max(0, (away - ARROW_NEAR.dist) / (ARROW_FAR.dist - ARROW_NEAR.dist)));
      heads.push({
        p, mate, at,
        along: track.nearest(at),
        scale: ARROW_NEAR.scale + (ARROW_FAR.scale - ARROW_NEAR.scale) * far,
      });
    }
    track.spread(heads);
    for (const { p, mate, at, along, scale } of heads) {
      const el = this.arrowOf(p);
      const { x, y } = track.point(along);
      el.hidden = false;
      el.classList.toggle('mate', mate);
      el.classList.toggle('down', p.hp <= 0);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(3)})`;
      const turn = Math.atan2(at.y - y, at.x - x);
      (el.firstElementChild as HTMLElement).style.transform = `rotate(${turn.toFixed(3)}rad)`;
    }
  }

  private arrowTrack(w: number, h: number): ArrowTrack {
    const left = this.safe.left + ARROW_INSET.side;
    const right = w - this.safe.right - ARROW_INSET.side;
    const bottom = h - this.safe.bottom - ARROW_INSET.bottom;
    // Buttons in the corner would cover the heads: go around them in a circle, 45° at a time
    const { keys } = this;
    // Pushed out so the straight lines between the points stay clear too
    const reach = (keys.reach + (ARROW_SIZE * ARROW_NEAR.scale) / 2) / Math.cos(Math.PI / 8);
    const at = { x: w - this.safe.right - keys.right, y: h - this.safe.bottom - keys.bottom };
    const inCorner = keys.reach > 0 && Math.abs(right - at.x) < reach && Math.abs(bottom - at.y) < reach;
    const corner = inCorner
      ? [
          { x: right, y: at.y - Math.sqrt(reach ** 2 - (right - at.x) ** 2) },
          { x: at.x, y: at.y - reach },
          { x: at.x - reach * Math.SQRT1_2, y: at.y - reach * Math.SQRT1_2 },
          { x: at.x - reach, y: at.y },
          { x: at.x - Math.sqrt(reach ** 2 - (bottom - at.y) ** 2), y: bottom },
        ].map(({ x, y }) => ({ x, y: Math.max(ARROW_INSET.top, y) }))
      : [{ x: right, y: bottom }];
    return new ArrowTrack([
      { x: left + 60, y: ARROW_INSET.top },
      { x: right, y: ARROW_INSET.top },
      ...corner,
      { x: left, y: bottom },
      { x: left, y: ARROW_INSET.topLeft },
    ]);
  }

  private arrowOf(p: PlayerState): HTMLElement {
    let el = this.arrows.get(p.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'view-arrow';
      el.style.setProperty('--size', `${ARROW_SIZE}px`);
      el.innerHTML = '<i></i><b></b>';
      this.options.stage.appendChild(el);
      this.arrows.set(p.id, el);
    }
    if (el.dataset.breed !== p.breed) {
      el.dataset.breed = p.breed;
      (el.lastElementChild as HTMLElement).style.backgroundImage = `url(/models/mobile/${p.breed}-portrait.webp)`;
    }
    el.style.setProperty('--arrow', getSideColor(p));
    return el;
  }
}
