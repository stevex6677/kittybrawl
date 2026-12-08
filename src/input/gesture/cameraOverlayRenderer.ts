import { Vec2 } from '../../types';
import {
  ActiveZoneSplit,
  GestureCameraStatus,
  PlayerGestureSnapshot,
  POSE_LANDMARK,
  SKELETON_CONNECTIONS,
} from './gestureTypes';

const P1_PRIMARY = '#ff5964';
const P1_ACCENT = '#ffe066';
const P2_PRIMARY = '#35a7ff';
const P2_ACCENT = '#80ffdb';

/**
 * Renders the mirrored selfie webcam preview, 1P/2P split tracking zone guides,
 * full-body skeletons, wrist slash trails, spine lean indicators, and triggered gesture badges.
 */
export class CameraOverlayRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D context unavailable for camera preview');
    this.ctx = ctx;
  }

  public render(
    video: HTMLVideoElement,
    status: GestureCameraStatus,
    zoneSplit: ActiveZoneSplit,
    snapshots: [PlayerGestureSnapshot, PlayerGestureSnapshot],
    nowMs: number,
    debugOverlay = false
  ): void {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(240, Math.floor((rect.width || 340) * dpr));
    const targetH = Math.max(150, Math.floor((rect.height || 192) * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;

    ctx.save();
    ctx.fillStyle = '#0c1018';
    ctx.fillRect(0, 0, w, h);

    if (status.state !== 'active' || video.videoWidth <= 0) {
      this.drawPlaceholderState(status, w, h);
      ctx.restore();
      return;
    }

    // 1. Draw mirrored video frame (letterboxed / cover-fitted cleanly)
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const scale = Math.min(w / vw, h / vh);
    const drawW = vw * scale;
    const drawH = vh * scale;
    const ox = (w - drawW) * 0.5;
    const oy = (h - drawH) * 0.5;

    ctx.save();
    ctx.translate(ox + drawW, oy);
    ctx.scale(-1, 1);
    ctx.globalAlpha = 0.86;
    ctx.drawImage(video, 0, 0, drawW, drawH);
    ctx.restore();

    // 2. Draw 1P Full Zone vs. 2P Half-Split Camera Tracking Zones
    this.drawZoneGuides(
      zoneSplit,
      snapshots,
      ox,
      oy,
      drawW,
      drawH,
      debugOverlay
    );

    // 3. Draw each tracked player's skeleton, wrist slash trails, and triggered badge
    this.drawPlayerOverlay(
      snapshots[0],
      P1_PRIMARY,
      P1_ACCENT,
      ox,
      oy,
      drawW,
      drawH,
      nowMs,
      debugOverlay
    );
    if (zoneSplit === 'split') {
      this.drawPlayerOverlay(
        snapshots[1],
        P2_PRIMARY,
        P2_ACCENT,
        ox,
        oy,
        drawW,
        drawH,
        nowMs,
        debugOverlay
      );
    }

    ctx.restore();
  }

  private drawPlaceholderState(
    status: GestureCameraStatus,
    w: number,
    h: number
  ): void {
    const ctx = this.ctx;
    ctx.fillStyle = '#94a3b8';
    ctx.font = `600 ${Math.round(Math.max(12, w * 0.036))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (status.state === 'loading') {
      ctx.fillStyle = '#ffd166';
      ctx.fillText(status.message, w * 0.5, h * 0.5);
    } else if (status.state === 'error') {
      ctx.fillStyle = '#ff5964';
      ctx.fillText(status.message, w * 0.5, h * 0.5);
    } else {
      ctx.fillText('Camera Off — Click "Enable Camera" above', w * 0.5, h * 0.5);
    }
  }

  private formatUntrackedZoneLabel(
    baseLabel: string,
    snap: PlayerGestureSnapshot,
    debugOverlay: boolean
  ): string {
    if (snap.debug.presenceFrames > 0 && !snap.debug.presenceLocked) {
      return `${baseLabel} · LOCKING ${snap.debug.presenceFrames}/${snap.debug.presenceRequiredFrames}`;
    }
    if (debugOverlay && snap.debug.lastRejectReason) {
      return `${baseLabel} · FILTERED (${snap.debug.lastRejectReason})`;
    }
    return baseLabel;
  }

  private drawZoneGuides(
    zoneSplit: ActiveZoneSplit,
    snapshots: [PlayerGestureSnapshot, PlayerGestureSnapshot],
    ox: number,
    oy: number,
    dw: number,
    dh: number,
    debugOverlay = false
  ): void {
    const ctx = this.ctx;
    const fontSize = Math.max(10, Math.round(dw * 0.032));
    ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textBaseline = 'top';

    if (zoneSplit === 'single') {
      // Full-frame P1 tracking zone border
      ctx.strokeStyle = snapshots[0].tracked
        ? 'rgba(255, 89, 100, 0.7)'
        : 'rgba(148, 163, 184, 0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(ox + 1, oy + 1, dw - 2, dh - 2);

      this.drawZonePill(
        ox + 8,
        oy + 8,
        snapshots[0].tracked
          ? 'P1 FULL ZONE · TRACKED'
          : this.formatUntrackedZoneLabel(
              'P1 FULL ZONE · STEP INTO VIEW',
              snapshots[0],
              debugOverlay
            ),
        P1_PRIMARY
      );
      return;
    }

    // 2-Player Split Camera Tracking Zones (Left Half = P1, Right Half = P2)
    const midX = ox + dw * 0.5;

    // Subtle left/right tint bands at top
    ctx.fillStyle = 'rgba(255, 89, 100, 0.14)';
    ctx.fillRect(ox, oy, dw * 0.5, Math.max(22, dh * 0.11));
    ctx.fillStyle = 'rgba(53, 167, 255, 0.14)';
    ctx.fillRect(midX, oy, dw * 0.5, Math.max(22, dh * 0.11));

    // Outer zone borders
    ctx.lineWidth = 2;
    ctx.strokeStyle = snapshots[0].tracked
      ? 'rgba(255, 89, 100, 0.78)'
      : 'rgba(255, 89, 100, 0.28)';
    ctx.strokeRect(ox + 1, oy + 1, dw * 0.5 - 2, dh - 2);

    ctx.strokeStyle = snapshots[1].tracked
      ? 'rgba(53, 167, 255, 0.78)'
      : 'rgba(53, 167, 255, 0.28)';
    ctx.strokeRect(midX + 1, oy + 1, dw * 0.5 - 2, dh - 2);

    // Prominent center split divider line
    ctx.save();
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(midX, oy);
    ctx.lineTo(midX, oy + dh);
    ctx.stroke();
    ctx.restore();

    this.drawZonePill(
      ox + 6,
      oy + 6,
      snapshots[0].tracked
        ? 'P1 LEFT ZONE'
        : this.formatUntrackedZoneLabel(
            'P1 LEFT (EMPTY)',
            snapshots[0],
            debugOverlay
          ),
      P1_PRIMARY
    );
    this.drawZonePill(
      midX + 6,
      oy + 6,
      snapshots[1].tracked
        ? 'P2 RIGHT ZONE'
        : this.formatUntrackedZoneLabel(
            'P2 RIGHT (EMPTY)',
            snapshots[1],
            debugOverlay
          ),
      P2_PRIMARY
    );
  }

  private drawZonePill(
    x: number,
    y: number,
    text: string,
    color: string
  ): void {
    const ctx = this.ctx;
    const padX = 6;
    const padY = 3;
    const metrics = ctx.measureText(text);
    const pillH = Math.max(16, (metrics.actualBoundingBoxAscent || 10) + padY * 2 + 2);
    const pillW = metrics.width + padX * 2;

    ctx.fillStyle = 'rgba(12, 16, 24, 0.78)';
    ctx.beginPath();
    ctx.roundRect(x, y, pillW, pillH, 4);
    ctx.fill();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.textAlign = 'left';
    ctx.fillText(text, x + padX, y + padY);
  }

  private drawPlayerOverlay(
    snap: PlayerGestureSnapshot,
    primaryColor: string,
    accentColor: string,
    ox: number,
    oy: number,
    dw: number,
    dh: number,
    nowMs: number,
    debugOverlay: boolean
  ): void {
    if (!snap.tracked || !snap.pose) return;
    const ctx = this.ctx;
    const lms = snap.pose.landmarks;

    const toPx = (pt: { x: number; y: number }): Vec2 => ({
      x: ox + pt.x * dw,
      y: oy + pt.y * dh,
    });

    if (debugOverlay) {
      this.drawDebugUnderlay(snap, ox, oy, dw, dh, toPx);
    }

    // 1. Draw glowing wrist slash trails
    this.drawWristTrail(snap.wristTrailL, accentColor, toPx);
    this.drawWristTrail(snap.wristTrailR, accentColor, toPx);

    // 2. Draw active rotation guide (Body Lean spine axis OR Virtual Steering Wheel)
    const ls = lms[POSE_LANDMARK.LEFT_SHOULDER];
    const rs = lms[POSE_LANDMARK.RIGHT_SHOULDER];
    const nose = lms[POSE_LANDMARK.NOSE];
    const lh = lms[POSE_LANDMARK.LEFT_HIP];
    const rh = lms[POSE_LANDMARK.RIGHT_HIP];
    const lw = lms[POSE_LANDMARK.LEFT_WRIST];
    const rw = lms[POSE_LANDMARK.RIGHT_WRIST];

    if (snap.debug.rotateMode === 'steering-wheel') {
      if (lw && rw && lw.visibility > 0.35 && rw.visibility > 0.35) {
        const pl = toPx(lw);
        const pr = toPx(rw);
        const cx = (pl.x + pr.x) * 0.5;
        const cy = (pl.y + pr.y) * 0.5;
        const wheelR = Math.max(16, Math.min(dw * 0.22, Math.hypot(pr.x - pl.x, pr.y - pl.y) * 0.5));

        ctx.save();
        if (snap.debug.wheelEngaged) {
          // Horizontal level neutral reference
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
          ctx.setLineDash([3, 3]);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(cx - wheelR, cy);
          ctx.lineTo(cx + wheelR, cy);
          ctx.stroke();
          ctx.setLineDash([]);

          // Virtual steering wheel rim & grip spoke
          const turning = Math.abs(snap.angularVelocity) > 0.1;
          ctx.strokeStyle = turning ? accentColor : 'rgba(255, 255, 255, 0.5)';
          ctx.lineWidth = turning ? 2.8 : 1.8;
          ctx.beginPath();
          ctx.arc(cx, cy, wheelR, 0, Math.PI * 2);
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(pl.x, pl.y);
          ctx.lineTo(pr.x, pr.y);
          ctx.stroke();
        } else if (debugOverlay && snap.debug.wheelBlockReason) {
          this.drawMiniDebugTag(
            cx,
            cy - 14,
            `Wheel: ${snap.debug.wheelBlockReason}`,
            '#94a3b8'
          );
        }
        ctx.restore();
      }
    } else if (ls && rs && lh && rh) {
      const hipPx = toPx({ x: (lh.x + rh.x) * 0.5, y: (lh.y + rh.y) * 0.5 });
      const upperPt =
        nose && nose.visibility > 0.4
          ? {
              x: 0.62 * ((ls.x + rs.x) * 0.5) + 0.38 * nose.x,
              y: 0.62 * ((ls.y + rs.y) * 0.5) + 0.38 * nose.y,
            }
          : { x: (ls.x + rs.x) * 0.5, y: (ls.y + rs.y) * 0.5 };
      const upperPx = toPx(upperPt);
      const spineLen = Math.hypot(upperPx.x - hipPx.x, upperPx.y - hipPx.y);

      // Vertical neutral reference tick
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(hipPx.x, hipPx.y);
      ctx.lineTo(hipPx.x, hipPx.y - spineLen);
      ctx.stroke();
      ctx.restore();

      // Active head+spine steer axis
      ctx.strokeStyle = Math.abs(snap.angularVelocity) > 0.1 ? accentColor : primaryColor;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(hipPx.x, hipPx.y);
      ctx.lineTo(upperPx.x, upperPx.y);
      ctx.stroke();
    }

    // 3. Draw skeleton bones
    ctx.strokeStyle = primaryColor;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    for (const [aIdx, bIdx] of SKELETON_CONNECTIONS) {
      const a = lms[aIdx];
      const b = lms[bIdx];
      if (!a || !b || a.visibility < 0.28 || b.visibility < 0.28) continue;
      const pa = toPx(a);
      const pb = toPx(b);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }

    // 4. Draw key joints (wrists larger in accent color)
    const joints = [
      POSE_LANDMARK.NOSE,
      POSE_LANDMARK.LEFT_SHOULDER,
      POSE_LANDMARK.RIGHT_SHOULDER,
      POSE_LANDMARK.LEFT_ELBOW,
      POSE_LANDMARK.RIGHT_ELBOW,
      POSE_LANDMARK.LEFT_WRIST,
      POSE_LANDMARK.RIGHT_WRIST,
      POSE_LANDMARK.LEFT_HIP,
      POSE_LANDMARK.RIGHT_HIP,
      POSE_LANDMARK.LEFT_KNEE,
      POSE_LANDMARK.RIGHT_KNEE,
      POSE_LANDMARK.LEFT_ANKLE,
      POSE_LANDMARK.RIGHT_ANKLE,
    ];

    for (const idx of joints) {
      const pt = lms[idx];
      if (!pt || pt.visibility < 0.28) continue;
      const p = toPx(pt);
      const isWrist =
        idx === POSE_LANDMARK.LEFT_WRIST || idx === POSE_LANDMARK.RIGHT_WRIST;
      ctx.fillStyle = isWrist ? accentColor : '#ffffff';
      ctx.strokeStyle = '#0c1018';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isWrist ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    if (debugOverlay) {
      this.drawDebugVectorsAndAngles(snap, dw, toPx);
    }

    // 5. Full-body framing hint if ankles are cut off
    if (!snap.fullBodyVisible && lh && rh) {
      const zoneCenterX =
        ox + ((snap.zoneBounds[0] + snap.zoneBounds[1]) * 0.5) * dw;
      ctx.fillStyle = 'rgba(12, 16, 24, 0.82)';
      const msg = 'Step back slightly to show full legs';
      ctx.font = `700 ${Math.max(9, Math.round(dw * 0.028))}px -apple-system, sans-serif`;
      const mw = ctx.measureText(msg).width + 12;
      ctx.beginPath();
      ctx.roundRect(zoneCenterX - mw * 0.5, oy + dh - 24, mw, 18, 4);
      ctx.fill();
      ctx.fillStyle = '#ffd166';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(msg, zoneCenterX, oy + dh - 15);
    }

    // 6. Triggered Action Callout ("MELEE!", "DART!", "DASH!", "BRAKE!")
    if (snap.lastAction) {
      const age = (nowMs - snap.lastActionTimestamp) / 750;
      if (age >= 0 && age <= 1) {
        const nose = lms[POSE_LANDMARK.NOSE] ?? lms[POSE_LANDMARK.LEFT_SHOULDER];
        if (nose) {
          const anchor = toPx(nose);
          const floatY = Math.max(oy + 28, anchor.y - 18 - age * 14);
          ctx.save();
          ctx.globalAlpha = 1 - age * 0.75;
          ctx.font = `900 ${Math.max(12, Math.round(dw * 0.042))}px -apple-system, sans-serif`;
          const label = `${snap.lastAction}!`;
          const tw = ctx.measureText(label).width + 14;
          ctx.fillStyle = 'rgba(12, 16, 24, 0.88)';
          ctx.beginPath();
          ctx.roundRect(anchor.x - tw * 0.5, floatY - 11, tw, 22, 6);
          ctx.fill();
          ctx.strokeStyle = accentColor;
          ctx.lineWidth = 1.8;
          ctx.stroke();
          ctx.fillStyle = accentColor;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, anchor.x, floatY);
          ctx.restore();
        }
      }
    }
  }

  private drawWristTrail(
    trail: Vec2[],
    color: string,
    toPx: (pt: Vec2) => Vec2
  ): void {
    if (trail.length < 2) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 1; i < trail.length; i++) {
      const t = i / trail.length;
      const p0 = toPx(trail[i - 1]);
      const p1 = toPx(trail[i]);
      ctx.strokeStyle = color;
      ctx.globalAlpha = t * 0.72;
      ctx.lineWidth = 1.5 + t * 3.5;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  /**
   * Draws standing hip/floor reference horizons and the lateral lean deadzone cone.
   */
  private drawDebugUnderlay(
    snap: PlayerGestureSnapshot,
    ox: number,
    oy: number,
    dw: number,
    dh: number,
    toPx: (pt: { x: number; y: number }) => Vec2
  ): void {
    if (!snap.pose) return;
    const ctx = this.ctx;
    const dbg = snap.debug;
    const lms = snap.pose.landmarks;

    const zLeft = ox + snap.zoneBounds[0] * dw + 8;
    const zRight = ox + snap.zoneBounds[1] * dw - 8;

    // 1. Standing baseline hip horizon & planted floor horizon
    const floorY = oy + dbg.plantedAnkleY * dh;
    const baseHipY = oy + (dbg.plantedAnkleY - dbg.baseHipToAnkleY) * dh;
    const squatThreshY =
      oy + (dbg.plantedAnkleY - dbg.baseHipToAnkleY * 0.905) * dh;

    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.2;

    // Upright Hip reference
    ctx.strokeStyle = 'rgba(76, 201, 240, 0.5)';
    ctx.beginPath();
    ctx.moveTo(zLeft, baseHipY);
    ctx.lineTo(zRight, baseHipY);
    ctx.stroke();

    // Squat trigger threshold horizon
    ctx.strokeStyle = 'rgba(255, 209, 102, 0.55)';
    ctx.beginPath();
    ctx.moveTo(zLeft, squatThreshY);
    ctx.lineTo(zRight, squatThreshY);
    ctx.stroke();

    // Planted Ankle floor line + feet_raise_threshold Walk Gate horizon
    const walkLiftY =
      oy +
      (dbg.plantedAnkleY -
        (dbg.feetRaiseThresholdCm / 85) * dbg.baseHipToAnkleY) *
        dh;

    ctx.strokeStyle = 'rgba(128, 237, 153, 0.58)';
    ctx.beginPath();
    ctx.moveTo(zLeft, walkLiftY);
    ctx.lineTo(zRight, walkLiftY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
    ctx.beginPath();
    ctx.moveTo(zLeft, floorY);
    ctx.lineTo(zRight, floorY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = `700 ${Math.max(9, Math.round(dw * 0.021))}px monospace`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(76, 201, 240, 0.85)';
    ctx.fillText('HIP BASE', zRight - 2, baseHipY - 2);
    ctx.fillStyle = 'rgba(255, 209, 102, 0.9)';
    ctx.fillText('SQUAT GATE', zRight - 2, squatThreshY - 2);
    ctx.fillStyle = 'rgba(128, 237, 153, 0.92)';
    ctx.fillText(
      `STEP ≥${Math.round(dbg.feetRaiseThresholdCm)}cm`,
      zRight - 2,
      walkLiftY - 2
    );

    // 2. Lateral Lean Deadzone Fan & Max-Turn Guide from Hip Midpoint (in body-lean mode)
    const lh = lms[POSE_LANDMARK.LEFT_HIP];
    const rh = lms[POSE_LANDMARK.RIGHT_HIP];
    const ls = lms[POSE_LANDMARK.LEFT_SHOULDER];
    const rs = lms[POSE_LANDMARK.RIGHT_SHOULDER];
    if (dbg.rotateMode === 'body-lean' && lh && rh && ls && rs) {
      const hipPx = toPx({ x: (lh.x + rh.x) * 0.5, y: (lh.y + rh.y) * 0.5 });
      const shPx = toPx({ x: (ls.x + rs.x) * 0.5, y: (ls.y + rs.y) * 0.5 });
      const fanR = Math.max(36, Math.hypot(shPx.x - hipPx.x, shPx.y - hipPx.y) * 1.12);
      const upAngle = -Math.PI * 0.5 + (dbg.neutralLeanDeg * Math.PI) / 180;
      const dzRad = (dbg.deadzoneDeg * Math.PI) / 180;
      const maxRad = (dbg.maxLeanDeg * Math.PI) / 180;

      // Deadzone shaded wedge (no rotation inside)
      ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
      ctx.beginPath();
      ctx.moveTo(hipPx.x, hipPx.y);
      ctx.arc(hipPx.x, hipPx.y, fanR, upAngle - dzRad, upAngle + dzRad);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Max turn outer boundary rays
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.42)';
      ctx.setLineDash([3, 3]);
      for (const sign of [-1, 1]) {
        const a = upAngle + sign * maxRad;
        ctx.beginPath();
        ctx.moveTo(hipPx.x, hipPx.y);
        ctx.lineTo(hipPx.x + Math.cos(a) * fanR, hipPx.y + Math.sin(a) * fanR);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    ctx.restore();
  }

  /**
   * Draws live wrist velocity arrows, wrist separation readout, knee angle pills, and forward-lean dash ring.
   */
  private drawDebugVectorsAndAngles(
    snap: PlayerGestureSnapshot,
    dw: number,
    toPx: (pt: { x: number; y: number }) => Vec2
  ): void {
    if (!snap.pose) return;
    const ctx = this.ctx;
    const dbg = snap.debug;
    const lms = snap.pose.landmarks;
    const fontPx = Math.max(9, Math.round(dw * 0.024));

    ctx.save();
    ctx.font = `700 ${fontPx}px monospace`;

    // 1. Knee angle badges
    const lk = lms[POSE_LANDMARK.LEFT_KNEE];
    const rk = lms[POSE_LANDMARK.RIGHT_KNEE];
    if (lk && lk.visibility > 0.3) {
      const p = toPx(lk);
      this.drawMiniDebugTag(
        p.x - 24,
        p.y,
        `${Math.round(dbg.effKneeL)}°`,
        dbg.effKneeL < 152 ? '#ffd166' : '#cbd5e1'
      );
    }
    if (rk && rk.visibility > 0.3) {
      const p = toPx(rk);
      this.drawMiniDebugTag(
        p.x + 24,
        p.y,
        `${Math.round(dbg.effKneeR)}°`,
        dbg.effKneeR < 152 ? '#ffd166' : '#cbd5e1'
      );
    }

    // 2. Forward Lean Dash radial ring around Shoulder Midpoint (when Dash is enabled)
    const ls = lms[POSE_LANDMARK.LEFT_SHOULDER];
    const rs = lms[POSE_LANDMARK.RIGHT_SHOULDER];
    if (dbg.dashEnabled && ls && rs) {
      const shPx = toPx({ x: (ls.x + rs.x) * 0.5, y: (ls.y + rs.y) * 0.5 });
      const ringR = Math.max(12, dw * 0.032);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(shPx.x, shPx.y, ringR, 0, Math.PI * 2);
      ctx.stroke();

      if (snap.forwardLeanScore > 0.04) {
        const ratio = Math.min(1, snap.forwardLeanScore);
        ctx.strokeStyle = !dbg.dashArmed
          ? '#94a3b8'
          : snap.forwardLeanScore >= 1
            ? '#80ed99'
            : '#4cc9f0';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(
          shPx.x,
          shPx.y,
          ringR,
          -Math.PI * 0.5,
          -Math.PI * 0.5 + Math.PI * 2 * ratio
        );
        ctx.stroke();
      }
    }

    // 3. Wrist velocity vector arrows + inter-wrist gap/convergence connector
    const lw = lms[POSE_LANDMARK.LEFT_WRIST];
    const rw = lms[POSE_LANDMARK.RIGHT_WRIST];
    const vecScale = dw * 0.022;
    if (lw && lw.visibility > 0.35) {
      const p = toPx(lw);
      this.drawVelocityArrow(p, dbg.vL.x * vecScale, dbg.vL.y * vecScale, '#80ffdb');
    }
    if (rw && rw.visibility > 0.35) {
      const p = toPx(rw);
      this.drawVelocityArrow(p, dbg.vR.x * vecScale, dbg.vR.y * vecScale, '#ffd166');
    }

    if (
      lw &&
      rw &&
      lw.visibility > 0.35 &&
      rw.visibility > 0.35 &&
      (Math.hypot(dbg.vL.x, dbg.vL.y) > 0.7 || Math.hypot(dbg.vR.x, dbg.vR.y) > 0.7)
    ) {
      const pl = toPx(lw);
      const pr = toPx(rw);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(pl.x, pl.y);
      ctx.lineTo(pr.x, pr.y);
      ctx.stroke();
      ctx.setLineDash([]);

      const midX = (pl.x + pr.x) * 0.5;
      const midY = (pl.y + pr.y) * 0.5 - 10;
      const tag =
        dbg.xConvergence > 0.15
          ? `X:${dbg.xConvergence.toFixed(2)}`
          : `gap:${dbg.wristGapRatio.toFixed(1)}x`;
      this.drawMiniDebugTag(midX, midY, tag, '#f8fafc');
    }

    ctx.restore();
  }

  private drawVelocityArrow(
    origin: Vec2,
    dx: number,
    dy: number,
    color: string
  ): void {
    const len = Math.hypot(dx, dy);
    if (len < 4) return;
    const ctx = this.ctx;
    const clampedLen = Math.min(len, 68);
    const ux = dx / len;
    const uy = dy / len;
    const tipX = origin.x + ux * clampedLen;
    const tipY = origin.y + uy * clampedLen;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    const head = 6;
    const ang = Math.atan2(uy, ux);
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.lineTo(
      tipX - head * Math.cos(ang - 0.48),
      tipY - head * Math.sin(ang - 0.48)
    );
    ctx.lineTo(
      tipX - head * Math.cos(ang + 0.48),
      tipY - head * Math.sin(ang + 0.48)
    );
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawMiniDebugTag(
    cx: number,
    cy: number,
    text: string,
    color: string
  ): void {
    const ctx = this.ctx;
    const w = ctx.measureText(text).width + 8;
    const h = 14;
    ctx.fillStyle = 'rgba(10, 14, 22, 0.82)';
    ctx.beginPath();
    ctx.roundRect(cx - w * 0.5, cy - h * 0.5, w, h, 3);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy);
  }
}
