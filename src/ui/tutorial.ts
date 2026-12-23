import type { AiManager } from '../ai';
import type { SoundEffects } from '../audio';
import { NEUTRAL_FRAME } from '../core/constants';
import {
  type CoreEvent,
  ENERGY_PENALTY_START_FRAC,
  GameEngine,
  SPRING_MAX_CARRY,
  WELL_FED_FRAC,
  WELL_FED_SPEED,
} from '../engine';
import type { InputManager } from '../input/inputManager';
import { BREEDS } from '../render/cat';
import type { Render3DController } from '../render3d/controller';
import { SKILL_NAMES, skillForBreed } from '../skills';
import {
  ArenaMap,
  CatBreed,
  InputDeviceSelection,
  KeyboardPresetId,
  PlayerControlFrame,
  PlayerState,
  TeamId,
  Vec2,
} from '../types';
import { gpCap, kbd } from './controlCaps';
import { el } from './dom';

/**
 * How to Play: a hands-on tutorial in the small Cozy Living Room. The player learns one thing at a
 * time next to a sparring cat that never hits back, then has to beat that cat (on Easy) in a real round.
 * Everything runs on the normal engine and the player's own settings and buttons.
 */

type Control = 'move' | 'jump' | 'dash' | 'melee' | 'dart';

interface Goal {
  text: () => string;
  /** How many times it has to happen (default 1). */
  need?: number;
}

/** Floor ring, plus a bouncing arrow for things and places (cats already have a status bar up there). */
interface Marker {
  pos: Vec2;
  z?: number;
  radius: number;
  arrow?: boolean;
}

interface Lesson {
  title: string;
  /** The player's Energy drains for real (otherwise it is topped up). */
  hungry?: boolean;
  text: () => string;
  /** Good to know, not required. Several tips take turns. */
  tips: string[];
  goals: Goal[];
  setup?: () => void;
  onEvent?: (ev: CoreEvent) => void;
  update?: () => void;
  marker?: () => Marker | null;
  /** Holds the next lesson back until the moment has played out. */
  settled?: () => boolean;
}

export interface TutorialDeps {
  engine: GameEngine;
  /** Null on a phone: the only controls are the ones on its screen, named by `touchCap`. */
  input: InputManager | null;
  touchCap?: (control: Control) => string;
  audio: SoundEffects;
  ai: Pick<AiManager, 'setTestRoster'>;
  render3d: Pick<Render3DController, 'projectToStage'>;
  /** Where the floor marker and the lesson card go (default: the stage). */
  hosts?: { mark: HTMLElement; card: HTMLElement };
  /** Every lesson is over; `won` is false when the player skipped the fight. */
  onFinished: (won: boolean) => void;
}

const STUDENT: CatBreed = 'milky';
const PARTNER: CatBreed = 'mocha';
const PARTNER_NAME = BREEDS[PARTNER].name;
const SKILL_NAME = SKILL_NAMES[skillForBreed(STUDENT)!];

// Open floor in the small living room (createLivingRoomArena), clear of all furniture
const PARTNER_HOME: Vec2 = { x: 930, y: 345 };
const WALK_SPOTS: Vec2[] = [
  { x: 190, y: 335 },
  { x: 453, y: 345 },
];
const ITEM_SPOTS: Vec2[] = [
  { x: 190, y: 335 },
  { x: 453, y: 345 },
  { x: 657, y: 345 },
  { x: 453, y: 610 },
  { x: 860, y: 610 },
];

/** Real seconds the ticked-off goals stay up before the next lesson. */
const PRAISE_SEC = 1.5;
/** Real seconds between a lost fight and the next try. */
const RETRY_SEC = 3.6;
const TIP_SEC = 7;
const HUNGRY_FRAC = 0.35;

const distance = (a: Vec2, b: Vec2) => Math.hypot(a.x - b.x, a.y - b.y);
const percent = (frac: number) => `${Math.round(frac * 100)}%`;

export class Tutorial {
  private lessons: Lesson[] = [];
  private index = 0;
  private counts: number[] = [];
  private active = false;
  /** The player's cat; a different object means the round was restarted. */
  private me: PlayerState | null = null;

  /** `performance.now()` when the current lesson was completed / the fight was lost. */
  private doneAt: number | null = null;
  private lostAt: number | null = null;
  private losses = 0;
  private partnerHitAt = 0;
  private partnerWalkingSince: number | null = null;
  private lastThrowAimed = false;
  private outOfSpringsAt: number | null = null;

