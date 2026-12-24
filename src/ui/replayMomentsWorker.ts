import { createReplayEngine, decodeControlFrame } from '../tournament/replayCodec';
import type { ReplayFile } from '../tournament';
import type { ReplayMoment } from './replayMoments';

self.onmessage = ({ data: replay }: MessageEvent<ReplayFile>) => {
  const engine = createReplayEngine(replay);
  const moments: ReplayMoment[] = [];
  const down = engine.players.map((p) => p.hp <= 0);
  const casting = engine.players.map((p) => p.skillActive !== null);
  replay.frames.forEach((frame, i) => {
    const tick = i + 1;
    engine.step(replay.dt, frame.map((c) => decodeControlFrame(c)));
    engine.players.forEach((p, slot) => {
      const isDown = p.hp <= 0;
      const isCasting = p.skillActive !== null;
      if (isDown !== down[slot]) moments.push({ kind: isDown ? 'ko' : 'revive', tick, slot });
      if (isCasting && !casting[slot]) moments.push({ kind: 'ult', tick, slot });
      down[slot] = isDown;
      casting[slot] = isCasting;
    });
  });
  self.postMessage(moments);
};
