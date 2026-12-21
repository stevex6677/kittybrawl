/**
 * Presentation-layer types (audio hooks, visual impacts, pre-round intro, and dramatic finishes).
 * Kept outside `src/core/` so competing tournament agents do not need to read audio/cinematic types.
 */
import type { HitCause, MeleeContact } from '../core/events';
import type {
  CatBreed,
  CatBuffKind,
  KitchenKind,
  PlayerId,
  PushablePropKind,
  TeamId,
  Vec2,
} from '../types';

/** Where a sound happens: `x` is 0 (left edge) .. 1 (right edge) of the arena, used for stereo panning. */
export interface SoundEvent {
  x: number;
  playerId?: PlayerId;
  breed?: CatBreed;
}

/** Contact at damage time, before knockback separates the cats. */
export interface MeleeImpact extends MeleeContact {
  attackerId: PlayerId;
  breed: CatBreed;
  pos: Vec2;
  z: number;
  time: number;
}

export interface SoundHooks {
  onMoveTap?: (freqRatio: number, ev: SoundEvent) => void;
  onBrake?: (ev: SoundEvent) => void;
  onDash?: (ev: SoundEvent) => void;
  onJump?: (ev: SoundEvent) => void;
  onLand?: (ev: SoundEvent, onFurniture: boolean) => void;
  onMelee?: (ev: SoundEvent) => void;
  onMeleeClash?: (ev: SoundEvent) => void;
  onItemMelee?: (ev: SoundEvent, kind: 'pan' | 'pillow') => void;
  onItemPickup?: (ev: SoundEvent, kind: KitchenKind) => void;
  onItemThrow?: (ev: SoundEvent, kind: KitchenKind) => void;
  onDartThrow?: (ev: SoundEvent, powerShot?: boolean) => void;
  onWaterReady?: (ev: SoundEvent) => void;
  onWaterRefill?: (ev: SoundEvent) => void;
  onDryerFluff?: (ev: SoundEvent) => void;
  onSpringBounce?: (ev: SoundEvent) => void;
  /** A spent spring drops to the floor */
  onSpringFlop?: (ev: SoundEvent) => void;
  /** A cat scoops a landed toy spring off the floor */
  onSpringPickup?: (ev: SoundEvent) => void;
  /** A cat tries to throw a toy spring while carrying 0 */
  onSpringEmpty?: (ev: SoundEvent) => void;
  /** `hpFrac` is the victim's remaining HP fraction after the hit */
  onHitPlayer?: (ev: SoundEvent, cause: HitCause, hpFrac: number) => void;
  onBombSpawn?: (ev: SoundEvent) => void;
  onBombExplode?: (ev: SoundEvent) => void;
  onTreatSpawn?: (ev: SoundEvent) => void;
  onTreatOpen?: (ev: SoundEvent) => void;
  onTreatLick?: (ev: SoundEvent) => void;
  onTreatFinish?: (ev: SoundEvent) => void;
  onFeederMotor?: (ev: SoundEvent) => void;
  onFeederDispense?: (ev: SoundEvent) => void;
  onFeederCrunch?: (ev: SoundEvent) => void;
  onFeederEmpty?: (ev: SoundEvent) => void;
  onBoxBreak?: (ev: SoundEvent) => void;
  onPropPush?: (ev: SoundEvent, kind: PushablePropKind) => void;
  onPropBreak?: (ev: SoundEvent, kind: PushablePropKind) => void;
  onTomeSpawn?: (ev: SoundEvent) => void;
  onTomePickup?: (ev: SoundEvent, buff: CatBuffKind) => void;
  /** Punchy shockwave boom when a Mega Shot projectile detonates */
  onMegaBlast?: (ev: SoundEvent) => void;
  onHealLick?: (ev: SoundEvent) => void;
  onHealFinish?: (ev: SoundEvent) => void;
  /** Teammate began licking a downed ally to revive them */
  onReviveStart?: (ev: SoundEvent) => void;
  /** Rhythmic lick + rising harmonic chime while reviving (`progress` in 0..1) */
  onReviveTick?: (ev: SoundEvent, progress: number) => void;
  /** An enemy attack interrupted an active teammate revive */
  onReviveInterrupt?: (ev: SoundEvent) => void;
  /** Downed teammate finished reviving and hopped back into the fight */
  onReviveComplete?: (ev: SoundEvent) => void;
  onShieldBlock?: (ev: SoundEvent) => void;
  /** A cat unleashed its skill */
  onSkillStart?: (ev: SoundEvent) => void;
  /** The skill meter just became full */
  onSkillReady?: (ev: SoundEvent) => void;
  /** Milky begins hunching & gagging at Hairball Storm cast start */
  onHairballStart?: (ev: SoundEvent) => void;
  /** Milky heaves a hairball up (`mega` = the final big one) */
  onHairballHeave?: (ev: SoundEvent, mega: boolean) => void;
  /** A falling hairball landed; `hit` = it struck a cat */
  onHairballLand?: (ev: SoundEvent, mega: boolean, hit: boolean) => void;
  /** Maki jumps out of his fur and pees (`isCast` = dramatic initial ultimate cast vs mid-aura hit) */
  onScarePee?: (ev: SoundEvent, isCast?: boolean) => void;
  /** A cat stung by a pee puddle (fires every sting pulse while it stands in one) */
  onPeeSquelch?: (ev: SoundEvent) => void;
  /** Maodie's big hiss goes off (`hit` = it caught someone) */
  onHiss?: (ev: SoundEvent, hit: boolean) => void;
  /** A hissed cat's controls just got scrambled */
  onConfused?: (ev: SoundEvent) => void;
  /** Mocha rears up and begins growing giant, pulling out the giant scratcher */
  onRampageStart?: (ev: SoundEvent) => void;
  /** Mocha unleashes his giant kaiju-cat roar mid-growth */
  onRampageRoar?: (ev: SoundEvent) => void;
  /** A giant Mocha swings the cardboard scratcher */
  onScratcherSwing?: (ev: SoundEvent) => void;
  /** The finale ground slam lands (`hit` = it caught someone) and the scratcher snaps */
  onRampageSlam?: (ev: SoundEvent, hit: boolean) => void;
  /** Hana sits up with a sly chirp and draws her laser pointer */
  onLaserStart?: (ev: SoundEvent) => void;
  /** Hana's laser pointer clicks on (`on`) or off */
  onLaserClick?: (ev: SoundEvent, on: boolean) => void;
  /** A cat locks onto the red dot (hunting chatter) */
  onLaserHooked?: (ev: SoundEvent) => void;
  /** A hooked cat mashes free of the dot */
  onLaserFree?: (ev: SoundEvent) => void;
  /** A hooked cat sprints face-first into a wall / furniture */
  onLaserCrash?: (ev: SoundEvent) => void;
  /** A hooked cat slaps both paws down on the dot */
  onLaserPounce?: (ev: SoundEvent) => void;
  /** Hana flicks the dot */
  onLaserFlick?: (ev: SoundEvent) => void;
  /** Coco crouches and wiggles her butt before pouncing */
  onBunnyWiggle?: (ev: SoundEvent) => void;
  /** Coco springs through the air toward her target */
  onBunnyPounce?: (ev: SoundEvent) => void;
  /** Coco latches onto an opponent and rolls them onto the floor */
  onBunnyGrab?: (ev: SoundEvent) => void;
  /** One rapid hind-leg rabbit kick lands (`kickIndex` = 0..5) */
  onBunnyKickHit?: (ev: SoundEvent, kickIndex: number) => void;
  /** The finale double-leg springboard shove sends the victim flying */
  onBunnyLaunch?: (ev: SoundEvent) => void;
  /** Coco missed and flops onto her back kicking empty air */
  onBunnyWhiff?: (ev: SoundEvent) => void;
  /**
   * Pico's "老吴老吴" Zoomies Yowl battle cry & team rally SFX.
   * Fires on beat 1 (`yowl1`, "老吴~") and beat 2 (`rally`, "老吴——!!" team Zoomies burst).
   */
  onZoomiesYowl?: (ev: SoundEvent, phase: 'yowl1' | 'rally') => void;
  /** Didi shivers in the cold right as she reaches down to deploy her Space Heater */
  onSpaceHeaterCast?: (ev: SoundEvent) => void;
  /** Didi sets down and switches ON her red-glowing mini Space Heater ("小太阳") */
  onSpaceHeaterPlace?: (ev: SoundEvent) => void;
  /** Gentle warm recovery chime while basking inside a friendly Space Heater circle */
  onSpaceHeaterPulse?: (ev: SoundEvent) => void;
  /** Backyard lawn sprinkler warning telegraph click */
  onSprinklerWarn?: (ev: SoundEvent) => void;
  /** Backyard lawn sprinkler starts spraying */
  onSprinklerStart?: (ev: SoundEvent) => void;
  /** Backyard lawn sprinkler struck by paw or toy spring (activated or reversed) */
  onSprinklerHit?: (ev: SoundEvent, outcome: 'activated' | 'reversed') => void;
  /** Cat soaked to max wetness by the lawn sprinkler */
  onSprinklerSoak?: (ev: SoundEvent) => void;
  /** Wet cat finishes drying off by the BBQ grill (fluff!) */
  onBbqDryFinish?: (ev: SoundEvent) => void;
  /** Cat scoops snow to pack a snowball (completed = true when +1 snowball finishes) */
  onSnowballPack?: (ev: SoundEvent, completed: boolean) => void;
  /** Packed snowball shatters/splats into snow powder on impact or end of range */
  onSnowballSplat?: (ev: SoundEvent) => void;
  /** Cat shivers from prolonged snow cold exposure */
  onSnowChill?: (ev: SoundEvent) => void;
  /** Chilled cat warms up near the BBQ grill, deck, or Didi's space heater */
  onSnowWarm?: (ev: SoundEvent) => void;
  /** Water Park kayak paddle blade dipping into the lake */
  onPaddleStroke?: (ev: SoundEvent) => void;
  /** Cat hopping onto or off a Water Park kayak at a dock */
  onBoatBoard?: (ev: SoundEvent, disembark: boolean) => void;
  /** Single or tandem seat swap on a Water Park kayak */
  onBoatSwap?: (ev: SoundEvent) => void;
  /** Water Park kayak hull bump against another boat, reef, or dock */
  onKayakBump?: (ev: SoundEvent, impactSpeed: number) => void;
  /** Water splash from water-jet hull impact or KO splashdown */
  onWaterSplash?: (ev: SoundEvent, big: boolean) => void;
  /** Eating a fish or fish school directly from a Water Park kayak */
  onFishEat?: (ev: SoundEvent) => void;
  /** Automatic Fish School leaping to the surface */
  onFishSchoolSpawn?: (ev: SoundEvent) => void;
  /** Yolo's Shadow Clones: lights dim and black cat splits into 3 in dark smoke */
  onShadowClonesStart?: (ev: SoundEvent) => void;
  /** A Shadow Clone shatters/pops into dark smoke when struck */
  onShadowClonePop?: (ev: SoundEvent) => void;
  /** Momo summons the robot vacuum with a cheerful startup chime & motor spin-up */
  onRoombaStart?: (ev: SoundEvent) => void;
  /** Momo's Roomba bumper rams an opponent or smashes a floor box */
  onRoombaBump?: (ev: SoundEvent, hitCat: boolean) => void;
  /** Momo's Roomba powers down normally (`zapped = false`) or short-circuits from a water balloon (`zapped = true`) */
  onRoombaEnd?: (ev: SoundEvent, zapped: boolean) => void;
  /** A cat bounced high off a playground hammock / trampoline */
  onTrampolineBounce?: (ev: SoundEvent) => void;
  /** A cat zipped into a plush playground tunnel */
  onTunnelEnter?: (ev: SoundEvent) => void;
  /** A cat popped out the far end of a plush playground tunnel */
  onTunnelExit?: (ev: SoundEvent) => void;
  /** Heavy metallic bonk when a thrown cat can strikes an enemy */
  onCanBonk?: (ev: SoundEvent) => void;
  /** A missed cat can popped its lid open on the floor for anyone to eat */
  onCanPopOpen?: (ev: SoundEvent) => void;
  /** Treehouse Park giant seesaw slammed (`highPower` = full Tier-2 stump drop catapult) */
  onSeesawSlam?: (ev: SoundEvent, highPower: boolean) => void;
  /** Treehouse Park ground-level seesaw tap hint ("drop from stump") */
  onSeesawHint?: (ev: SoundEvent) => void;
  /** A cat slammed into furniture fast; `impactSpeed` in px/s */
  onWallBump?: (ev: SoundEvent, impactSpeed: number) => void;
  /** A cat's HP hit 0 */
  onKO?: (ev: SoundEvent, attackerId?: PlayerId, wetKO?: boolean) => void;
  /** Brief dramatic slow-mo right before a match-point finishing blow lands */
  onDramaticPreSlowMo?: (ev: SoundEvent) => void;
  /** Heavy dramatic impact boom on a round-ending or match-winning KO */
  onDramaticFinish?: (ev: SoundEvent, isMatchWin: boolean) => void;
  /** Winner spotlight beat (confetti pop + victory cheer) after a match-winning slow-mo */
  onVictorySpotlight?: (ev: SoundEvent) => void;
  /** Pre-round camera spotlight locking onto a human player (P1, P2, ...) */
  onIntroSpotlight?: (ev: SoundEvent, index: number, total: number) => void;
  /** Pre-round countdown beat: 3, 2, 1, or 0 for GO! */
  onIntroCountdown?: (num: number) => void;
  onRoundStart?: () => void;
  onRoundOver?: (winner: PlayerId | 'draw', isMatchWin?: boolean) => void;
}