  private before: {
    arena: ArenaMap;
    breeds: CatBreed[];
    teams: (TeamId | null)[];
    playerCount: number;
  } | null = null;
  /** Filled only once the tutorial has switched the player's controls. */
  private devicesBefore: { device: InputDeviceSelection; pinned: boolean }[] | null = null;

  private readonly card = el('section', 'lesson hidden');
  private readonly mark = el('div', 'lesson-mark hidden', '<svg aria-hidden="true"><polygon /></svg><i></i>');
  private readonly ring = this.mark.querySelector('polygon')!;
  private readonly arrow = this.mark.querySelector('i')!;
  private cardKey = '';

  constructor(private readonly deps: TutorialDeps) {
    this.card.setAttribute('role', 'status');
    const stage = document.querySelector<HTMLElement>('.stage-wrap')!;
    (deps.hosts?.mark ?? stage).append(this.mark);
    (deps.hosts?.card ?? stage).append(this.card);
    this.card.addEventListener('click', (e) => {
      const skip = (e.target as HTMLElement).closest<HTMLElement>('.lesson-skip');
      if (!skip) return;
      skip.blur();
      this.skipLesson();
    });
    if (deps.input) window.addEventListener('keydown', this.onKeyDown, true);
  }

  isActive(): boolean {
    return this.active;
  }

  start(): void {
    const { engine, input, ai } = this.deps;
    if (this.active) this.stop();
    this.before = {
      arena: engine.arena,
      breeds: [...engine.breeds],
      teams: [...engine.teams],
      playerCount: engine.playerCount,
    };
    this.active = true;
    this.losses = 0;
    this.lessons = this.buildLessons();
    document.body.classList.add('tutorial-active');

    engine.paused = true; // no round-start fanfare while the room is being set up
    engine.roundIntroEnabled = false;
    engine.setRandomArenaRotation(null);
    engine.setTeams(null);
    engine.setBreed(0, STUDENT);
    engine.setBreed(1, PARTNER);
    engine.setPlayerCount(2);
    engine.setArena('living-room', 'small', true);
    engine.onEvent = (ev) => this.onEvent(ev);
    input?.setActiveSlotCount(2);
    ai.setTestRoster([null, 'easy']);
    this.enterLesson(0);
  }

  /** Puts the cats, room and controls back the way they were. The caller resets the round. */
  stop(): void {
    if (!this.active) return;
    const { engine, input, ai } = this.deps;
    this.active = false;
    this.me = null;
    this.card.classList.add('hidden');
    this.mark.classList.add('hidden');
    document.body.classList.remove('tutorial-active');
    engine.onEvent = null;
    engine.autoSpawns = true;
    ai.setTestRoster([]);
    if (this.before) {
      engine.arena = this.before.arena;
      engine.breeds = this.before.breeds;
      engine.teams = this.before.teams;
      engine.playerCount = this.before.playerCount;
      this.before = null;
    }
    if (this.devicesBefore && input) {
      const pads = new Set(input.getConnectedGamepads().map((pad) => pad.index));
      this.devicesBefore.forEach(({ device, pinned }, id) => {
        if (device.kind === 'gamepad' && !pads.has(device.gamepadIndex)) return;
        input.assignDevice(id, device, { rumble: false, persist: false, pinKeyboard: pinned });
      });
      this.devicesBefore = null;
    }
  }

  restartLesson(): void {
    if (this.active) this.enterLesson(this.index);
  }

  skipLesson(): void {
    if (this.active && !this.deps.engine.paused) this.nextLesson(false);
  }

  /** Until the fight the sparring cat only watches the player and strolls back to its spot. */
  steerPartner(frames: PlayerControlFrame[]): void {
    const partner = this.deps.engine.players[1];
    if (!this.active || this.inFight() || !partner || !this.me) return;
    const now = performance.now();
    const toHome = { x: PARTNER_HOME.x - partner.pos.x, y: PARTNER_HOME.y - partner.pos.y };
    const away = Math.hypot(toHome.x, toHome.y);
    if (away < 16) this.partnerWalkingSince = null;
    else if (away > 60 && now - this.partnerHitAt > 1400) this.partnerWalkingSince ??= now;

    const toMe = { x: this.me.pos.x - partner.pos.x, y: this.me.pos.y - partner.pos.y };
    const face = distance(this.me.pos, partner.pos) || 1;
    const frame: PlayerControlFrame = {
      ...NEUTRAL_FRAME,
      aimVector: { x: toMe.x / face, y: toMe.y / face },
    };
    if (this.partnerWalkingSince !== null) {
      if (now - this.partnerWalkingSince > 6000) {
        // Stuck behind the furniture
        partner.pos = { ...PARTNER_HOME };
      } else {
        frame.directMoveVector = { x: (toHome.x / away) * 0.6, y: (toHome.y / away) * 0.6 };
        frame.aimVector = frame.directMoveVector;
      }
    }
    frames[1] = frame;
  }

