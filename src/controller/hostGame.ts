import { ARENA_MAPS } from '../arena';
import { aiDifficultyLabel, arenaSizeLabel, type I18nKey, isZh, t, teamName, toggleLocale } from '../i18n';
import {
  guestPlayer, HOST_PLAYER, type MatchSetup, type SetupCat, TEAM_MAX,
} from '../phoneView/duoProtocol';
import type { PhoneLessons } from '../phoneView/phoneLessons';
import { PhoneMatch, randomMap } from '../phoneView/phoneMatch';
import type { PhoneGameView } from '../phoneView/view';
import { readStorageJson, writeStorageJson } from '../storage';
import {
  type ArenaSize, type CatBreed, DEFAULT_AI_DIFFICULTY, nextAiDifficulty, parseAiDifficulty, type PlayerId,
  type TeamId,
} from '../types';
import type { FriendLink } from './friendLink';
import { mapName } from '../ui/mapCover';
import { runPhoneBoot } from './phoneBoot';
import { catPortrait, mapPhoto } from './pictures';
import {
  button, el, type PadPage, PhoneGame, type Pick, picture, randomBreed, savedBreed, type ScreenId,
} from './phoneGame';

const SETUP_KEY = 'kitty_brawl_phone_setup_v2';
/** The VS screen stays at least this long; it also covers the loading. */
const VS_MS = 2200;
/** A friend whose phone takes longer than this joins the running round. */
const FRIEND_LOAD_MS = 15_000;
const VOLUMES = ['music', 'sfx', 'voice'] as const;

/** Last time's teams. A friend's place went to an AI cat, and the AI cats are new ones. */
function loadSetup(): MatchSetup {
  const saved = readStorageJson(SETUP_KEY) as Partial<Record<'teams' | 'difficulty' | 'arena' | 'size', unknown>> | null;
  let teams = Array.isArray(saved?.teams) ? saved.teams.filter((v): v is TeamId => v === 0 || v === 1) : [];
  const count = (team: TeamId) => teams.filter((v) => v === team).length;
  if (!count(0) || !count(1) || count(0) > TEAM_MAX || count(1) > TEAM_MAX) teams = [0, 0, 1, 1];
  const breeds: CatBreed[] = [savedBreed()];
  while (breeds.length < teams.length) breeds.push(randomBreed(breeds));
  return {
    cats: teams.map((team, id) => ({ team, breed: breeds[id], by: id === HOST_PLAYER ? 'host' : 'ai' })),
    difficulty: parseAiDifficulty(saved?.difficulty as string | undefined) ?? DEFAULT_AI_DIFFICULTY,
    arena: ARENA_MAPS.find((m) => m.id === saved?.arena)?.id ?? null,
    size: saved?.size === 'large' ? 'large' : 'small',
  };
}

/**
 * Runs the whole game on this phone, alone against AI or with a friend's phone joined to it, through the
 * big screen's flow: title, main menu, cat, teams, room, VS, match, results. The main menu also has the
 * lessons, and what only makes sense on a phone: inviting a friend and becoming a controller.
 */
export class HostGame extends PhoneGame {
  private readonly setup = loadSetup();
  private view: Promise<PhoneGameView> | null = null;
  private match: PhoneMatch | null = null;
  private lessons: PhoneLessons | null = null;
  private learning = false;
  /** The picture is drawing and the game runs. */
  private live = false;
  /** The map is on screen, though the game may wait for the VS screen or the friend. */
  private pictureOn = false;
  private vsUntil = 0;
  /** Where the next match starts. A random map is drawn early, so it can load during the menus. */
  private nextMap = this.setup.arena ?? randomMap([]);
  private lastMap = this.setup.arena ?? ARENA_MAPS[0].id;
  /** The map the friend's phone has on screen. */
  private friendMap: string | null = null;
  private friendWaitUntil = 0;
  private friends: FriendLink | null = null;
  /** The friend's cat in this match, kept for them while their phone is gone. */
  private friendId: PlayerId = -1;
  private readonly helpEl = document.getElementById('pad-help')!;
  private readonly statsEl = document.getElementById('view-stats')!;

