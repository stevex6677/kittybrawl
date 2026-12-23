import './phoneGame.css';
import { SoundEffects } from '../audio';
import { BREED_STATS } from '../breedStats';
import { DEFAULT_CONFIG } from '../config';
import { GameEngine } from '../engine';
import { type I18nKey, isZh, onLocaleChange, skillName, t, teamName } from '../i18n';
import { matchFeedback } from '../input/phoneFeedback';
import { PHONE_BTN_MENU, type PhoneFeedbackPayload } from '../input/phoneProtocol';
import { ROSTER } from '../landing/content';
import type { MatchCard, MatchResult, SetupCat } from '../phoneView/duoProtocol';
import { BREED_ORDER } from '../render/cat';
import { BREED_SKILLS } from '../skills';
import { readStorage, writeStorage } from '../storage';
import type { CatBreed, PlayerId, TeamId } from '../types';
import { TEAM_COLORS } from '../ui/players';
import { LOAD_BAR, MapCover, mapName, setLoadBar } from '../ui/mapCover';
import { catPortrait, mapPhoto } from './pictures';

/**
 * A game that lives on phones only, with no big screen. It goes through the same screens as the big
 * screen's front end (`src/ui/frontEnd.ts`), laid out for a small touch screen. This class has the ones
 * both phones show: cat select, VS, loading, pause and results, and everything written on top of the match.
 * `HostGame` runs the match on this phone, `GuestGame` joins the one on a friend's phone.
 */

const BREED_KEY = 'kitty_brawl_phone_cat_v1';
const HUD_INTERVAL_MS = 100;
const NOTICE_MS = 6000;
const MENU_MUSIC_MS = 300;

/** What the controller page lends to the game. */
export interface PadPage {
  app: HTMLElement;
  /** Fills the badge, name, health bar and button labels. */
  applyFeedback: (fb: PhoneFeedbackPayload) => void;
  vibrate: (ms: number) => void;
  /** Opens the editor for the size and place of the touch controls. */
  editLayout: () => void;
}

export interface Pick {
  id: PlayerId;
  breed: CatBreed;
}

export type ScreenId =
  | 'title' | 'main' | 'options' | 'select' | 'teams' | 'stage' | 'maps' | 'arena-size' | 'vs' | 'loading' | 'results'
  | 'lessons-done';

const STEPS: readonly I18nKey[] = ['step.kitty', 'step.teams', 'step.stage'];