  /** Called every frame after the engine step. */
  update(now: number): void {
    const { engine } = this.deps;
    if (!this.active || engine.paused) return;
    if (engine.players[0] !== this.me) this.enterLesson(this.index);
    this.followActiveDevice();

    const lesson = this.lessons[this.index];
    if (!this.inFight()) this.keepSafe();
    lesson.update?.();
    // A lesson can start the next round itself
    if (!this.active) return;

    if (this.doneAt === null && lesson.goals.every((goal, i) => this.counts[i] >= (goal.need ?? 1))) {
      this.doneAt = now;
      if (!this.inFight()) this.deps.audio.onSkillReady({ x: 0.5 });
    }
    if (this.doneAt !== null && now - this.doneAt > PRAISE_SEC * 1000 && (lesson.settled?.() ?? true)) {
      this.nextLesson(true);
      if (!this.active) return;
    }
    this.renderCard(now);
    this.renderMarker();
  }

  // ---------------------------------------------------------------------------
  // Lessons
  // ---------------------------------------------------------------------------

  private buildLessons(): Lesson[] {
    const { engine } = this.deps;
    const { dashEnabled, skillsEnabled } = engine.config;
    const key = (control: Control) => this.controlCap(control);
    const partnerMarker = (): Marker => ({ pos: engine.players[1].pos, z: engine.players[1].z, radius: 44 });

    const lessons: (Lesson | false)[] = [
      {
        title: 'Walk around',
        text: () => `Move with ${key('move')}.`,
        tips: [],
        goals: [{ text: () => 'Walk to the glowing spots', need: WALK_SPOTS.length }],
        update: () => {
          const spot = WALK_SPOTS[this.counts[0]];
          if (spot && distance(this.me!.pos, spot) < 46) this.count(0);
        },
        marker: () => {
          const pos = WALK_SPOTS[this.counts[0]];
          return pos ? { pos, radius: 42, arrow: true } : null;
        },
      },
      {
        title: 'Jump',
        text: () => `Walk right up to the coffee table, then tap ${key('jump')} while still pushing toward it.`,
        tips: ['From high up, your springs fly farther and hit harder.'],
        goals: [{ text: () => 'Jump onto the furniture' }],
        onEvent: (ev) => {
          if (ev.type === 'land' && ev.player.id === 0 && ev.onFurniture) this.count(0);
        },
        marker: () => {
          const top = engine.arena.obstacles.find((o) => o.prop === 'coffee-table')!;
          return {
            pos: { x: top.x + top.w / 2, y: top.y + top.h / 2 },
            z: top.surfaceHeight,
            radius: 48,
            arrow: true,
          };
        },
      },
      dashEnabled && {
        title: 'Dash',
        text: () => `Tap ${key('dash')} for a burst of speed.`,
        tips: ['Each dash costs a little Energy.'],
        goals: [{ text: () => 'Dash', need: 2 }],
        onEvent: (ev) => {
          if (ev.type === 'dash' && ev.player.id === 0) this.count(0);
        },
      },
      {
        title: 'Swipe',
        text: () => `Walk up to ${PARTNER_NAME} and tap ${key('melee')} to swipe with your paw.`,
        tips: ['A missed swipe leaves you open for a moment, so get close first.'],
        goals: [{ text: () => `Swipe ${PARTNER_NAME}`, need: 3 }],
        onEvent: (ev) => {
          if (ev.type === 'hit-player' && ev.target.id === 1 && ev.cause === 'melee') this.count(0);
        },
        marker: partnerMarker,
      },
      {
        title: 'Toy Springs',
        text: () => `Tap ${key('dart')} for a quick throw that homes in, or hold it to aim and let go to throw.`,
        tips: [
          `You can carry ${SPRING_MAX_CARRY}. Walk over a spring on the floor to pick it up.`,
          'Springs bounce off walls and can hit you too.',
        ],
        goals: [
          { text: () => `Hit ${PARTNER_NAME} with a quick throw` },
          { text: () => 'Hit with an aimed throw' },
        ],
        setup: () => {
          this.me!.springs = SPRING_MAX_CARRY;
          this.outOfSpringsAt = null;
        },
        onEvent: (ev) => {
          if (ev.type === 'dart-throw' && ev.attacker.id === 0) {
            this.lastThrowAimed = Boolean(engine.darts[engine.darts.length - 1]?.precision);
          }
          if (ev.type === 'hit-player' && ev.target.id === 1 && ev.cause === 'spring') {
            this.count(this.lastThrowAimed ? 1 : 0);
          }
        },
        update: () => this.refillSprings(),
        marker: partnerMarker,
      },
      {
        title: 'Energy',
        hungry: true,
        text: () =>
          `Below ${percent(ENERGY_PENALTY_START_FRAC)} Energy you slow down and hit softer. ` +
          `From ${percent(WELL_FED_FRAC)} up you run ${percent(WELL_FED_SPEED - 1)} faster.`,
        tips: ['The feeder under the window pours out kibble, which also heals you a little.'],
        goals: [
          { text: () => `Open the treat with ${key('melee')}` },
          { text: () => `Hold ${key('melee')} to eat until you are Well-Fed` },
        ],
        setup: () => {
          engine.setPlayerEnergy(0, this.me!.maxEnergy * HUNGRY_FRAC);
          engine.treats = [];
        },
        onEvent: (ev) => {
          if (ev.type === 'treat-open' && ev.attacker.id === 0) this.count(0);
        },
        update: () => {
          if (this.me!.energy >= this.me!.maxEnergy * WELL_FED_FRAC) this.count(1);
          else if (engine.treats.length === 0) engine.placeTreat(this.itemSpot());
        },
        marker: () => {
          const treat = engine.treats[0];
          return treat && this.doneAt === null ? { pos: treat.pos, radius: 34, arrow: true } : null;
        },
      },
      {
        title: skillsEnabled ? 'Boxes and skills' : 'Mystery boxes',
        text: () =>
          skillsEnabled
            ? `A box gives you a random power-up and charges your skill. When it is full, hold ${key('jump')}.`
            : 'A box gives you a random power-up.',
        tips: skillsEnabled
          ? ['Dashing and eating charge your skill too.', 'Every cat has a different skill.']
          : [],
        goals: [
          { text: () => `Break the box with ${key('melee')}` },
          ...(skillsEnabled ? [{ text: () => `Hold ${key('jump')} for ${SKILL_NAME}` }] : []),
        ],
        setup: () => {
          engine.boxes = [];
          engine.placeBox(this.itemSpot());
          this.me!.skillMeter = Math.min(this.me!.skillMeter, 50);
        },
        onEvent: (ev) => {
          if (ev.type === 'box-break' && ev.attacker?.id === 0) this.count(0);
          if (ev.type === 'hairball-start' && ev.player.id === 0) this.count(1);
        },
        update: () => {
          if (this.counts[0] > 0 && !this.counts[1]) engine.fillSkillMeter(0);
        },
        marker: () => {
          const box = engine.boxes[0];
          return box ? { pos: box.pos, radius: 38, arrow: true } : null;
        },
        settled: () => !this.me!.skillActive,
      },
      {
        title: 'Your first fight',
        text: () => `${PARTNER_NAME} fights back now. Use everything you just learned.`,
        tips: [
          'Water balloons on the floor burst when you walk into them. Jump over or stay clear.',
          'Low on Energy? Find a treat or the feeder.',
          'Swat cups and remotes off the furniture onto cats below.',
          'Swipe a sofa pillow to pick it up, then swing or throw it.',
        ],
        goals: [{ text: () => `Knock out ${PARTNER_NAME}` }],
        setup: () => this.startFight(),
        update: () => this.watchFight(),
        settled: () => {
          const finish = engine.dramaticFinish;
          return !finish || finish.elapsed >= finish.resultsDelaySec;
        },
      },
    ];
    return lessons.filter((lesson): lesson is Lesson => lesson !== false);
  }

