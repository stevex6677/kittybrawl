import type { ReplayFile } from '../tournament';
import type { PlayerId } from '../types';

export interface ReplayMoment {
  kind: 'ko' | 'revive' | 'ult';
  tick: number;
  slot: PlayerId;
}

/**
 * Replay files hold only controller input, so what happened and when is found by playing the match
 * through a second engine. A worker does it, so playback stays smooth on phones. Returns a cancel function.
 */
export function scanReplayMoments(replay: ReplayFile, onDone: (moments: ReplayMoment[]) => void): () => void {
  const worker = new Worker(new URL('./replayMomentsWorker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<ReplayMoment[]>) => {
    worker.terminate();
    onDone(data);
  };
  worker.postMessage(replay);
  return () => worker.terminate();
}