  constructor(page: PadPage) {
    super(page);
    this.buildTitle();
    this.buildMain();
    this.buildOptions();
    this.buildSelectControls();
    this.buildTeams();
    this.buildStage();
    this.buildLessonsDone();
    this.buildMatchActions();
    this.statsEl.addEventListener('click', () => void this.view?.then((v) => v.toggleFps()));
    this.show('title');
    void runPhoneBoot(async (onProgress) => {
      const [view] = await Promise.all([this.loadView(), import('../phoneView/phoneLessons')]);
      await view.prepare(new PhoneMatch(this.setup, this.nextMap).engine, onProgress);
    });
    // This page was reloaded with a friend connected: let them back in
    void import('./friendLink').then(({ wasInviting }) => {
      if (wasInviting()) void this.openFriends(false);
    });
  }

  public override setPad(x: number, y: number, buttons: number): void {
    super.setPad(x, y, buttons);
    if (this.learning) this.lessons?.setPad(x, y, buttons);
    else this.match?.setPad(HOST_PLAYER, x, y, buttons);
  }

  // -------------------------------------------------------------------------
  // The friend's phone
  // -------------------------------------------------------------------------

  private async openFriends(showCard: boolean): Promise<void> {
    if (!this.friends) {
      const { FriendLink } = await import('./friendLink');
      this.friends ??= new FriendLink(this.page.app, {
        onChange: () => this.onFriendChange(),
        onPad: ({ stickX, stickY, buttons }) => this.match?.setPad(this.friendId, stickX, stickY, buttons),
        onAction: (action) => {
          if (action.act === 'pick') this.onFriendPick(action.breed);
          else if (action.act === 'ready') this.friendMap = action.map;
          else if (!this.match) return;
          else if (action.act === 'pause' && this.canPause()) this.onPause();
          else if (action.act === 'resume' && this.card === 'pause') this.onResume();
          else if (action.act === 'rematch' && this.card === 'results') this.onRematch();
          else if (action.act === 'leave' && this.card !== 'none') this.onLeave();
        },
      });
    }
    if (showCard) this.friends.showCard();
    this.refresh();
  }

  private friendIsHere(): boolean {
    return this.friends?.connected ?? false;
  }

  private onFriendChange(): void {
    const { cats } = this.setup;
    const here = this.friendIsHere();
    if (here) {
      // The friend takes over an AI cat: a teammate if there is one, else a rival
      if (!cats.some((c) => c.by === 'ai')) this.addAi(this.count(0) > this.count(1) ? 1 : 0);
      if (cats[this.friendId]?.by !== 'ai') {
        const own = cats[HOST_PLAYER].team;
        const mate = cats.findIndex((c) => c.by === 'ai' && c.team === own);
        this.friendId = mate >= 0 ? mate : cats.findIndex((c) => c.by === 'ai');
      }
      cats[this.friendId].by = 'guest';
    } else {
      const id = guestPlayer(this.setup);
      if (id >= 0) cats[id].by = 'ai';
    }
    this.match?.setPresent(this.friendId, here);
    this.notify(here ? 'duo.friendHere' : this.match ? 'duo.friendGone' : 'duo.friendLeft');
    this.refresh();
  }

  private onFriendPick(breed: CatBreed): void {
    const id = guestPlayer(this.setup);
    if (this.match || id < 0 || breed === this.setup.cats[HOST_PLAYER].breed) return;
    this.setBreed(id, breed);
  }

  // -------------------------------------------------------------------------
  // Cats and teams
  // -------------------------------------------------------------------------

  protected ownPick(): Pick {
    return { id: HOST_PLAYER, breed: this.setup.cats[HOST_PLAYER].breed };
  }

  protected friendPick(): Pick | null {
    const id = guestPlayer(this.setup);
    return id < 0 ? null : { id, breed: this.setup.cats[id].breed };
  }

  protected map(): string {
    return this.game()?.engine.arena.id ?? this.nextMap;
  }

  protected cats(): readonly SetupCat[] {
    return this.learning
      ? this.lessons!.engine.players.map((p) => ({ breed: p.breed, team: p.id as TeamId, by: p.isAi ? 'ai' : 'host' }))
      : this.setup.cats;
  }

