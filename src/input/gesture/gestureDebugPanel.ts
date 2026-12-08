import { PlayerId } from '../../types';
import { GestureController } from './gestureController';
import {
  GestureControlConfig,
  GestureDebugEvent,
  PlayerGestureSnapshot,
  TriggeredGestureBadge,
} from './gestureTypes';

interface ScopeSample {
  tMs: number;
  walkRatio: number;
  footLiftCm: number;
  stepFrequency: number;
  stepTriggered: boolean;
  squatRatio: number;
  leanDeg: number;
  dashScore: number;
  downVel: number;
  xConv: number;
  parallelVel: number;
  action: TriggeredGestureBadge | null;
}

const MAX_SCOPE_SAMPLES = 150; // ~5 seconds at 30 FPS

/**
 * Renders the Under-the-Hood Gesture Debug Lab:
 * 1. 3-Track Real-Time Oscilloscope (Legs, Torso Lean/Dash, 2-Hand Wrist Slashes) with threshold lines
 * 2. Live Numeric Gate & Threshold Breakdown Matrix (showing exact values vs gates)
 * 3. Trigger & Near-Miss Diagnostic Event Log
 * 4. Freeze / Inspect mode ([Key: B] or button) + Copy JSON Debug Report
 */
export class GestureDebugPanel {
  private gesture: GestureController;
  private getMoveSpeedMax: () => number;
  private scopeCanvas: HTMLCanvasElement;
  private scopeCtx: CanvasRenderingContext2D;
  private matrixEl: HTMLElement;
  private logEl: HTMLElement;

  private inspectedPlayer: PlayerId = 0;
  private frozen = false;
  private history: [ScopeSample[], ScopeSample[]] = [[], []];
  private lastSamplePushMs = 0;
  private lastActionLogged: [string, string] = ['', ''];
  private lastStepCountLogged: [number, number] = [0, 0];
  private lastRenderedEventId = -1;
  private frozenSnapshot: PlayerGestureSnapshot | null = null;

  constructor(
    gesture: GestureController,
    scopeCanvas: HTMLCanvasElement,
    matrixEl: HTMLElement,
    logEl: HTMLElement,
    getMoveSpeedMax: () => number = () => 370
  ) {
    this.gesture = gesture;
    this.getMoveSpeedMax = getMoveSpeedMax;
    this.scopeCanvas = scopeCanvas;
    const ctx = scopeCanvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for debug oscilloscope');
    this.scopeCtx = ctx;
    this.matrixEl = matrixEl;
    this.logEl = logEl;
  }

  public setInspectedPlayer(pid: PlayerId): void {
    this.inspectedPlayer = pid;
    this.frozenSnapshot = null;
  }

  public getInspectedPlayer(): PlayerId {
    return this.inspectedPlayer;
  }

  public isFrozen(): boolean {
    return this.frozen;
  }

  public toggleFreeze(nowMs = performance.now()): boolean {
    this.frozen = !this.frozen;
    if (this.frozen) {
      this.frozenSnapshot = this.gesture.getSnapshots(nowMs)[this.inspectedPlayer];
    } else {
      this.frozenSnapshot = null;
    }
    return this.frozen;
  }

  public clearHistory(): void {
    this.history = [[], []];
    this.lastStepCountLogged = [0, 0];
    this.gesture.clearDebugEvents();
    this.lastRenderedEventId = -1;
    this.logEl.innerHTML =
      '<div class="debug-log-empty">Perform gestures to see live triggers &amp; near-miss diagnostics...</div>';
  }

  public buildDebugReportJson(): string {
    const snaps = this.gesture.getSnapshots();
    const report = {
      capturedAt: new Date().toISOString(),
      cameraStatus: this.gesture.getStatus(),
      config: this.gesture.getConfig(),
      inspectedPlayer: this.inspectedPlayer,
      currentSnapshot: this.frozenSnapshot ?? snaps[this.inspectedPlayer],
      recentEvents: this.gesture.getDebugEvents().slice(-30),
    };
    return JSON.stringify(report, null, 2);
  }