  private inFight(): boolean {
    return this.index === this.lessons.length - 1;
  }

  private enterLesson(index: number): void {
    const { engine } = this.deps;
    this.index = index;
    const lesson = this.lessons[index];
    this.counts = lesson.goals.map(() => 0);
    this.doneAt = this.lostAt = null;
    this.partnerWalkingSince = null;
    if (!this.inFight()) {
      engine.autoSpawns = false;
      engine.roundIntroEnabled = false;
      engine.roundIntroPlayed = true; // no "FIGHT!" banner over a practice lesson
      if (engine.players[0] !== this.me) {
        engine.cancelRoundIntro();
        engine.clearLooseItems();
        engine.players[1].pos = { ...PARTNER_HOME };
      }
    }
    this.me = engine.players[0];
    lesson.setup?.();
  }

  private nextLesson(won: boolean): void {
    if (this.inFight()) this.deps.onFinished(won);
    else this.enterLesson(this.index + 1);
  }

  private count(goal: number): void {
    const need = this.lessons[this.index].goals[goal]?.need ?? 1;
    if (this.counts[goal] < need) this.counts[goal]++;
  }

  private onEvent(ev: CoreEvent): void {
    if (ev.type === 'hit-player' && ev.target.id === 1) this.partnerHitAt = performance.now();
    if (this.doneAt === null) this.lessons[this.index].onEvent?.(ev);
  }