  protected onPick(breed: CatBreed): void {
    if (this.match || breed === this.friendPick()?.breed) return;
    this.saveBreed(breed);
    this.setBreed(HOST_PLAYER, breed);
  }

  /** People get the cat they want; an AI that had it takes another. */
  private setBreed(id: PlayerId, breed: CatBreed): void {
    const { cats } = this.setup;
    cats[id].breed = breed;
    const twin = cats.find((c, other) => other !== id && c.breed === breed);
    if (twin) twin.breed = this.freeBreed();
    this.refresh();
  }

  private freeBreed(): CatBreed {
    return randomBreed(this.setup.cats.map((c) => c.breed));
  }

  private count(team: TeamId): number {
    return this.setup.cats.filter((c) => c.team === team).length;
  }

  private addAi(team: TeamId): void {
    if (this.count(team) >= TEAM_MAX) return;
    this.setup.cats.push({ team, breed: this.freeBreed(), by: 'ai' });
    this.refresh();
  }

  private removeAi(id: PlayerId): void {
    this.setup.cats.splice(id, 1);
    this.friendId = guestPlayer(this.setup); // ids after the removed cat moved up
    this.refresh();
  }

  /** On a full side an AI cat makes room by changing sides too. */
  private switchSide(id: PlayerId): void {
    const { cats } = this.setup;
    const from = cats[id].team;
    const to: TeamId = from === 0 ? 1 : 0;
    if (this.count(to) >= TEAM_MAX) cats.find((c) => c.team === to && c.by === 'ai')!.team = from;
    cats[id].team = to;
    this.refresh();
  }

  // -------------------------------------------------------------------------
  // Match
  // -------------------------------------------------------------------------

  private loadView(): Promise<PhoneGameView> {
    if (this.view) return this.view;
    const view = import('../phoneView/view').then(
      ({ PhoneGameView }) =>
        new PhoneGameView({
          stage: document.getElementById('view-stage')!,
          getPlayerId: () => HOST_PLAYER,
          onShown: (shown) => this.onShown(shown),
          onLoading: (progress) => this.onLoading(progress),
          onStats: (text) => (this.statsEl.textContent = this.audio.isUnlocked() ? text : `${text} · 🔇`),
          onFailed: (reason) => this.onViewFailed(reason),
        })
    );
    this.view = view;
    view.catch(() => {
      if (this.view === view) this.view = null;
    });
    return view;
  }

  private startMatch(size: ArenaSize): void {
    if (this.match) return;
    const { setup } = this;
    setup.size = size;
    writeStorageJson(SETUP_KEY, {
      teams: setup.cats.map((c) => c.team), difficulty: setup.difficulty, arena: setup.arena, size,
    });
    this.friendId = guestPlayer(setup);
    const map = setup.arena ?? this.nextMap;
    this.match = new PhoneMatch(setup, map, this.audio);
    this.nextMap = randomMap([map]);
    this.holdGame();
    this.vsUntil = performance.now() + VS_MS;
    this.show('vs');
    this.showPicture();
  }

  /** The game that has the screen, or is about to. */
  private game(): PhoneMatch | PhoneLessons | null {
    return this.learning ? this.lessons : this.match;
  }

  /** Also used after the browser took the graphics away: the match itself is still here. */
  private showPicture(): void {
    const game = this.game()!;
    this.loadView()
      .then((view) => {
        if (this.game() === game) {
          view.play({ engine: game.engine, advance: (_now, dt) => this.tick(dt) });
        }
      })
      .catch(() => {
        if (this.game() !== game) return;
        this.quitTo(this.learning ? 'main' : 'stage');
        this.notify('pad.viewLoadFailed');
      });
  }

  private onShown(shown: boolean): void {
    this.pictureOn = shown;
    if (shown) return;
    this.live = false;
    this.page.app.classList.remove('game-view');
  }

  private onLoading(progress: number | null): void {
    this.pictureOn = progress === null;
    if (this.live) this.holdGame();
    this.showProgress(progress ?? 1);
  }

  /** Nobody moves until the map is there, on the friend's phone too. */
  private holdGame(): void {
    this.live = false;
    this.friendMap = null;
    this.friendWaitUntil = 0;
    this.setWaiting(true);
    this.refresh();
  }