  public update(nowMs: number, renderVisibleDom = true): void {
    const snaps = this.gesture.getSnapshots(nowMs);

    // Record ~30Hz samples into rolling oscilloscope buffer when not frozen
    if (!this.frozen && nowMs - this.lastSamplePushMs >= 30) {
      this.lastSamplePushMs = nowMs;
      for (const pid of [0, 1] as PlayerId[]) {
        const s = snaps[pid];
        const dbg = s.debug;
        const downVel = Math.max(0, Math.min(dbg.vL.y, dbg.vR.y));
        const sameHoriz =
          dbg.vL.x * dbg.vR.x > 0
            ? Math.min(Math.abs(dbg.vL.x), Math.abs(dbg.vR.x))
            : 0;

        const actionKey = s.lastAction ? `${s.lastAction}@${s.lastActionTimestamp}` : '';
        let risingAction: TriggeredGestureBadge | null = null;
        if (s.lastAction && actionKey !== this.lastActionLogged[pid]) {
          this.lastActionLogged[pid] = actionKey;
          risingAction = s.lastAction;
        }

        let stepTriggered = false;
        if (dbg.stepCount > this.lastStepCountLogged[pid]) {
          stepTriggered = this.lastStepCountLogged[pid] > 0 || dbg.stepCount === 1;
          this.lastStepCountLogged[pid] = dbg.stepCount;
        } else if (dbg.stepCount < this.lastStepCountLogged[pid]) {
          this.lastStepCountLogged[pid] = dbg.stepCount;
        }

        const buf = this.history[pid];
        buf.push({
          tMs: nowMs,
          walkRatio: s.walkSpeedRatio,
          footLiftCm: dbg.footLiftCm,
          stepFrequency: s.stepFrequency,
          stepTriggered,
          squatRatio: s.squatBrakeRatio,
          leanDeg: dbg.centeredLeanDeg,
          dashScore: s.forwardLeanScore,
          downVel,
          xConv: Math.max(0, dbg.xConvergence),
          parallelVel: sameHoriz,
          action: risingAction,
        });
        if (buf.length > MAX_SCOPE_SAMPLES) {
          buf.shift();
        }
      }
    }

    if (!this.gesture.isDebugMode() || !renderVisibleDom) return;

    const activeSnap = this.frozen && this.frozenSnapshot
      ? this.frozenSnapshot
      : snaps[this.inspectedPlayer];
    const cfg = this.gesture.getConfig();

    this.renderOscilloscope(this.history[this.inspectedPlayer], cfg);
    this.renderNumericMatrix(activeSnap, cfg);
    if (!this.frozen) {
      this.renderEventLog(this.gesture.getDebugEvents());
    }
  }

