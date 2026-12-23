/**
 * Semantic gameplay events emitted by the deterministic combat core (`src/core/`).
 *
 * Core simulation never creates particles, triggers audio, or formats floating UI notices.
 * Instead it emits typed `CoreEvent` records describing *what happened* so the presentation
 * layer (`src/presentation/`) can render particles, sounds, slash arcs, waves, and callouts.
 */
import type {
  CatBreed,
  CatBuffKind,
  KitchenKind,
  PlayerId,
  PushablePropKind,
  TreatFlavor,
  Vec2,
} from './types';

export type HitCause =
  | 'can'
  | 'dish'
  | 'pan'
  | 'pillow'
  | 'melee'
  | 'spring'
  | 'balloon'
  | 'prop'
  | 'bowling'
  | 'hairball'
  | 'hiss'
  | 'scratcher'
  | 'slam'
  | 'bunny-kick'
  | 'laser-crash'
  | 'shadow-clone'
  | 'roomba';

/** Direct melee strike contact metadata (thrown pillows share `'pillow'` cause without contact). */
export interface MeleeContact {
  nx: number;
  ny: number;
  claw: boolean;
}

export interface EventActor {
  id: PlayerId;
  breed: CatBreed;
  color: string;
  accentColor: string;
  pos: Vec2;
  z: number;
  radius: number;
  facingAngle: number;
  team: 0 | 1 | null;
}

