import { waterCharge } from '../bathroom';
import type { GameEngine } from '../engine';
import { SKILL_METER_MAX } from '../skills';
import type { PlayerState } from '../types';
import { getNearestDockForKayak, isSoloKayak, WATERPARK, waterParkGunCharge } from '../waterpark';
import type { PhoneFeedbackPayload } from './phoneProtocol';

type MatchFeedback = Pick<
  PhoneFeedbackPayload,
  'skillReady' | 'water' | 'waterReady' | 'snowballs' | 'snowPack' | 'waterParkSeat' | 'canDisembark'
>;

/** What the buttons of a phone say and do right now, which depends on the map: water, snow, boats. */
export function matchFeedback(engine: GameEngine, p: PlayerState): MatchFeedback {
  const { arena } = engine;
  const wp = arena.waterpark ? p.waterpark : null;
  const boat = wp && wp.kayakId !== null ? engine.kayaks.find((k) => k.id === wp.kayakId) : undefined;
  const seat = boat ? (isSoloKayak(boat) ? 'solo' : (wp!.seat ?? 'driver')) : 'dock';
  const gunBoat = seat === 'gunner' || seat === 'solo' ? boat : undefined;
  return {
    skillReady:
      !arena.waterpark && engine.config.skillsEnabled && !p.skillActive && p.skillMeter >= SKILL_METER_MAX - 0.1,
    water: p.bath ? p.springs : gunBoat?.gunWater,
    waterReady:
      waterCharge(p) === 1 ||
      (gunBoat !== undefined && gunBoat.gunWater >= WATERPARK.gun.power.cost && waterParkGunCharge(p, gunBoat) >= 1),
    snowballs: p.snowBackyard ? p.springs : undefined,
    snowPack: Boolean(p.snowBackyard?.onSnow && p.springs < 5),
    waterParkSeat: wp ? seat : undefined,
    canDisembark: Boolean(boat && getNearestDockForKayak(arena, boat)),
  };
}