  private canGoLive(): boolean {
    const now = performance.now();
    if (!this.pictureOn || now < this.vsUntil) return false;
    if (this.learning || !this.friendIsHere() || this.friendMap === this.map()) return true;
    if (!this.friendWaitUntil) {
      this.friendWaitUntil = now + FRIEND_LOAD_MS;
      this.showProgress(1, t('duo.waitingLoad'));
    }
    return now > this.friendWaitUntil;
  }

  private goLive(): void {
    this.live = true;
    this.page.app.classList.add('game-view');
    this.setWaiting(false);
    if (!this.started) {
      if (this.learning) this.lessons!.engine.paused = false;
      else this.match!.start();
      this.showMatch();
    }
    this.refresh();
  }

  private tick(dt: number): void {
    const game = this.game();
    if (!game) return;
    const { engine } = game;
    if (!this.live) {
      if (!this.canGoLive()) {
        engine.paused = true;
        if (!this.learning) this.friends?.stream(engine, true); // the friend's phone loads the map too
        return;
      }
      this.goLive();
    }
    const reading = !this.helpEl.hidden || this.page.app.classList.contains('layout-editing');
    // Reading the help must not freeze a friend's game
    engine.paused = this.card !== 'none' || (reading && (this.learning || !this.friendIsHere()));
    game.step(dt);
    if (this.game() !== game) return; // that was the last lesson
    this.afterFrame(engine);
    if (this.learning) return;
    this.friends?.stream(engine, true);
    if (this.match!.phase === 'match-over' && this.card === 'none' && engine.winnerTeam !== null) {
      this.setCard('results', { team: engine.winnerTeam, wins: [engine.teamWins[0], engine.teamWins[1]] });
    }
  }

  protected onPause(): void {
    this.setCard('pause', null);
  }

  protected onResume(): void {
    this.setCard('none', null);
    if (!this.game() || this.live) return;
    this.setWaiting(true);
    this.showPicture();
  }

  protected onRematch(): void {
    this.match!.start(true);
    this.onResume();
  }

  private restart(): void {
    if (this.learning) this.lessons!.restartLesson();
    else this.match!.engine.resetRound(false);
    this.onResume();
  }

  protected onLeave(): void {
    this.quitTo('select');
  }

  private quitTo(screen: ScreenId): void {
    const { match } = this;
    this.match = null;
    if (this.learning) this.lessons!.stop();
    this.setLearning(false);
    // Queued before the next match's `play`, which then counts as a fresh picture
    void this.view?.then((v) => v.stop()).catch(() => {});
    if (match) this.friends?.stream(match.engine, false);
    this.endMatch(screen);
  }

  protected coverPicture(covered: boolean): void {
    void this.view?.then((v) => (v.covered = covered)).catch(() => {});
  }

  private onViewFailed(reason: 'slow' | 'lost' | 'load'): void {
    void this.view?.then((v) => v.dispose()).catch(() => {});
    this.view = null;
    const notice = ({ slow: 'solo.slow', lost: 'solo.lost', load: 'pad.viewLoadFailed' } as const)[reason];
    if (reason !== 'slow' && this.started) {
      // Browsers take the graphics of a page in the background; "Resume" loads them again
      this.setWaiting(false);
      if (this.card === 'none') this.onPause();
      if (!document.hidden) this.notify(notice);
      return;
    }
    if (this.game()) this.quitTo(this.learning ? 'main' : 'teams');
    if (!document.hidden) this.notify(notice);
  }

  // -------------------------------------------------------------------------
  // How to Play
  // -------------------------------------------------------------------------

  private async startLessons(): Promise<void> {
    if (this.game()) return;
    try {
      if (!this.lessons) {
        const [{ PhoneLessons }, view] = await Promise.all([import('../phoneView/phoneLessons'), this.loadView()]);
        let current = view;
        const picture = () => {
          void this.view?.then((v) => (current = v)); // a lost picture comes back as a new one
          return current;
        };
        this.lessons ??= new PhoneLessons(this.audio, {
          render3d: {
            projectToStage: (x, y, z) => picture().project(x, y, z),
            setFloorMarker: (spot) => picture().setFloorMarker(spot),
          },
          hosts: { mark: document.getElementById('view-stage')!, card: this.page.app },
          onFinished: (won) => {
            this.quitTo('lessons-done');
            this.audio.setResultsMusic(won);
          },
        });
      }
    } catch {
      this.notify('pad.viewLoadFailed');
      return;
    }
    if (this.game() || (this.screen !== 'main' && this.screen !== 'lessons-done')) return;
    this.setLearning(true);
    this.vsUntil = 0;
    this.lessons.start();
    this.waiting = true;
    this.show('loading');
    this.showProgress(0);
    this.audio.setResultsMusic(false);
    this.showPicture();
  }