export type CoreEvent =
  // Round lifecycle & cinematics
  | { type: 'round-start' }
  | { type: 'round-over'; winner: PlayerId | 'draw'; isMatchWin: boolean }
  | { type: 'ko'; player: EventActor; attackerId?: PlayerId; wetKO: boolean }
  | { type: 'intro-spotlight'; player: EventActor; index: number; total: number }
  | { type: 'intro-countdown'; num: number }
  | { type: 'dramatic-pre-slowmo'; pos: Vec2; attacker: EventActor }
  | {
      type: 'dramatic-finish';
      pos: Vec2;
      z: number;
      victim?: EventActor;
      killerColor?: string;
      isMatchWin: boolean;
      spawnImpactBurst: boolean;
    }
  | { type: 'victory-spotlight'; player: EventActor }
  | { type: 'breed-swap'; player: EventActor }

  // Movement, jumping & terrain
  | { type: 'move-tap'; player: EventActor; freqRatio: number; dust: boolean }
  | { type: 'step-dust'; player: EventActor; groundedZ: boolean }
  | { type: 'paw-skid'; player: EventActor }
  | { type: 'brake'; player: EventActor; strong: boolean }
  | { type: 'dash'; player: EventActor }
  | { type: 'dash-trail'; player: EventActor }
  | { type: 'jump'; player: EventActor; burst: boolean }
  | { type: 'land'; player: EventActor; onFurniture: boolean; supportZ: number; burst: boolean; canopyLeaf?: boolean }
  | { type: 'jump-blocked-high'; player: EventActor; reason: 'seesaw' | 'trampoline' | 'step' }
  | { type: 'wall-bump'; player: EventActor; impactSpeed: number }
  | { type: 'trampoline-bounce'; trampolineId: string; pos: Vec2; surfaceHeight: number; player: EventActor }
  | { type: 'tunnel-enter'; pos: Vec2; z: number; player: EventActor }
  | { type: 'tunnel-exit'; pos: Vec2; z: number; player: EventActor }
  | { type: 'zoomies-trail'; player: EventActor; vel: Vec2; dt: number }
  | { type: 'snow-kick'; player: EventActor; vel: Vec2; dt: number }

  // Combat & melee
  | {
      type: 'melee-swing';
      attacker: EventActor;
      cloneId?: number;
      kind: 'claw' | 'pillow' | 'pan' | 'scratcher';
      arcRad: number;
      range: number;
    }
  | {
      type: 'melee-impact';
      attackerId: PlayerId;
      targetBreed: CatBreed;
      targetPos: Vec2;
      targetZ: number;
      targetRadius: number;
      contact: MeleeContact;
      simTime: number;
    }
  | { type: 'melee-hit-fx'; target: EventActor; kind: 'pillow' | 'scratcher'; featherCount?: number }
  | { type: 'melee-clash'; pos: Vec2; z: number }
  | {
      type: 'hit-player';
      target: EventActor;
      cause: HitCause;
      hpFrac: number;
      hasContact: boolean;
      isClone?: boolean;
    }
  | { type: 'shield-block'; target: EventActor }

  // Projectiles, toy springs, snowballs, water gun & Mega Shot
  | { type: 'mega-aim-spark'; player: EventActor; dt: number }
  | {
      type: 'dart-throw';
      attacker: EventActor;
      powerShot: boolean;
      megaShot: boolean;
      megaBurstPos?: Vec2;
      startZ: number;
    }
  | { type: 'dart-water-blocked'; pos: Vec2; z: number }
  | { type: 'mega-blast'; pos: Vec2; z: number; radius: number; owner?: EventActor }
  | { type: 'spring-high-splash'; pos: Vec2; z: number; radius: number; color: string; snowball: boolean; water: boolean }
  | { type: 'spring-bounce'; pos: Vec2; z: number; burst: boolean }
  | { type: 'spring-flop'; pos: Vec2; z?: number; spawnSparkle?: boolean; megaShot?: boolean }
  | { type: 'spring-pickup'; pos: Vec2; z: number; picker: EventActor; megaShot?: boolean }
  | { type: 'spring-empty'; player: EventActor; noticeKind: 'none' | 'pack-hint' | 'step-snow' | 'no-springs'; rangedLabel?: string }
  | { type: 'spring-end-range'; pos: Vec2; z: number; color: string; snowball: boolean }
  | { type: 'spring-wall-stop'; pos: Vec2; z: number; snowball: boolean }
  | { type: 'water-jet-burst'; pos: Vec2; z: number; color: string; powerShot: boolean; hitCat: boolean; waterPark?: boolean }
  | { type: 'snowball-splat'; pos: Vec2; z: number; size: 'hit' | 'box' }
  | { type: 'snowball-pack-tick'; player: EventActor; sound: boolean; particle: boolean }
  | { type: 'snowball-pack-complete'; player: EventActor; maxed: boolean; maxCount: number }

  // Kitchen / Bedroom / Treehouse items & seesaws
  | { type: 'item-pickup'; pos: Vec2; z: number; player: EventActor; kind: KitchenKind }
  | { type: 'item-throw'; player: EventActor; kind: KitchenKind }
  | { type: 'pillow-reset-feathers'; pos: Vec2; z: number; count: number }
  | { type: 'pillow-land'; pos: Vec2; z: number; count: number; playLandSound: boolean }
  | { type: 'pillow-wall-splat'; victim: EventActor; wallPos: Vec2; impactSpeed: number }
  | { type: 'dish-shatter'; pos: Vec2; z: number }
  | { type: 'can-bonk'; pos: Vec2; z: number }
  | { type: 'can-pop-open'; pos: Vec2; z: number; player?: EventActor; manualOpen: boolean }
  | { type: 'seesaw-slam'; pivot: Vec2; hammerPos: Vec2; launchPos: Vec2; slammer: EventActor; riderPositions: Vec2[]; highPower: boolean }
  | { type: 'seesaw-slam-hit'; pos: Vec2; z: number }
  | { type: 'seesaw-slam-wave'; ownerId: PlayerId; pos: Vec2; angle: number; radius: number; hit: boolean }
  | { type: 'seesaw-hint'; slammer: EventActor }

  // Food, feeder & Well-Fed
  | { type: 'well-fed'; player: EventActor }
  | { type: 'treat-spawn'; pos: Vec2 }
  | { type: 'treat-open'; pos: Vec2; attacker: EventActor }
  | { type: 'treat-lick'; pos: Vec2; player: EventActor; flavor: TreatFlavor; sound: boolean; particle: boolean }
  | { type: 'treat-finish'; pos: Vec2; player: EventActor }
  | { type: 'can-eat-tick'; pos: Vec2; z: number; player: EventActor; needsHp: boolean; sound: boolean; particle: boolean }
  | { type: 'can-eat-finish'; pos: Vec2; z: number; player: EventActor }
  | { type: 'feeder-motor'; pos: Vec2 }
  | { type: 'feeder-dispense'; pos: Vec2 }
  | { type: 'feeder-pour-particle'; pos: Vec2 }
  | { type: 'feeder-crunch'; pos: Vec2; player: EventActor; needsHp?: boolean; sound: boolean; particle: boolean }
  | { type: 'feeder-empty'; pos: Vec2; player: EventActor }
  | { type: 'feeder-finish'; pos: Vec2; player: EventActor }

  // Healing & teammate revives
  | { type: 'heal-pack-expired'; player: EventActor }
  | { type: 'heal-full-notice'; player: EventActor }
  | { type: 'heal-lick'; healer: EventActor; target: EventActor; sound: boolean; particle: boolean }
  | { type: 'heal-finish'; healer: EventActor; target: EventActor; reason: 'pack-used' | 'full-hp' }
  | { type: 'victory-groom-lick'; player: EventActor }
  | { type: 'revive-start'; allyPos: Vec2; reviver: EventActor }
  | { type: 'revive-tick'; reviver: EventActor; ally: EventActor; progress: number; sound: boolean; particle: boolean }
  | { type: 'revive-interrupt'; pos: Vec2; z: number; reviver: EventActor }
  | { type: 'revive-complete'; ally: EventActor }

  // Bombs, boxes, pushable props & tomes
  | { type: 'bomb-spawn'; pos: Vec2 }
  | { type: 'bomb-explode'; pos: Vec2; radius: number }
  | {
      type: 'box-break';
      pos: Vec2;
      z: number;
      tier: 1 | 2 | 3;
      attacker?: EventActor;
      grantedBuff: CatBuffKind | null;
    }
  | { type: 'prop-edge-nudge'; pos: Vec2; z: number }
  | { type: 'prop-push'; pos: Vec2; z: number; attacker: EventActor; kind: PushablePropKind }
  | {
      type: 'prop-break';
      pos: Vec2;
      kind: PushablePropKind;
      pusherId?: PlayerId;
      grantedBuff: CatBuffKind | null;
      hitCount?: number;
      impactRadius?: number;
    }
  | { type: 'tome-spawn'; pos: Vec2; groundZ: number }
  | { type: 'tome-pickup'; player: EventActor; buff: CatBuffKind; silent: boolean }

  // Cat ultimate skills
  | { type: 'skill-ready'; player: EventActor }
  | { type: 'hairball-start'; player: EventActor }
  | { type: 'hairball-heave'; player: EventActor; mega: boolean }
  | { type: 'hairball-land'; pos: Vec2; z: number; radius: number; mega: boolean; hit: boolean; seed: number; splatDuration: number }
  | { type: 'scare-pee'; player: EventActor; isCast: boolean }
  | { type: 'pee-squelch'; player: EventActor }
  | { type: 'hiss-blast'; caster: EventActor; radius: number; coneDeg: number; waveDuration: number; hit: boolean }
  | { type: 'confused'; victim: EventActor }
  | { type: 'rampage-start'; player: EventActor }
  | { type: 'rampage-roar'; player: EventActor }
  | { type: 'rampage-slam'; caster: EventActor; center: Vec2; radius: number; waveDuration: number; hit: boolean }
  | { type: 'laser-start'; player: EventActor }
  | { type: 'laser-click'; caster: EventActor; dotPos: Vec2; dotZ: number; on: boolean }
  | { type: 'laser-flick'; caster: EventActor; dotPos: Vec2 }
  | { type: 'laser-hooked'; victim: EventActor }
  | { type: 'laser-free'; victim: EventActor }
  | { type: 'laser-drain-sweat'; victim: EventActor; dt: number }
  | { type: 'laser-pounce'; victim: EventActor; dotPos: Vec2; dotZ: number; onDot: boolean }
  | { type: 'laser-crash'; victim: EventActor; wallPos: Vec2 }
  | { type: 'bunny-wiggle'; player: EventActor }
  | { type: 'bunny-wiggle-dust'; player: EventActor; dt: number }
  | { type: 'bunny-pounce'; player: EventActor }
  | { type: 'bunny-grab'; caster: EventActor; pos: Vec2; z: number }
  | { type: 'bunny-kick-hit'; caster: EventActor; victim: EventActor; kickIndex: number }
  | { type: 'bunny-launch'; caster: EventActor; victim: EventActor }
  | { type: 'bunny-whiff'; player: EventActor }
  | { type: 'bunny-whiff-kick'; player: EventActor }
  | { type: 'zoomies-yowl'; caster: EventActor; phase: 'yowl1' | 'rally'; radius: number; duration: number; pushedEnemies?: EventActor[] }
  | { type: 'space-heater-cast'; player: EventActor }
  | { type: 'space-heater-place'; caster: EventActor; pos: Vec2; z: number }
  | { type: 'space-heater-pulse'; player: EventActor; gainedAny: boolean }
  | { type: 'shadow-clones-start'; player: EventActor }
  | {
      type: 'shadow-poof';
      ownerId: PlayerId;
      pos: Vec2;
      z: number;
      kind: 'split' | 'pop' | 'fade';
      duration: number;
      radius?: number;
      hit?: boolean;
    }
  | { type: 'shadow-clone-pop'; cloneActor: EventActor; hitEnemies?: EventActor[] }
  | { type: 'roomba-start'; player: EventActor }
  | { type: 'roomba-bump'; pos: Vec2; z: number; rider: EventActor; hitCat: boolean }
  | { type: 'roomba-end'; player: EventActor; zapped: boolean }
  | { type: 'roomba-vacuum-tick'; pos: Vec2; z: number; radius: number }

  // Map-specific environmental cues
  | { type: 'water-ready'; player: EventActor }
  | { type: 'water-refill'; player: EventActor }
  | { type: 'dryer-fluff'; player: EventActor }
  | { type: 'snow-chill'; player: EventActor }
  | { type: 'snow-warm'; player: EventActor }
  | { type: 'sprinkler-warn'; pos: Vec2 }
  | { type: 'sprinkler-start'; pos: Vec2 }
  | { type: 'sprinkler-hit'; pos: Vec2; attacker?: EventActor; outcome: 'activated' | 'reversed'; fromDart?: boolean }
  | { type: 'sprinkler-soak'; player: EventActor }
  | { type: 'bbq-dry-finish'; player: EventActor };

export interface CoreEventSink {
  emit(event: CoreEvent): void;
}