  /** Nobody gets knocked out during practice, and Energy only matters once it has been explained. */
  private keepSafe(): void {
    for (const p of this.deps.engine.players) {
      if (p.hp < p.maxHp * 0.5) p.hp = p.maxHp;
      if (p.id !== 0 || !this.lessons[this.index].hungry) {
        p.energy = Math.max(p.energy, p.maxEnergy * 0.8);
      }
    }
  }

  /** A floor spot near the player, but not underfoot or next to the sparring cat. */
  private itemSpot(): Vec2 {
    const partner = this.deps.engine.players[1];
    const free = ITEM_SPOTS.filter(
      (spot) => distance(spot, this.me!.pos) > 100 && distance(spot, partner.pos) > 160
    );
    free.sort((a, b) => distance(a, this.me!.pos) - distance(b, this.me!.pos));
    return free[0] ?? ITEM_SPOTS[0];
  }

  private refillSprings(): void {
    const { engine } = this.deps;
    const me = this.me!;
    if (me.springs + me.megaShotCharges > 0 || engine.darts.some((dart) => !dart.grounded)) {
      this.outOfSpringsAt = null;
      return;
    }
    const now = performance.now();
    this.outOfSpringsAt ??= now;
    if (now - this.outOfSpringsAt < 1200) return;
    me.springs = 1;
    const lying = engine.darts.filter((dart) => dart.grounded);
    if (lying.length > 2) engine.darts = engine.darts.filter((dart) => dart !== lying[0]);
  }

  private startFight(): void {
    const { engine, audio } = this.deps;
    engine.autoSpawns = true;
    engine.roundIntroEnabled = true;
    engine.resetRound(true);
    this.me = engine.players[0];
    // A head start, and a bigger one after every loss
    const partner = engine.players[1];
    partner.hp = partner.maxHp * Math.max(0.4, 0.8 - 0.2 * this.losses);
    audio.preloadVictoryMusic();
  }

  private watchFight(): void {
    const { engine } = this.deps;
    // Mocha's giant scratcher is too much for a first fight
    engine.players[1].skillMeter = Math.min(engine.players[1].skillMeter, 50);
    if (engine.winnerId === null) return;
    if (engine.winnerId === 0) {
      this.count(0);
      return;
    }
    const now = performance.now();
    this.lostAt ??= now;
    if (now - this.lostAt < RETRY_SEC * 1000) return;
    this.losses++;
    this.enterLesson(this.index);
  }

  // ---------------------------------------------------------------------------
  // Controls: the lesson follows whichever device the player picks up
  // ---------------------------------------------------------------------------