  private setLearning(on: boolean): void {
    this.learning = on;
    this.page.app.classList.toggle('learning', on);
  }

  private buildLessonsDone(): void {
    const screen = this.addScreen('lessons-done', 'pm-wall');
    const notes = el('ul', 'pm-notes');
    for (const key of ['phone.noteHeal', 'phone.noteRevive', 'phone.noteCats'] as const) {
      notes.append(this.text('li', '', () => t(key)));
    }
    const foot = el('footer', 'pm-foot');
    const actions = el('div', 'pm-actions');
    const leaveTo = (next: ScreenId) => () => {
      this.audio.setResultsMusic(false);
      this.show(next);
    };
    actions.append(
      this.textButton('pm-btn', () => t('results.mainMenu'), leaveTo('main')),
      this.textButton('pm-btn', () => t('phone.practiceAgain'), () => void this.startLessons()),
      this.textButton('pm-go', () => t('main.play'), leaveTo('select'))
    );
    foot.append(actions);
    screen.append(
      this.text('p', 'pm-kicker', () => t('main.tutorial')), this.text('h2', '', () => t('phone.lessonsDone')), notes, foot
    );
  }

  // -------------------------------------------------------------------------
  // Menu screens
  // -------------------------------------------------------------------------

  private buildTitle(): void {
    const screen = this.addScreen('title');
    const start = button('pm-title-tap', () => {
      this.audio.unlock();
      this.audio.playStinger('round-start');
      this.show('main');
    });
    const logo = picture('/ui/logo.webp');
    logo.className = 'pm-logo';
    logo.alt = 'Kitty Brawl';
    start.append(logo, this.text('span', 'pm-press', () => t('phone.tapStart')));
    screen.append(start);
  }

  private buildMain(): void {
    const screen = this.addScreen('main');
    const col = el('div', 'pm-main-col');
    const logo = picture('/ui/logo.webp');
    logo.className = 'pm-logo';
    logo.alt = 'Kitty Brawl';
    const list = el('nav', 'pm-main-list');
    const item = (key: I18nKey, onClick: () => void) =>
      list.append(this.textButton('pm-main-item', () => t(key), onClick));
    item('main.play', () => this.show('select'));
    item('main.tutorial', () => void this.startLessons());
    item('main.options', () => this.show('options'));
    item('phone.controls', () => this.page.editLayout());
    col.append(logo, list);

    const foot = el('div', 'pm-main-foot');
    const toPad = this.text('a', 'pm-btn', () => t('solo.toPad'));
    const url = new URL(window.location.href);
    url.searchParams.delete('solo');
    toPad.href = url.toString();
    foot.append(this.friendButton(), toPad);

    const lang = this.textButton('pm-btn pm-lang', () => (isZh() ? 'EN' : '中文'), () => toggleLocale());
    screen.append(col, foot, lang);
  }

  private friendButton(): HTMLButtonElement {
    return this.textButton(
      'pm-btn', () => t(this.friendIsHere() ? 'duo.connected' : 'duo.invite'), () => void this.openFriends(true)
    );
  }