export interface RoundIntroState {
  /** Ordered player IDs to spotlight one-by-one before the countdown (human players). */
  focusPlayerIds: PlayerId[];
  /** Real-time seconds spent focusing each player (1.2s). */
  perPlayerSec: number;
  /** Real-time seconds spent pulling out to full arena with 3-2-1 countdown (3.0s). */
  countdownSec: number;
  /** Real-time seconds the "GO!" flash remains visible once combat unlocks (0.75s). */
  goBannerSec: number;
  /** Unscaled real-time seconds elapsed since the intro started. */
  elapsed: number;
  phase: 'spotlight' | 'countdown' | 'go';
  /** Index into `focusPlayerIds` currently being spotlighted (-1 during countdown/go). */
  currentIndex: number;
  /** Active countdown numeral (3, 2, 1) during 'countdown', or 0 otherwise. */
  countdownNumber: number;
  lastSpotlightSoundIdx: number;
  lastCountdownSoundNum: number;
}

export interface DramaticFinishState {
  isMatchWin: boolean;
  /** Unscaled real-time seconds elapsed since the decisive KO */
  elapsed: number;
  phase: 'hitstop' | 'slowmo' | 'celebrate';
  impactPos: Vec2;
  impactZ: number;
  victimId: PlayerId;
  killerId: PlayerId | null;
  winnerId: PlayerId | 'draw';
  winnerTeam: TeamId | null;
  /** Winning cat(s) close enough to the defeated sleeping cat to lie down beside it and lick it */
  groomingWinnerIds: PlayerId[];
  /** Subset of `groomingWinnerIds` currently arrived beside the sleeping cat and actively licking */
  activelyGroomingIds: PlayerId[];
  /**
   * Where each grooming winner settles to lick: behind / beside the sleeping cat (never in front),
   * so the curled-up sleeper's face toward the camera stays in view.
   */
  groomSpots: Partial<Record<PlayerId, Vec2>>;
  /** Unscaled real-time seconds from KO until the Match Results screen opens */
  resultsDelaySec: number;
  spotlightFired: boolean;
}

export interface PreKoSlowMoState {
  active: boolean;
  /** Remaining unscaled real-time seconds for this pre-impact slow-mo window */
  timer: number;
  focusPos: Vec2;
  victimId: PlayerId;
  attackerId: PlayerId;
}