const catInfo = (breed: CatBreed) => ROSTER.find((c) => c.id === breed)!;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function button(className: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function savedBreed(): CatBreed {
  return ROSTER.find((c) => c.id === readStorage(BREED_KEY))?.id ?? 'maodie';
}

export function randomBreed(taken: readonly CatBreed[]): CatBreed {
  const free = BREED_ORDER.filter((b) => !taken.includes(b));
  return free[Math.floor(Math.random() * free.length)];
}

/** A cat under its arch on a named shelf; `color` paints the arch. */
export function picture(src: string): HTMLImageElement {
  const img = el('img');
  img.decoding = 'sync'; // it is loaded already: paint it together with its screen
  img.src = src;
  img.alt = '';
  return img;
}

export function catSpot(breed: CatBreed, color: string | null, tag = ''): HTMLElement {
  const spot = el('div', 'pm-cat');
  const name = el('span');
  name.textContent = catInfo(breed).name;
  spot.append(el('i'), picture(catPortrait(breed)), name);
  if (color) {
    spot.classList.add('picked');
    spot.style.setProperty('--arch', color);
  }
  if (tag) {
    const label = el('b');
    label.textContent = tag;
    spot.append(label);
  }
  return spot;
}

export abstract class PhoneGame {
  public readonly audio = new SoundEffects();
  protected card: MatchCard = 'none';
  protected result: MatchResult | null = null;
  /** The match has been on this screen (it may be reloading its picture). */
  protected started = false;
  /** This round can't be played yet: its map is loading, here or on the friend's phone. */
  protected waiting = false;
  /** Texts and pressed states, refreshed after every choice and language change. */
  protected readonly refreshers: (() => void)[] = [];
  /** The menu screen on show; null while the match has the phone. */
  protected screen: ScreenId | null = null;
  protected readonly selectTools = el('div', 'pm-tools');
  protected readonly selectFoot = el('footer', 'pm-foot');
  protected readonly pauseActions = el('div', 'pad-overlay-actions');
  protected readonly resultActions = el('div', 'pm-actions');
  protected soundOn = true;

  /** The sound module takes its cue from a game; between matches this one asks for the menu music. */
  private readonly idleEngine = new GameEngine({ ...DEFAULT_CONFIG });
  private readonly cover = new MapCover(mapPhoto);
  private readonly vsLoad = el('div', 'pm-vs-load');
  /** Says what the loading screen waits for, if not for the map. */
  private loadNote: string | undefined;
  private lastHudAt = 0;
  private lastHp = 0;
  private lastButtons = 0;
  private noticeTimer = 0;
  private readonly screens = new Map<ScreenId, HTMLElement>();
  private readonly menuEl = el('div', 'pm');
  private readonly scoreEl = el('div', 'solo-score');
  private readonly bannerEl = el('div', 'solo-banner');
  private readonly cardEl = el('div', 'pad-overlay solo-overlay');
  private readonly noticeEl = document.getElementById('view-notice')!;

  constructor(protected readonly page: PadPage) {
    this.idleEngine.paused = true;
    this.buildSelect();
    this.buildVs();
    this.addScreen('loading').append(this.cover.el);
    this.buildResults();
    this.buildPause();
    this.scoreEl.innerHTML = '<b></b><b></b>';
    [...this.scoreEl.children].forEach((b, team) =>
      (b as HTMLElement).style.setProperty('--team', TEAM_COLORS[team])
    );
    this.scoreEl.hidden = this.bannerEl.hidden = true;
    page.app.append(this.scoreEl, this.bannerEl, this.menuEl, this.cardEl);
    page.app.classList.add('solo-ready');

    // The sound module clicks on every button tap; the attack buttons have their own sounds
    window.addEventListener(
      'click',
      (e) => {
        if ((e.target as Element | null)?.closest?.('[data-bit], #btn-menu')) e.stopPropagation();
      },
      { capture: true }
    );
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.canPause()) this.onPause();
      this.syncSound();
    });
    this.syncSound();
    window.setInterval(() => {
      if (!this.started) this.audio.update(this.idleEngine);
    }, MENU_MUSIC_MS);
    onLocaleChange(() => this.refresh());
    if (import.meta.env.DEV) (window as unknown as { __kittyPhone: unknown }).__kittyPhone = this;
  }

  /** This player's cat, and the friend's if there is one. */
  protected abstract ownPick(): Pick;
  protected abstract friendPick(): Pick | null;
  /** Everyone in the match, by player id. */
  protected abstract cats(): readonly SetupCat[];
  protected abstract onPick(breed: CatBreed): void;
  protected abstract onPause(): void;
  protected abstract onResume(): void;
  protected abstract onRematch(): void;
  /** Ends the match and goes back to the cats. */
  protected abstract onLeave(): void;
  /** The map of this round. */
  protected abstract map(): string;
  /** Another screen hides the match for a while. */
  protected abstract coverPicture(covered: boolean): void;

  public ownId(): PlayerId {
    return this.ownPick().id;
  }

  protected ownTeam(): TeamId {
    return this.cats()[this.ownId()]?.team ?? 0;
  }

  public setPad(_x: number, _y: number, buttons: number): void {
    const pressed = buttons & ~this.lastButtons;
    this.lastButtons = buttons;
    if (pressed & PHONE_BTN_MENU && this.canPause()) this.onPause();
  }

  // -------------------------------------------------------------------------
  // Screens
  // -------------------------------------------------------------------------

  protected addScreen(id: ScreenId, className = ''): HTMLElement {
    const screen = el('section', `pm-screen pm-${id} ${className}`);
    screen.hidden = true;
    this.menuEl.append(screen);
    this.screens.set(id, screen);
    return screen;
  }

  protected show(id: ScreenId | null): void {
    this.screen = id;
    this.menuEl.hidden = id === null;
    for (const [name, node] of this.screens) node.hidden = name !== id;
    this.refresh();
  }

  /** An element whose text follows the language and the state of the game. */
  protected text<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text: () => string): HTMLElementTagNameMap[K] {
    const node = el(tag, className);
    this.refreshers.push(() => (node.textContent = text()));
    return node;
  }

  protected textButton(className: string, text: () => string, onClick: () => void): HTMLButtonElement {
    const node = button(className, onClick);
    this.refreshers.push(() => (node.textContent = text()));
    return node;
  }

  /** Top of a match-setup screen: back, title, which of the three steps this is, and its tools. */
  protected head(title: I18nKey, step: number, back: (() => void) | null, tools?: HTMLElement): HTMLElement {
    const head = el('header', 'pm-head');
    if (back) {
      const btn = button('pm-back', back);
      btn.textContent = '‹';
      this.refreshers.push(() => btn.setAttribute('aria-label', t('common.back')));
      head.append(btn);
    }
    head.append(this.text('h2', '', () => t(title)));
    if (step >= 0) {
      const list = el('ol', 'pm-steps');
      STEPS.forEach((key, i) => {
        const item = el('li', i === step ? 'on' : '');
        const n = el('b');
        n.textContent = String(i + 1);
        item.append(n, this.text('span', '', () => t(key)));
        list.append(item);
      });
      head.append(list);
    }
    if (tools) head.append(tools);
    return head;
  }

  /** `P1`, `P2`… for people, `AI` for the rest. */
  protected catTag(id: PlayerId): string {
    return this.cats()[id].by === 'ai' ? t('common.ai') : `P${id + 1}`;
  }

  private buildSelect(): void {
    const screen = this.addScreen('select', 'pm-wall');
    const cats = el('div', 'pm-roster');
    cats.setAttribute('role', 'group');
    for (const breed of BREED_ORDER) {
      const btn = button('pm-pick', () => this.onPick(breed));
      cats.append(btn);
      let key = '';
      this.refreshers.push(() => {
        const own = this.ownPick();
        const friend = this.friendPick();
        const owner = own.breed === breed ? own : friend?.breed === breed ? friend : null;
        const color = owner && (this.cats()[owner.id] ? TEAM_COLORS[this.cats()[owner.id].team] : TEAM_COLORS[0]);
        btn.setAttribute('aria-pressed', String(owner === own));
        btn.disabled = owner !== null && owner !== own;
        const next = `${color} ${owner?.id}`;
        if (next === key) return;
        key = next;
        btn.replaceChildren(catSpot(breed, color, owner ? `P${owner.id + 1}` : ''));
      });
    }
    const random = button('pm-pick', () => {
      this.onPick(randomBreed([this.ownPick().breed, this.friendPick()?.breed].filter((b) => b !== undefined)));
    });
    const box = el('div', 'pm-cat random');
    box.append(el('i'), picture('/ui/mystery-box.webp'), this.text('span', '', () => t('common.random')));
    random.append(box);
    cats.append(random);

    const about = el('p', 'pm-about');
    this.refreshers.push(() => {
      const cat = catInfo(this.ownPick().breed);
      const who = el('b');
      who.textContent = `${cat.name} · ${isZh() ? cat.archetypeZh : BREED_STATS[cat.id].archetype}`;
      const move = el('span');
      const skill = BREED_SKILLS[cat.id];
      move.textContent = `${skill ? `${skillName(skill)}${isZh() ? '：' : ': '}` : ''}${isZh() ? cat.skillZh : cat.skill}`;
      about.replaceChildren(who, move);
    });
    this.selectFoot.append(about);
    screen.append(this.head('select.title', 0, this.selectBack(), this.selectTools), cats, this.selectFoot);
  }

  /** Where "back" on the first setup screen goes, if anywhere. */
  protected selectBack(): (() => void) | null {
    return null;
  }

  private buildVs(): void {
    const screen = this.addScreen('vs', 'pm-wall');
    for (const team of [0, 1] as const) {
      const side = el('section', `pm-vs-side ${team === 0 ? 'left' : 'right'}`);
      side.style.setProperty('--team', TEAM_COLORS[team]);
      const lineup = el('div', 'pm-lineup');
      side.append(this.text('h2', '', () => teamName(team)), lineup);
      screen.append(side);
      this.refreshers.push(() => {
        if (this.screen === 'vs') this.fillLineup(lineup, team);
      });
    }
    const mark = el('div', 'pm-vs-mark');
    mark.textContent = 'VS';
    const note = this.text('p', 'pm-vs-note', () => this.loadNote ?? `${mapName(this.map())} · ${t('phone.firstTo2')}`);
    this.vsLoad.innerHTML = LOAD_BAR;
    screen.append(mark, note, this.vsLoad);
  }

  /** How far the map is; 1 while waiting for the friend's phone. */
  protected showProgress(progress: number, note?: string): void {
    setLoadBar(this.vsLoad, progress);
    if (this.screen === 'loading') this.cover.set(this.map(), progress, note);
    if (note === this.loadNote) return;
    this.loadNote = note;
    this.refresh();
  }

  protected fillLineup(host: HTMLElement, team: TeamId, tools?: (id: PlayerId) => Node[]): void {
    const cats = this.cats();
    // Same cats: keep the elements, or their entrance would play again
    const key = JSON.stringify([cats, isZh()]);
    if (host.dataset.key === key) return;
    host.dataset.key = key;
    host.replaceChildren(
      ...cats.flatMap((cat, id) => {
        if (cat.team !== team) return [];
        const spot = catSpot(cat.breed, TEAM_COLORS[team], this.catTag(id));
        if (tools) spot.append(...tools(id));
        return [spot];
      })
    );
  }

  private buildResults(): void {
    const screen = this.addScreen('results', 'pm-wall');
    const title = el('h2');
    const score = el('div', 'pm-score');
    const lineup = el('div', 'pm-lineup');
    const foot = el('footer', 'pm-foot');
    this.resultActions.append(
      this.textButton('pm-btn', () => t('results.changeCats'), () => this.onLeave()),
      this.textButton('pm-go', () => t('results.rematch'), () => this.onRematch())
    );
    foot.append(this.resultActions);
    screen.append(
      this.text('p', 'pm-kicker', () => t(this.result?.team === this.ownTeam() ? 'solo.victory' : 'solo.defeat')),
      title, score, lineup, foot
    );
    this.refreshers.push(() => {
      const { result } = this;
      if (!result) return;
      title.textContent = t('results.teamWins', { team: teamName(result.team) });
      score.replaceChildren(
        ...result.wins.map((wins, team) => {
          const pill = el('span');
          pill.style.setProperty('--team', TEAM_COLORS[team]);
          pill.textContent = `${teamName(team as TeamId)} ${wins}`;
          return pill;
        })
      );
      this.fillLineup(lineup, result.team);
    });
  }

  private buildPause(): void {
    const card = el('div', 'pad-overlay-card');
    this.pauseActions.append(
      this.textButton('pad-mini-btn', () => t(this.soundOn ? 'solo.soundOn' : 'solo.soundOff'), () => this.toggleSound())
    );
    card.append(
      this.text('div', 'solo-card-title', () => t('menu.paused')),
      this.textButton('pm-go', () => t('menu.resume'), () => this.onResume()),
      this.pauseActions
    );
    this.cardEl.append(card);
    this.cardEl.hidden = true;
  }

  protected toggleSound(): void {
    this.soundOn = !this.soundOn;
    this.syncSound();
    this.refresh();
  }

  // -------------------------------------------------------------------------
  // Match
  // -------------------------------------------------------------------------

  protected canPause(): boolean {
    return this.started && !this.waiting && this.card === 'none';
  }

  protected showMatch(): void {
    this.started = true;
    this.lastHp = 0;
    this.noticeEl.hidden = true;
    this.show(this.matchScreen());
  }

  private matchScreen(): ScreenId | null {
    return this.card === 'results' ? 'results' : this.waiting ? 'loading' : null;
  }

  /** Puts the loading screen over a running match, or takes it away. */
  protected setWaiting(waiting: boolean): void {
    if (waiting === this.waiting) return;
    this.waiting = waiting;
    if (this.started) this.show(this.matchScreen());
    if (!waiting) return;
    this.bannerEl.hidden = true;
    this.showProgress(0);
  }

  /** The match is over or was left: back to a menu screen. */
  protected endMatch(screen: ScreenId): void {
    this.started = this.waiting = false;
    this.scoreEl.hidden = this.bannerEl.hidden = true;
    this.page.app.classList.remove('eliminated');
    this.setCard('none', null);
    this.show(screen);
  }

  /** Sound, vibration and everything written on top of the picture. */
  public afterFrame(engine: GameEngine): void {
    if (!this.started || this.waiting) return;
    this.audio.update(engine);
    const p = engine.players[this.ownId()];
    if (!p) return;
    if (this.lastHp - p.hp >= 2) this.page.vibrate(p.hp <= 0 ? 220 : 70);
    this.lastHp = p.hp;

    const now = performance.now();
    if (now - this.lastHudAt < HUD_INTERVAL_MS) return;
    this.lastHudAt = now;
    this.page.applyFeedback({
      type: 'feedback',
      clientId: '',
      playerId: p.id,
      playerLabel: `P${p.id + 1}`,
      color: p.color,
      breedName: catInfo(p.breed).name,
      hp: p.hp,
      maxHp: p.maxHp,
      skillMeter: p.skillMeter,
      ...matchFeedback(engine, p),
      alive: p.hp > 0,
      phase: 'playing',
    });
    // The lessons have no teams, so no score either
    this.scoreEl.hidden = p.team === null;
    engine.teamWins.forEach((wins, team) => (this.scoreEl.children[team].textContent = String(wins)));
    // The winning blow has its own close-up, followed by the results
    const roundDone = p.team !== null && engine.winnerId !== null && !engine.dramaticFinish?.isMatchWin;
    this.bannerEl.hidden = !roundDone;
    if (roundDone) {
      this.bannerEl.textContent = t(
        engine.winnerTeam === null ? 'solo.roundDraw' : engine.winnerTeam === p.team ? 'solo.roundWon' : 'solo.roundLost'
      );
    }
  }

  protected setCard(card: MatchCard, result: MatchResult | null): void {
    if (card !== this.card) {
      this.audio.setResultsMusic(card === 'results' && result?.team === this.ownTeam());
      this.coverPicture(card === 'results');
    }
    this.card = card;
    this.result = result;
    this.cardEl.hidden = card !== 'pause';
    if (this.started) this.show(this.matchScreen());
    else this.refresh();
  }

  protected refresh(): void {
    for (const refresh of this.refreshers) refresh();
    if (this.started) return;
    const { id, breed } = this.ownPick();
    this.page.applyFeedback({
      type: 'feedback', clientId: '', playerId: id, playerLabel: `P${id + 1}`,
      color: TEAM_COLORS[this.ownTeam()], breedName: catInfo(breed).name, hp: 1, maxHp: 1, skillMeter: 0,
      skillReady: false, alive: true, phase: 'lobby',
    });
  }

  protected saveBreed(breed: CatBreed): void {
    writeStorage(BREED_KEY, breed);
  }

  private syncSound(): void {
    this.audio.muted = !this.soundOn || document.hidden;
    // iPhones silence web pages while the ring switch is off, unless the page says it plays media.
    // That also pauses the player's own music, so only ask for it while the sound is on.
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = this.soundOn ? 'playback' : 'auto';
    this.audio.sleep(document.hidden);
  }

  public notify(key: I18nKey): void {
    this.noticeEl.textContent = t(key);
    this.noticeEl.hidden = false;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (this.noticeEl.hidden = true), NOTICE_MS);
  }
}