  private buildOptions(): void {
    const screen = this.addScreen('options', 'pm-wall');
    const rows = el('div', 'pm-rows');
    const row = (label: I18nKey, control: HTMLElement) => {
      const line = el('label', 'pm-option');
      line.append(this.text('span', '', () => t(label)), control);
      rows.append(line);
    };
    row('opt.sound', this.textButton('pm-btn', () => t(this.soundOn ? 'common.on' : 'common.off'), () => this.toggleSound()));
    for (const group of VOLUMES) {
      const slider = el('input');
      slider.type = 'range';
      slider.max = '100';
      slider.addEventListener('input', () => this.audio.setVolume(group, Number(slider.value) / 100));
      this.refreshers.push(() => (slider.value = String(Math.round(this.audio.getVolumes()[group] * 100))));
      row(`opt.${group}`, slider);
    }
    row('common.language', this.textButton('pm-btn', () => (isZh() ? 'English' : '中文'), () => toggleLocale()));
    screen.append(this.head('main.options', -1, () => this.show('main')), rows);
  }

  protected override selectBack(): () => void {
    return () => this.show('main');
  }

  private buildSelectControls(): void {
    this.selectTools.append(this.friendButton());
    this.selectFoot.append(this.textButton('pm-go', () => t('select.chooseTeams'), () => this.show('teams')));
  }

  private buildTeams(): void {
    const screen = this.addScreen('teams', 'pm-wall');
    const tools = el('div', 'pm-tools');
    tools.append(
      this.textButton('pm-btn', () => t('teams.aiDiff', { diff: aiDifficultyLabel(this.setup.difficulty) }), () => {
        this.setup.difficulty = nextAiDifficulty(this.setup.difficulty);
        this.refresh();
      }),
      this.friendButton()
    );
    const board = el('div', 'pm-board');
    const side = (team: TeamId) => {
      const panel = el('section', 'pm-side');
      panel.classList.toggle('right', team === 1);
      const lineup = el('div', 'pm-lineup');
      const add = this.textButton('pm-btn', () => t('teams.addAi'), () => this.addAi(team));
      const top = el('header');
      top.append(this.text('h3', '', () => teamName(team)), add);
      panel.append(top, lineup);
      this.refreshers.push(() => {
        add.disabled = this.count(team) >= TEAM_MAX;
        this.fillLineup(lineup, team, (id) => this.catTools(id, team));
      });
      return panel;
    };
    const score = el('div', 'pm-versus');
    this.refreshers.push(() => {
      score.innerHTML = `${this.count(0)}<i>vs</i>${this.count(1)}`;
    });
    board.append(side(0), score, side(1));

    const foot = el('footer', 'pm-foot');
    const missing = () => ([0, 1] as const).find((team) => !this.count(team));
    const go = this.textButton(
      'pm-go',
      () => {
        const team = missing();
        return team === undefined ? t('teams.chooseStage') : t('teams.needsCat', { team: teamName(team) });
      },
      () => this.show('stage')
    );
    this.refreshers.push(() => (go.disabled = missing() !== undefined));
    foot.append(
      this.text('p', 'pm-about', () => {
        const [red, blue] = [this.count(0), this.count(1)];
        return red && blue && red !== blue ? t('teams.uneven', { red, blue }) : '';
      }),
      go
    );
    screen.append(this.head('teams.title', 1, () => this.show('select'), tools), board, foot);
  }

  /** Arrow to the other side for people; another cat or none at all for the AI. */
  private catTools(id: PlayerId, team: TeamId): Node[] {
    const tool = (cls: string, text: string, label: I18nKey, onClick: () => void) => {
      const btn = button(`pm-tool ${cls}`, onClick);
      btn.textContent = text;
      btn.setAttribute('aria-label', t(label));
      return btn;
    };
    if (this.setup.cats[id].by !== 'ai') {
      return [
        team === 0
          ? tool('move right', '▶', 'teams.moveRight', () => this.switchSide(id))
          : tool('move left', '◀', 'teams.moveLeft', () => this.switchSide(id)),
      ];
    }
    return [
      tool('reroll', '🎲', 'teams.rerollAi', () => {
        this.setup.cats[id].breed = this.freeBreed();
        this.refresh();
      }),
      tool('remove', '✕', 'teams.removeThisAi', () => this.removeAi(id)),
    ];
  }