  private renderOscilloscope(
    samples: ScopeSample[],
    cfg: GestureControlConfig
  ): void {
    const rect = this.scopeCanvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(280, Math.floor((rect.width || 480) * dpr));
    const targetH = Math.max(150, Math.floor((rect.height || 186) * dpr));
    if (this.scopeCanvas.width !== targetW || this.scopeCanvas.height !== targetH) {
      this.scopeCanvas.width = targetW;
      this.scopeCanvas.height = targetH;
    }

    const ctx = this.scopeCtx;
    const w = this.scopeCanvas.width;
    const h = this.scopeCanvas.height;
    const pad = 4 * dpr;
    const gap = 4 * dpr;
    const trackH = (h - pad * 2 - gap * 2) / 3;

    ctx.save();
    ctx.fillStyle = '#0a0e16';
    ctx.fillRect(0, 0, w, h);

    const fontPx = Math.max(9, Math.round(9.5 * dpr));
    ctx.font = `700 ${fontPx}px monospace`;

    // --- TRACK 1: WALK & SQUAT (Foot Raise vs feet_raise_threshold, Move Speed 0..max, Squat Brake) ---
    const y1 = pad;
    const liftScaleCm = Math.max(30, cfg.feetRaiseThresholdCm * 1.65);
    const liftGateRatio = Math.min(0.95, cfg.feetRaiseThresholdCm / liftScaleCm);
    this.drawTrackBox(
      y1,
      trackH,
      w,
      `1. WALK/SQUAT: Lift(cyn, ≥${Math.round(cfg.feetRaiseThresholdCm)}cm) · MoveSpd(grn) · Squat(amb)`
    );
    // feet_raise_threshold gate line (cyan)
    this.drawThresholdLine(
      y1 + trackH * (1 - liftGateRatio),
      w,
      'rgba(76, 201, 240, 0.45)'
    );
    this.plotCurve(
      samples,
      y1,
      trackH,
      w,
      (s) => Math.min(1, s.footLiftCm / liftScaleCm),
      'rgba(76, 201, 240, 0.72)',
      1.35 * dpr
    );
    this.plotCurve(samples, y1, trackH, w, (s) => s.walkRatio, '#80ed99', 1.9 * dpr);
    this.plotCurve(
      samples,
      y1,
      trackH,
      w,
      (s) => Math.min(1, s.squatRatio / 1.5),
      '#ffd166',
      1.6 * dpr
    );

    // Draw qualified step tick marks along top of Track 1
    if (samples.length > 1) {
      const plotW = w - pad * 2;
      ctx.save();
      ctx.strokeStyle = '#80ed99';
      ctx.lineWidth = 1.6 * dpr;
      for (let i = 0; i < samples.length; i++) {
        if (!samples[i].stepTriggered) continue;
        const sx = pad + (i / (MAX_SCOPE_SAMPLES - 1)) * plotW;
        ctx.beginPath();
        ctx.moveTo(sx, y1 + 2 * dpr);
        ctx.lineTo(sx, y1 + 9 * dpr);
        ctx.stroke();
      }
      ctx.restore();
    }

    // --- TRACK 2: TORSO / STEER (Steer Angle -32..+32° & Forward Dash Score 0..1.4) ---
    const y2 = y1 + trackH + gap;
    const steerTag = cfg.rotateMode === 'steering-wheel' ? 'Wheel°' : 'BodySteer°';
    const effDz =
      cfg.rotateMode === 'steering-wheel'
        ? cfg.wheelDeadzoneDeg
        : cfg.leanDeadzoneDeg;
    this.drawTrackBox(y2, trackH, w, `2. STEER/DASH: ${steerTag}(blu) · FwdDash(mint, gate=1.0)`);
    // Shaded deadzone around center
    const dzFrac = Math.min(0.45, effDz / 64);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fillRect(
      pad,
      y2 + trackH * (0.5 - dzFrac),
      w - pad * 2,
      trackH * dzFrac * 2
    );
    // Dash 1.0 trigger threshold line
    const dashGateY = y2 + trackH * (1 - 1.0 / 1.4);
    this.drawThresholdLine(dashGateY, w, 'rgba(128, 237, 153, 0.5)');
    this.plotCurve(
      samples,
      y2,
      trackH,
      w,
      (s) => Math.max(0, Math.min(1, 0.5 + s.leanDeg / 64)),
      '#4cc9f0',
      1.7 * dpr
    );
    this.plotCurve(
      samples,
      y2,
      trackH,
      w,
      (s) => Math.min(1, s.dashScore / 1.4),
      '#80ffdb',
      1.9 * dpr
    );

    // --- TRACK 3: WRISTS (DownVel, X-Convergence, Parallel Diagonal Vel) ---
    const y3 = y2 + trackH + gap;
    const invSens = 1 / Math.max(0.5, Math.min(2.0, cfg.slashSensitivity));
    this.drawTrackBox(y3, trackH, w, '3. WRISTS: DownV(yel) · X-Conv(cyn) · DiagV(red)');
    // Downward velocity gate (1.5 * invSens / 4.0)
    const downGateY = y3 + trackH * (1 - Math.min(0.95, (1.5 * invSens) / 4.0));
    this.drawThresholdLine(downGateY, w, 'rgba(255, 224, 102, 0.4)');
    this.plotCurve(
      samples,
      y3,
      trackH,
      w,
      (s) => Math.min(1, s.downVel / 4.0),
      '#ffe066',
      1.6 * dpr
    );
    this.plotCurve(
      samples,
      y3,
      trackH,
      w,
      (s) => Math.min(1, s.xConv / 1.2),
      '#4cc9f0',
      1.8 * dpr
    );
    this.plotCurve(
      samples,
      y3,
      trackH,
      w,
      (s) => Math.min(1, s.parallelVel / 3.5),
      '#ff5964',
      1.8 * dpr
    );

    // Draw vertical trigger markers across tracks
    if (samples.length > 1) {
      const plotW = w - pad * 2;
      for (let i = 0; i < samples.length; i++) {
        const act = samples[i].action;
        if (!act) continue;
        const x = pad + (i / (MAX_SCOPE_SAMPLES - 1)) * plotW;
        const color =
          act === 'MELEE'
            ? '#ff5964'
            : act === 'DART'
              ? '#4cc9f0'
              : act === 'DASH'
                ? '#80ed99'
                : '#ffd166';
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.4 * dpr;
        ctx.beginPath();
        ctx.moveTo(x, pad);
        ctx.lineTo(x, h - pad);
        ctx.stroke();

        ctx.fillStyle = color;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(act[0], x, h - pad - 2);
      }
    }

    if (this.frozen) {
      ctx.fillStyle = 'rgba(255, 209, 102, 0.92)';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'top';
      ctx.fillText('FROZEN [B]', w - pad - 6, y1 + 4);
    }

    ctx.restore();
  }

