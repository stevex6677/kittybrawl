import { createReplayEngine, decodeControlFrame, type ReplayFile } from '../tournament';
import type { PlayerId } from '../types';

export interface ReplayMoment {
  kind: 'ko' | 'revive' | 'ult';
  tick: number;
  slot: PlayerId;
}

const SLICE_MS = 5;

/**
 * Replay files hold only controller input, so what happened and when is found by playing the match
 * through a second engine. A 90 s match takes about a third of a second, spread over frames so
 * playback stays smooth. Returns a cancel function.
 */
export function scanReplayMoments(replay: ReplayFile, onDone: (moments: ReplayMoment[]) => void): () => void {
  const engine = createReplayEngine(replay);
  const moments: ReplayMoment[] = [];
  const down = engine.players.map((p) => p.hp <= 0);
  const casting = engine.players.map((p) => p.skillActive !== null);
  let tick = 0;
  let request = requestAnimationFrame(slice);

  function slice(): void {
    const until = performance.now() + SLICE_MS;
    while (tick < replay.frames.length) {
      engine.step(replay.dt, replay.frames[tick].map((c) => decodeControlFrame(c)));
      tick++;
      engine.players.forEach((p, slot) => {
        const isDown = p.hp <= 0;
        const isCasting = p.skillActive !== null;
        if (isDown !== down[slot]) moments.push({ kind: isDown ? 'ko' : 'revive', tick, slot });
        if (isCasting && !casting[slot]) moments.push({ kind: 'ult', tick, slot });
        down[slot] = isDown;
        casting[slot] = isCasting;
      });
      if (performance.now() >= until) {
        request = requestAnimationFrame(slice);
        return;
      }
    }
    onDone(moments);
  }

  return () => cancelAnimationFrame(request);
}
