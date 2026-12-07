import {
  ActiveZoneSplit,
  CameraZoneMode,
  MirroredPoseSample,
} from './gestureTypes';

export interface ZoneAssignmentResult {
  zoneSplit: ActiveZoneSplit;
  posesByPlayer: [MirroredPoseSample | null, MirroredPoseSample | null];
  zoneBoundsByPlayer: [[number, number], [number, number]];
}

const TWO_PERSON_CONFIRM_FRAMES = 4;
const TWO_PERSON_HOLD_MS = 3500;

/**
 * Assigns 1 or 2 camera poses to Player 1 and Player 2 without splitting the game arena:
 * - 1 Person ('single'): Full camera zone [0..1] belongs to Player 1; Player 2 falls back to Keyboard/Pad.
 * - 2 People ('split'): Splits camera tracking zones in half:
 *     Left Half  [0.0 .. 0.5] -> Player 1
 *     Right Half [0.5 .. 1.0] -> Player 2
 */
export class PlayerZoneAssigner {
  private twoPersonStreak = 0;
  private lastTwoPersonSeenMs = -Infinity;
  private autoActiveSplit: ActiveZoneSplit = 'single';

  public reset(): void {
    this.twoPersonStreak = 0;
    this.lastTwoPersonSeenMs = -Infinity;
    this.autoActiveSplit = 'single';
  }

  public assign(
    poses: MirroredPoseSample[],
    mode: CameraZoneMode,
    nowMs: number
  ): ZoneAssignmentResult {
    const zoneSplit = this.resolveZoneSplit(poses, mode, nowMs);

    if (zoneSplit === 'single') {
      // Pick highest-confidence pose across the entire [0..1] camera frame for Player 1
      let best: MirroredPoseSample | null = null;
      for (const p of poses) {
        if (!best || p.confidence > best.confidence) {
          best = p;
        }
      }
      return {
        zoneSplit: 'single',
        posesByPlayer: [best, null],
        zoneBoundsByPlayer: [
          [0, 1],
          [0.5, 1],
        ],
      };
    }

    // 2-Player Split Zone Mode:
    // Strictly partition camera tracking zones at mirrored center X = 0.5
    let p1Pose: MirroredPoseSample | null = null;
    let p2Pose: MirroredPoseSample | null = null;

    for (const p of poses) {
      if (p.torsoCenterX < 0.5) {
        if (!p1Pose || this.scoreZoneFit(p, 0.25) > this.scoreZoneFit(p1Pose, 0.25)) {
          p1Pose = p;
        }
      } else {
        if (!p2Pose || this.scoreZoneFit(p, 0.75) > this.scoreZoneFit(p2Pose, 0.75)) {
          p2Pose = p;
        }
      }
    }

    return {
      zoneSplit: 'split',
      posesByPlayer: [p1Pose, p2Pose],
      zoneBoundsByPlayer: [
        [0, 0.5],
        [0.5, 1],
      ],
    };
  }

  private resolveZoneSplit(
    poses: MirroredPoseSample[],
    mode: CameraZoneMode,
    nowMs: number
  ): ActiveZoneSplit {
    if (mode === '1p') {
      this.autoActiveSplit = 'single';
      return 'single';
    }
    if (mode === '2p') {
      this.autoActiveSplit = 'split';
      return 'split';
    }

    // Auto mode: detect if two well-separated people are present on camera
    const hasTwoDistinct =
      poses.length >= 2 &&
      Math.abs(poses[0].torsoCenterX - poses[1].torsoCenterX) > 0.16;

    if (hasTwoDistinct) {
      this.twoPersonStreak += 1;
      if (this.twoPersonStreak >= TWO_PERSON_CONFIRM_FRAMES) {
        this.autoActiveSplit = 'split';
        this.lastTwoPersonSeenMs = nowMs;
      }
    } else {
      this.twoPersonStreak = 0;
      if (
        this.autoActiveSplit === 'split' &&
        nowMs - this.lastTwoPersonSeenMs > TWO_PERSON_HOLD_MS
      ) {
        this.autoActiveSplit = 'single';
      }
    }

    return this.autoActiveSplit;
  }

  private scoreZoneFit(pose: MirroredPoseSample, idealCenterX: number): number {
    const distPenalty = Math.abs(pose.torsoCenterX - idealCenterX) * 0.4;
    return pose.confidence - distPenalty;
  }
}