  private drawTrackBox(
    y: number,
    h: number,
    w: number,
    title: string
  ): void {
    const ctx = this.scopeCtx;
    ctx.fillStyle = '#101623';
    ctx.fillRect(4, y, w - 8, h);
    ctx.strokeStyle = '#1f2a40';
    ctx.lineWidth = 1;
    ctx.strokeRect(4, y, w - 8, h);

    ctx.fillStyle = 'rgba(148, 163, 184, 0.88)';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(title, 9, y + 3);
  }

  private drawThresholdLine(y: number, w: number, color: string): void {
    const ctx = this.scopeCtx;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(6, y);
    ctx.lineTo(w - 6, y);
    ctx.stroke();
    ctx.restore();
  }

  private plotCurve(
    samples: ScopeSample[],
    yTop: number,
    trackH: number,
    w: number,
    valueFn: (s: ScopeSample) => number,
    color: string,
    lineWidth: number
  ): void {
    if (samples.length < 2) return;
    const ctx = this.scopeCtx;
    const pad = 6;
    const plotW = w - pad * 2;
    const innerH = trackH - 6;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const v = Math.max(0, Math.min(1, valueFn(samples[i])));
      const x = pad + (i / (MAX_SCOPE_SAMPLES - 1)) * plotW;
      const y = yTop + trackH - 3 - v * innerH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  private renderNumericMatrix(
    snap: PlayerGestureSnapshot,
    cfg: GestureControlConfig
  ): void {
    const d = snap.debug;
    const invSens = 1 / Math.max(0.5, Math.min(2.0, cfg.slashSensitivity));
    const pill = (ok: boolean, yes: string, no = yes) =>
      `<span class="dbg-pill ${ok ? 'ok' : 'dim'}">${ok ? yes : no}</span>`;
    const warnPill = (warn: boolean, text: string) =>
      warn ? `<span class="dbg-pill warn">${text}</span>` : '';

    if (!snap.tracked) {
      const statusHint =
        d.presenceFrames > 0 && !d.presenceLocked
          ? ` · Confirming human presence <b>${d.presenceFrames}/${d.presenceRequiredFrames} frames</b>`
          : d.lastRejectReason
            ? ` · Filtered background noise: <b>${d.lastRejectReason}</b>`
            : '';
      this.matrixEl.innerHTML = `<div class="debug-untracked-msg">Player ${
        snap.playerId + 1
      } not locked in zone [${snap.zoneBounds[0]}..${
        snap.zoneBounds[1]
      }] (min conf ≥${Math.round(
        cfg.minPoseConfidence * 100
      )}%)${statusHint}. Step into view so full body (head to ankles) is visible.</div>`;
      return;
    }

    const reqDownVy = (1.5 * invSens).toFixed(2);
    const reqSlashVx = (1.2 * invSens).toFixed(2);
    const reqXConv = (0.42 * invSens).toFixed(2);
    const turnDir =
      Math.abs(snap.angularVelocity) < 0.05
        ? 'DEADZONE'
        : snap.angularVelocity < 0
          ? `CCW ${(snap.angularVelocity * (180 / Math.PI)).toFixed(0)}°/s`
          : `CW +${(snap.angularVelocity * (180 / Math.PI)).toFixed(0)}°/s`;

    this.matrixEl.innerHTML = `
      <div class="dbg-row">
        <span class="dbg-label">Baseline</span>
        <span class="dbg-vals">
          conf <b>${(d.confidence * 100).toFixed(0)}%</b> (≥${Math.round(cfg.minPoseConfidence * 100)}%) · torso <b>${d.torsoHeight.toFixed(2)}</b>/${d.baseTorsoHeight.toFixed(2)} · sw <b>${d.shoulderWidth.toFixed(2)}</b>/${d.baseShoulderWidth.toFixed(2)}
          ${pill(d.presenceLocked, 'HumanLock✓')}
          ${pill(snap.fullBodyVisible, 'FullBody✓', 'LegsLowVis!')}
          ${pill(d.adaptingBaseline, 'AutoCal', 'BaseFixed')}
        </span>
      </div>
      <div class="dbg-row">
        <span class="dbg-label">Walk→Move</span>
        <span class="dbg-vals">
          lift <b>${d.footLiftCm.toFixed(1)}cm</b> (≥${d.feetRaiseThresholdCm.toFixed(0)}cm) ${pill(d.footLiftCm >= d.feetRaiseThresholdCm, 'Step✓', 'Low')} · freq <b>${d.stepFrequency.toFixed(2)}Hz</b> × gain <b>${Math.round(cfg.moveGain)}</b> → <b>${Math.round(Math.min(cfg.moveGain * d.stepFrequency, this.getMoveSpeedMax()))}/${Math.round(this.getMoveSpeedMax())} px/s</b>
          ${
            cfg.moveGain * d.stepFrequency >= this.getMoveSpeedMax() &&
            this.getMoveSpeedMax() > 0
              ? warnPill(true, 'MAX CAP')
              : `(${Math.round(snap.walkSpeedRatio * 100)}%)`
          }
        </span>
      </div>
      <div class="dbg-row">
        <span class="dbg-label">Squat→Brk</span>
        <span class="dbg-vals">
          knees <b>${Math.round(d.effKneeL)}°/${Math.round(d.effKneeR)}°</b> · comp <b>${(d.legCompression * 100).toFixed(0)}%</b> · dropV <b>${d.squatDropVel.toFixed(1)}/s</b>
          ${pill(d.legsVisible, 'LegsVis✓', 'LegsHidden!')}
          ${pill(d.feetPlanted, 'Planted✓', 'Unplanted')}
          ${pill(d.kneesSymmetric, 'Sym✓', 'Asym')} → <b>${snap.squatBrakeRatio.toFixed(2)}</b>
        </span>
      </div>
      <div class="dbg-row">
        <span class="dbg-label">${d.rotateMode === 'steering-wheel' ? 'Wheel→Turn' : 'Body→Turn'}</span>
        <span class="dbg-vals">
          ${
            d.rotateMode === 'steering-wheel'
              ? `wheel <b>${d.wheelAngleDeg >= 0 ? '+' : ''}${d.wheelAngleDeg.toFixed(1)}°</b> [dz ±${d.deadzoneDeg}°, max ±${d.maxLeanDeg}°, expo ${Math.round(cfg.wheelExpo * 100)}%] ${
                  d.wheelEngaged
                    ? pill(true, 'Engaged✓')
                    : warnPill(true, d.wheelBlockReason ?? 'Paused')
                } → <b>${turnDir}</b>`
              : `eff <b>${d.centeredLeanDeg >= 0 ? '+' : ''}${d.centeredLeanDeg.toFixed(1)}°</b> (tilt ${d.rawLeanDeg.toFixed(1)}° wt ${d.weightShiftDeg.toFixed(1)}° yaw ${d.torsoYawDeg.toFixed(1)}°) [±${d.deadzoneDeg}..${d.maxLeanDeg}°] ${warnPill(d.aimLockActive, 'AimLock')} → <b>${turnDir}</b>`
          }
        </span>
      </div>
      <div class="dbg-row">
        <span class="dbg-label">2H Slash</span>
        <span class="dbg-vals">
          vL(<b>${d.vL.x.toFixed(1)},${d.vL.y.toFixed(1)}</b>) vR(<b>${d.vR.x.toFixed(1)},${d.vR.y.toFixed(1)}</b>) [vY&gt;${reqDownVy}, |vX|&gt;${reqSlashVx}]
          ${pill(d.bothMovingDown, 'Down✓', 'Down✗')}
          ${warnPill(d.slashCooldownMs > 0, `CD ${d.slashCooldownMs}ms`)}
        </span>
      </div>
      <div class="dbg-row">
        <span class="dbg-label">X vs Diag</span>
        <span class="dbg-vals">
          Dart X-conv <b>${d.xConvergence.toFixed(2)}</b> (&gt;${reqXConv}) · Melee cos <b>${d.parallelCosSim.toFixed(2)}</b> (&gt;0.68) gap <b>${d.wristGapRatio.toFixed(2)}x</b> (&lt;1.7x)
        </span>
      </div>
      <div class="dbg-row">
        <span class="dbg-label">Fwd→Dash</span>
        <span class="dbg-vals">
          ${
            !cfg.dashEnabled
              ? `<span class="dbg-pill dim">DISABLED</span>`
              : `score <b>${snap.forwardLeanScore.toFixed(2)}</b>/1.00 · 2D <b>${d.score2D.toFixed(2)}</b> · 3D <b>${d.pitchDeltaDeg.toFixed(1)}°</b> ${pill(d.dashArmed, 'Armed✓', 'Reset<0.45')} ${warnPill(d.squatGuardActive, 'SquatGuard')} ${warnPill(d.slashGuardActive, 'SlashGuard')}`
          }
        </span>
      </div>
    `;
  }

  private renderEventLog(events: readonly GestureDebugEvent[]): void {
    if (events.length === 0) return;
    const latest = events[events.length - 1];
    if (latest.id === this.lastRenderedEventId) return;
    this.lastRenderedEventId = latest.id;

    const recent = events.slice(-18).reverse();
    this.logEl.innerHTML = recent
      .map((ev) => {
        const sec = (ev.timestampMs / 1000).toFixed(1);
        const cls =
          ev.kind === 'TRIGGER'
            ? 'ev-trigger'
            : ev.kind === 'NEAR_MISS'
              ? 'ev-nearmiss'
              : 'ev-cal';
        return `<div class="debug-log-item ${cls}">
          <span class="ev-meta">${sec}s P${ev.playerId + 1}</span>
          <span class="ev-text">${ev.summary}</span>
        </div>`;
      })
      .join('');
  }
}