  private followActiveDevice(): void {
    const { input } = this.deps;
    if (!input) return;
    const mine = input.getPlayerDevice(0);
    const pads = input.getConnectedGamepads().filter((pad) => pad.buttonsPressed.length > 0);
    if (!pads.length || pads.some((pad) => mine.kind === 'gamepad' && mine.gamepadIndex === pad.index)) return;
    this.useDevice({ kind: 'gamepad', gamepadIndex: pads[0].index });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const { engine, input } = this.deps;
    if (!input || !this.active || engine.paused || e.repeat) return;
    if (e.code === 'Tab') {
      e.preventDefault();
      this.skipLesson();
      return;
    }
    const mine = input.getPlayerDevice(0);
    const uses = (preset: KeyboardPresetId) => Object.values(input.getKeyboardPreset(preset)).includes(e.code);
    if (mine.kind === 'keyboard' && uses(mine.preset)) return;
    const preset = (['wasd', 'arrows'] as const).find(uses);
    if (preset) this.useDevice({ kind: 'keyboard', preset });
  };

  private useDevice(device: InputDeviceSelection): void {
    const { input } = this.deps;
    if (!input) return;
    this.devicesBefore ??= input
      .getBindings()
      .map((b) => ({ device: structuredClone(b.device), pinned: Boolean(b.keyboardPinned) }));
    input.assignDevice(0, device, { rumble: false, persist: false });
  }

  private controlCap(control: Control): string {
    const { input, touchCap } = this.deps;
    if (!input) return touchCap?.(control) ?? control;
    const summary = input.getPlayerDeviceSummary(0);
    if (summary.kind === 'gamepad') {
      if (control === 'move') return '<span class="gp-cap default">Stick</span>';
      return gpCap(input.getBindings()[0].gamepad[control], summary.gamepadKind ?? 'switch-pro');
    }
    const keys = input.getEffectiveKeyboardBindings(0);
    if (control === 'move') return [keys.up, keys.left, keys.down, keys.right].map(kbd).join('');
    return kbd(keys[control]);
  }

  // ---------------------------------------------------------------------------
  // On-screen card and floor marker
  // ---------------------------------------------------------------------------

  private renderCard(now: number): void {
    const { engine } = this.deps;
    // The round intro and the knockout own the screen
    const show = !engine.roundIntro && (engine.winnerId === null || this.lostAt !== null);
    this.card.classList.toggle('hidden', !show);
    if (!show) return;

    const lesson = this.lessons[this.index];
    const lost = this.lostAt !== null;
    const tip = lesson.tips.length ? lesson.tips[Math.floor(now / (TIP_SEC * 1000)) % lesson.tips.length] : '';
    const goals = lesson.goals
      .map((goal, i) => {
        const need = goal.need ?? 1;
        const done = this.counts[i] >= need;
        const tally = need > 1 ? ` <b>${this.counts[i]}/${need}</b>` : '';
        return `<li${done ? ' class="done"' : ''}><span>${goal.text()}${tally}</span></li>`;
      })
      .join('');
    const html = `
      <div class="lesson-head">
        <h2>${lost ? 'So close!' : lesson.title}</h2>
        <span class="lesson-step">${this.index + 1} of ${this.lessons.length}</span>
        <button type="button" class="lesson-skip" tabindex="-1">Skip${this.deps.input ? ' <kbd>Tab</kbd>' : ''}</button>
      </div>
      <p>${lost ? `Shake it off. ${PARTNER_NAME} starts the next round with less health.` : lesson.text()}</p>
      <ul>${goals}</ul>
      ${tip && !lost ? `<p class="lesson-tip">${tip}</p>` : ''}`;
    if (html !== this.cardKey) {
      this.cardKey = html;
      this.card.innerHTML = html;
    }
    this.card.classList.toggle('done', this.doneAt !== null);
  }

  private renderMarker(): void {
    const { engine, render3d } = this.deps;
    const spot = this.doneAt === null && !engine.roundIntro ? this.lessons[this.index].marker?.() : null;
    const z = spot?.z ?? 0;
    const top = spot && render3d.projectToStage(spot.pos.x, spot.pos.y, z + 46);
    this.mark.classList.toggle('hidden', !top);
    if (!spot || !top) return;
    const points: string[] = [];
    for (let i = 0; i < 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      const pt = render3d.projectToStage(
        spot.pos.x + Math.cos(a) * spot.radius,
        spot.pos.y + Math.sin(a) * spot.radius,
        z + 1
      )!;
      points.push(`${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
    }
    this.ring.setAttribute('points', points.join(' '));
    this.arrow.classList.toggle('hidden', !spot.arrow);
    this.arrow.style.transform = `translate(${top.x.toFixed(1)}px, ${top.y.toFixed(1)}px)`;
  }
}