  /** Random or chosen map, then which one, then its size: one screen each, like on the big screen. */
  private buildStage(): void {
    const screen = this.addScreen('stage', 'pm-wall');
    const modes = el('div', 'pm-modes');
    const mode = (cls: string, art: Node[], name: I18nKey, note: I18nKey, onClick: () => void) => {
      const pick = button(`pm-mode ${cls}`, onClick);
      const frame = el('i');
      frame.append(...art);
      const noteEl = el('span');
      this.refreshers.push(() => (noteEl.innerHTML = t(note)));
      pick.append(frame, this.text('b', '', () => t(name)), noteEl);
      modes.append(pick);
      return frame;
    };
    const photos = ['kitchen', 'backyard', 'whirlpool', 'treehouse'].map((map) => picture(mapPhoto(map)));
    mode('random', [...photos, picture('/ui/mystery-box.webp')], 'stage.randomMap', 'phone.randomMapNote', () => {
      this.setup.arena = null;
      this.show('arena-size');
    });
    const chosen = mode('specific', [], 'stage.specificMap', 'phone.specificMapNote', () => this.show('maps'));
    this.refreshers.push(() => {
      const wanted = [mapPhoto(this.lastMap), catPortrait(this.ownPick().breed)];
      if (chosen.dataset.key === wanted.join()) return;
      chosen.dataset.key = wanted.join();
      chosen.replaceChildren(...wanted.map(picture));
    });
    screen.append(this.head('stage.chooseMode', 2, () => this.show('teams')), modes);
    this.buildMaps();
    this.buildSizes();
  }

  private buildMaps(): void {
    const screen = this.addScreen('maps', 'pm-wall');
    const grid = el('div', 'pm-map-grid');
    for (const { id } of ARENA_MAPS) {
      const pick = button('pm-map', () => {
        this.setup.arena = this.lastMap = id;
        this.show('arena-size');
      });
      const last = this.text('em', '', () => t('stage.lastPlayed'));
      this.refreshers.push(() => (last.hidden = this.lastMap !== id));
      pick.append(picture(mapPhoto(id)), last, this.text('b', '', () => mapName(id)));
      grid.append(pick);
    }
    screen.append(this.head('stage.chooseStage', 2, () => this.show('stage')), grid);
  }

  private buildSizes(): void {
    const screen = this.addScreen('arena-size', 'pm-wall');
    const grid = el('div', 'pm-sizes');
    for (const size of ['small', 'large'] as const) {
      const pick = button(`pm-size ${size}`, () => this.startMatch(size));
      const photo = el('i');
      const note = el('span');
      this.refreshers.push(() => {
        const { arena } = this.setup;
        photo.style.backgroundImage = `url(${arena ? mapPhoto(arena) : '/ui/mystery-box.webp'})`;
        photo.classList.toggle('random', !arena);
        note.innerHTML = t(size === 'small' ? 'stage.smallNote' : 'stage.largeNote');
        pick.classList.toggle('last', this.setup.size === size);
      });
      pick.append(photo, this.text('b', '', () => arenaSizeLabel(size)), note);
      grid.append(pick);
    }
    const foot = el('footer', 'pm-foot');
    foot.append(
      this.text('p', 'pm-about', () => {
        const { arena } = this.setup;
        return `${arena ? mapName(arena) : t('stage.randomMap')} · ${t('phone.firstTo2')}`;
      })
    );
    const back = () => this.show(this.setup.arena ? 'maps' : 'stage');
    screen.append(this.head('stage.chooseSize', 2, back), grid, foot);
  }

  private buildMatchActions(): void {
    const restart = this.textButton(
      'pad-mini-btn', () => t(this.learning ? 'phone.restartLesson' : 'menu.restartRound'), () => this.restart()
    );
    const skip = this.textButton('pad-mini-btn', () => t('phone.skipLesson'), () => {
      this.onResume();
      this.lessons!.engine.paused = false;
      this.lessons!.skipLesson();
    });
    this.refreshers.push(() => (skip.hidden = !this.learning));
    const toMain = () => this.quitTo('main');
    this.pauseActions.append(restart, skip, this.textButton('pad-mini-btn', () => t('results.mainMenu'), toMain));
    this.resultActions.prepend(this.textButton('pm-btn', () => t('results.mainMenu'), toMain));
  }

  protected override refresh(): void {
    super.refresh();
    this.friends?.sendRoom({
      ...this.setup, playing: this.match !== null, map: this.match && this.map(), waiting: this.waiting, card: this.match ? this.card : 'none', result: this.result,
    });
  }
}
