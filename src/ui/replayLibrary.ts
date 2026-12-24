import './replayLibrary.css';
import { normalizeArenaId } from '../arena';
import { BREEDS } from '../render/cat';
import { isArchiveBuild, isRemoteReplaySource } from './replaySource';
import { catPicture, mapPicture } from './pictures';

interface ReplayTeam {
  id: string;
  name: string;
  breeds: string[];
}

interface ReplayTeamStats {
  aliveCount: number;
  remainingHpFraction: number;
  totalRevivesCompleted: number;
  totalSkillsCast: number;
}

export interface ReplayListItem {
  filename: string;
  season: string | null;
  stage: string | null;
  matchLabel: string | null;
  matchId: string;
  seed: number | null;
  /** Numbers the drafts of one run. Null for loose replays. */
  draftId: number | null;
  mapId: string;
  mapName: string;
  durationSec: number;
  winnerTeam: 0 | 1 | null;
  reason: string;
  bannedBreeds: string[];
  /** Red, then blue. */
  teams: ReplayTeam[];
  teamStats: ReplayTeamStats[];
}

export interface ReplayLibraryCallbacks {
  /** `queue` is the list the match was picked from, in the order Prev / Next should follow. */
  open(item: ReplayListItem, queue: ReplayListItem[], showDraft: boolean): void;
  openFile(): void;
  /** Back to the match that is loaded behind the library. */
  resume(): void;
  exit(): void;
}

interface TeamRecord {
  id: string;
  name: string;
  wins: number;
  losses: number;
  draws: number;
  rank: number;
}

/** One season stage or one test run: the matches that share a standings table. */
interface ReplayEvent {
  key: string;
  label: string;
  group: string;
  items: ReplayListItem[];
  standings: TeamRecord[];
}

const PICKS = [
  { id: 'closest', label: 'Closest' },
  { id: 'upsets', label: 'Upsets' },
  { id: 'revives', label: 'Most revives' },
  { id: 'ults', label: 'Most ultimates' },
  { id: 'quick', label: 'Fastest KOs' },
] as const;
type PickId = (typeof PICKS)[number]['id'];

const CARDS_FIRST = 6;
const CARDS_MORE = 12;

const MAP_LABELS: Record<string, string> = {
  'living-room': 'Living Room',
  bedroom: 'Bedroom',
  kitchen: 'Kitchen',
  bathroom: 'Bathroom',
  'snow-backyard': 'Snow Backyard',
  treehouse: 'Treehouse',
};
const MAP_ORDER = Object.keys(MAP_LABELS);

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function breedLabel(breed: string): string {
  return BREEDS[breed as keyof typeof BREEDS]?.name ?? breed;
}

export function mapLabel(item: ReplayListItem): string {
  return MAP_LABELS[normalizeArenaId(item.mapId)] ?? item.mapName;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const pct = (fraction: number) => `${Math.round(fraction * 100)}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const clock = (sec: number) => {
  const s = Math.round(sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

function stageLabel(stage: string): string {
  const name = stage.replace(/^\d+[-_]+/, '').toLowerCase();
  if (name === 'finals' || name === 'final') return 'Grand Final';
  if (name === 'third-place') return '3rd Place';
  return name.split(/[-_]+/).map(capitalize).join(' ');
}

function eventNames(season: string | null, stage: string | null): { label: string; group: string } {
  if (!season) return { label: 'Loose replays', group: 'Other' };
  const official = /^s(?:eason)?[-_]?(\d+)$/i.exec(season);
  const suffix = stage ? ` · ${stageLabel(stage)}` : '';
  if (official) return { label: `Season ${official[1]}${suffix}`, group: 'Seasons' };
  // 2026-12-23T10-02-19_after-balance-v2-6ai -> After balance v2
  const name = season
    .replace(/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}_/, '')
    .replace(/-\d+ai$/, '')
    .replace(/[-_]+/g, ' ');
  return { label: capitalize(name) + suffix, group: 'Test runs' };
}

function winnerOf(item: ReplayListItem): string | null {
  return item.winnerTeam === null ? null : (item.teams[item.winnerTeam]?.id ?? null);
}

function hasTeam(item: ReplayListItem, id: string): boolean {
  return item.teams.some((t) => t.id === id);
}

function rankTeams(items: ReplayListItem[]): TeamRecord[] {
  const byId = new Map<string, TeamRecord>();
  for (const item of items) {
    const winner = winnerOf(item);
    for (const t of item.teams) {
      let rec = byId.get(t.id);
      if (!rec) byId.set(t.id, (rec = { id: t.id, name: t.name, wins: 0, losses: 0, draws: 0, rank: 0 }));
      if (winner === null) rec.draws++;
      else if (winner === t.id) rec.wins++;
      else rec.losses++;
    }
  }
  const ranked = [...byId.values()].sort((a, b) => winRate(b) - winRate(a) || a.name.localeCompare(b.name));
  ranked.forEach((rec, i) => (rec.rank = i + 1));
  return ranked;
}

function winRate(rec: TeamRecord): number {
  return rec.wins / Math.max(1, rec.wins + rec.losses + rec.draws);
}

/** Lower = closer finish. */
function closeness(item: ReplayListItem): number {
  if (item.winnerTeam === null) return -1;
  const win = item.teamStats[item.winnerTeam];
  const lose = item.teamStats[1 - item.winnerTeam];
  if (!win || !lose) return 100;
  return Math.abs(win.aliveCount - lose.aliveCount) + Math.abs(win.remainingHpFraction - lose.remainingHpFraction);
}

const sumStat = (item: ReplayListItem, key: 'totalRevivesCompleted' | 'totalSkillsCast') =>
  item.teamStats.reduce((sum, t) => sum + t[key], 0);

/**
 * Full-screen replay browser. Matches are found by walking the tournament itself
 * (event -> team -> matchup -> lineup x map) instead of by stacking filters.
 */
export class ReplayLibrary {
  public readonly root: HTMLElement;
  private readonly eventSelect: HTMLSelectElement;
  private readonly searchInput: HTMLInputElement;
  private readonly searchClear: HTMLButtonElement;
  private readonly resumeBtn: HTMLButtonElement;
  private readonly sideEl: HTMLElement;
  private readonly mainEl: HTMLElement;

  private items: ReplayListItem[] = [];
  private byFilename = new Map<string, ReplayListItem>();
  private events: ReplayEvent[] = [];
  private loaded = false;
  private currentFilename: string | null = null;

  private eventKey = '';
  private teamId: string | null = null;
  private rivalId: string | null = null;
  private searchOpen = false;
  private pick: PickId = 'closest';
  private cardCount = CARDS_FIRST;
  /** The ordered matches behind the cards on screen; becomes the Prev / Next queue. */
  private cardList: ReplayListItem[] = [];
  /** The ordered matches behind the matchup table on screen. */
  private tableList: ReplayListItem[] = [];

  constructor(private readonly callbacks: ReplayLibraryCallbacks) {
    this.root = document.createElement('section');
    this.root.className = 'rl hidden';
    this.root.setAttribute('aria-label', 'Replays');
    this.root.innerHTML = `
      <header class="rl-head">
        <h2>Replays</h2>
        <select class="rl-event" aria-label="Season"></select>
        <div class="rl-search">
          <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.5"/><path d="m13 13 4.5 4.5"/></svg>
          <input type="text" placeholder="Find a cat, map, team or match ID" aria-label="Find a match" autocomplete="off" spellcheck="false" />
          <button type="button" data-act="clear-search" aria-label="Close search" hidden>✕</button>
        </div>
        <div class="rl-tools">
          <button class="rl-btn" data-act="random" type="button" title="Play a random match from what is on screen">Surprise me</button>
          <button class="rl-btn" data-act="file" type="button" title="Open a .replay.json file">Open file</button>
          <button class="rl-btn" data-act="exit" type="button">${isArchiveBuild() ? 'Back to site' : 'Exit'}</button>
          <button class="rl-btn rl-resume" data-act="resume" type="button">Back to match</button>
        </div>
      </header>
      <div class="rl-body">
        <nav class="rl-side" aria-label="Teams"></nav>
        <main class="rl-main"></main>
      </div>
    `;
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector<T>(sel)!;
    this.eventSelect = q('.rl-event');
    this.searchInput = q('.rl-search input');
    this.searchClear = q('.rl-search button');
    this.resumeBtn = q('.rl-resume');
    this.sideEl = q('.rl-side');
    this.mainEl = q('.rl-main');

    this.root.addEventListener('click', (e) => this.onClick(e));
    this.eventSelect.addEventListener('change', () => {
      this.eventKey = this.eventSelect.value;
      this.go(this.teamId, this.rivalId);
    });
    this.searchInput.addEventListener('focus', () => {
      if (this.searchOpen) return;
      this.searchOpen = true;
      this.resetView();
    });
    this.searchInput.addEventListener('input', () => {
      this.searchOpen = true;
      this.resetView();
    });
  }

  public get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  public show(): void {
    this.root.classList.remove('hidden');
    document.body.classList.add('replay-library-open');
    this.resumeBtn.hidden = !this.currentFilename;
    this.render();
  }

  public hide(): void {
    this.root.classList.add('hidden');
    document.body.classList.remove('replay-library-open');
  }

  /** Marks the match loaded in the viewer. Null when none is. */
  public setCurrent(filename: string | null): void {
    this.currentFilename = filename;
  }

  public find(filename: string): ReplayListItem | undefined {
    return this.byFilename.get(filename);
  }

  /** Every match between the same two teams in the same event, in table order. */
  public matchupQueue(item: ReplayListItem): ReplayListItem[] {
    const [a, b] = item.teams.map((t) => t.id);
    const event = this.events.find((ev) => ev.key === eventKeyOf(item));
    return event ? this.groupDrafts(pairItems(event.items, a, b), a).flatMap((d) => d.items) : [item];
  }

  public setItems(items: ReplayListItem[]): void {
    const unchanged = this.loaded && items.length === this.items.length && items[0]?.filename === this.items[0]?.filename;
    this.loaded = true;
    if (unchanged) return;
    this.items = items;
    this.byFilename = new Map(items.map((it) => [it.filename, it]));

    const byKey = new Map<string, ReplayListItem[]>();
    for (const it of items) {
      const key = eventKeyOf(it);
      const list = byKey.get(key);
      if (list) list.push(it);
      else byKey.set(key, [it]);
    }
    const groups = ['Seasons', 'Test runs', 'Other'];
    this.events = [...byKey]
      .map(([key, list]) => ({
        key,
        ...eventNames(list[0].season, list[0].stage),
        items: list,
        standings: rankTeams(list),
      }))
      .sort(
        (a, b) =>
          groups.indexOf(a.group) - groups.indexOf(b.group) ||
          b.key.localeCompare(a.key, undefined, { numeric: true })
      );
    if (!this.events.some((ev) => ev.key === this.eventKey)) this.eventKey = this.events[0]?.key ?? '';

    this.eventSelect.innerHTML = groups
      .map((group) => {
        const options = this.events
          .filter((ev) => ev.group === group)
          .map((ev) => `<option value="${escapeHtml(ev.key)}">${escapeHtml(ev.label)}</option>`);
        return options.length ? `<optgroup label="${group}">${options.join('')}</optgroup>` : '';
      })
      .join('');
    if (this.isOpen) this.render();
  }

  /** One step back: search, then matchup, then team. False when already at the top. */
  public back(): boolean {
    if (this.searchOpen) this.closeSearch();
    else if (this.rivalId && this.event && this.event.standings.length > 2) this.go(this.teamId, null);
    else if (this.teamId && this.event && this.event.standings.length > 2) this.go(null, null);
    else return false;
    return true;
  }

  private get event(): ReplayEvent | undefined {
    return this.events.find((ev) => ev.key === this.eventKey);
  }

  private go(teamId: string | null, rivalId: string | null): void {
    const known = (id: string | null) => (this.event?.standings.some((t) => t.id === id) ? id : null);
    this.teamId = known(teamId);
    this.rivalId = this.teamId ? known(rivalId) : null;
    this.closeSearch();
  }

  private closeSearch(): void {
    this.searchOpen = false;
    this.searchInput.value = '';
    this.searchInput.blur();
    this.resetView();
  }

  private resetView(): void {
    this.cardCount = CARDS_FIRST;
    this.render();
    this.mainEl.scrollTop = 0;
  }

  private onClick(e: MouseEvent): void {
    const btn = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!btn) return;
    const { act, id = '' } = btn.dataset;
    switch (act) {
      case 'resume':
        this.callbacks.resume();
        break;
      case 'exit':
        this.callbacks.exit();
        break;
      case 'file':
        this.callbacks.openFile();
        break;
      case 'random': {
        const pool = this.searchOpen || !this.tableList.length ? this.cardList : this.tableList;
        const others = pool.filter((it) => it.filename !== this.currentFilename);
        const item = others[Math.floor(Math.random() * others.length)];
        if (item) this.callbacks.open(item, pool, false);
        break;
      }
      case 'clear-search':
        this.closeSearch();
        break;
      case 'word':
        this.toggleWord(id, btn.dataset.kind === 'map');
        break;
      case 'home':
        this.go(null, null);
        break;
      case 'team':
        this.go(id, null);
        break;
      case 'pair':
        this.go(id, btn.dataset.rival ?? null);
        break;
      case 'pick':
        this.pick = id as PickId;
        this.cardCount = CARDS_FIRST;
        this.renderPicks();
        break;
      case 'more':
        this.cardCount += CARDS_MORE;
        this.renderPicks();
        break;
      case 'card':
      case 'cell':
      case 'draft': {
        const item = this.byFilename.get(id);
        if (item) this.callbacks.open(item, act === 'card' ? this.cardList : this.tableList, act === 'draft');
        break;
      }
    }
  }

  // --- Rendering -------------------------------------------------------------

  private render(): void {
    this.tableList = [];
    this.cardList = [];
    this.searchClear.hidden = !this.searchOpen;
    const event = this.event;
    this.root.classList.toggle('rl-empty', !event);
    if (!event) {
      this.sideEl.innerHTML = '';
      this.mainEl.innerHTML = this.loaded
        ? isRemoteReplaySource()
          ? `<div class="rl-note"><h3>No replays available</h3><p>Check your connection, or open a local <code>.replay.json</code> file.</p></div>`
          : `<div class="rl-note"><h3>No replays yet</h3><p>Run <code>npm run tournament:match -- --save-replay</code>, or open a replay file.</p></div>`
        : '<div class="rl-note"><p>Loading replays…</p></div>';
      return;
    }
    this.eventSelect.value = event.key;

    // A knockout tie has only one matchup, so go straight to its table
    if (event.standings.length === 2) [this.teamId, this.rivalId] = event.standings.map((t) => t.id);

    this.renderSide(event);
    if (this.searchOpen) this.renderSearch(event);
    else if (this.teamId && this.rivalId) this.renderMatchup(event, this.teamId, this.rivalId);
    else if (this.teamId) this.renderTeam(event, this.teamId);
    else this.renderHome(event);
  }

  private renderSide(event: ReplayEvent): void {
    const active = (id: string) => !this.searchOpen && (id === this.teamId || id === this.rivalId);
    this.sideEl.innerHTML = `
      <button class="rl-side-all ${!this.searchOpen && !this.teamId ? 'on' : ''}" data-act="home" type="button">All teams</button>
      <ol>${event.standings
        .map(
          (t) => `
          <li><button class="rl-side-team ${active(t.id) ? 'on' : ''}" data-act="team" data-id="${escapeHtml(t.id)}" type="button">
            <b>${t.rank}</b>
            <span class="rl-side-name">${escapeHtml(t.name)}</span>
            <span class="rl-side-rec">${pct(winRate(t))}</span>
            <i style="--w:${winRate(t)}"></i>
          </button></li>`
        )
        .join('')}</ol>
      <p>Share of matches won</p>
    `;
  }

  private renderHome(event: ReplayEvent): void {
    const pairs: [TeamRecord, TeamRecord][] = event.standings.flatMap((a, i) =>
      event.standings.slice(i + 1).map((b): [TeamRecord, TeamRecord] => [a, b])
    );
    this.mainEl.innerHTML = `
      <div data-slot="picks"></div>
      <section>
        <h3>Head to head</h3>
        <div class="rl-pairs">${pairs.map(([a, b]) => this.pairTile(event, a, b)).join('')}</div>
      </section>
    `;
    this.fillPicks(event.items);
  }

  private renderTeam(event: ReplayEvent, id: string): void {
    const team = event.standings.find((t) => t.id === id)!;
    const rivals = event.standings.filter((t) => t.id !== id);
    this.mainEl.innerHTML = `
      <header class="rl-team-head">
        <h3>${escapeHtml(team.name)}</h3>
        <p>${plural(team.wins, 'win')}, ${plural(team.losses, 'loss', 'losses')}${team.draws ? `, ${plural(team.draws, 'draw')}` : ''}</p>
      </header>
      <section>
        <h4>Pick an opponent</h4>
        <div class="rl-pairs">${rivals.map((r) => this.pairTile(event, team, r)).join('')}</div>
      </section>
      <div data-slot="picks"></div>
    `;
    this.fillPicks(event.items.filter((it) => hasTeam(it, id)));
  }

  private pairTile(event: ReplayEvent, a: TeamRecord, b: TeamRecord): string {
    const items = pairItems(event.items, a.id, b.id);
    if (!items.length) return '';
    const [winsA, winsB] = countWins(items, a.id, b.id);
    return `
      <button class="rl-pair" data-act="pair" data-id="${escapeHtml(a.id)}" data-rival="${escapeHtml(b.id)}" type="button">
        <span class="${winsA >= winsB ? 'lead' : ''}">${escapeHtml(a.name)}</span>
        <strong>${winsA}–${winsB}</strong>
        <span class="${winsB >= winsA ? 'lead' : ''}">${escapeHtml(b.name)}</span>
        ${tugBar(winsA, winsB, items.length)}
      </button>`;
  }

  private renderMatchup(event: ReplayEvent, a: string, b: string): void {
    const items = pairItems(event.items, a, b);
    const teamA = event.standings.find((t) => t.id === a)!;
    const teamB = event.standings.find((t) => t.id === b)!;
    const [winsA, winsB] = countWins(items, a, b);
    const drafts = this.groupDrafts(items, a);
    this.tableList = drafts.flatMap((d) => d.items);
    const maps = sortMaps(new Set(items.map((it) => normalizeArenaId(it.mapId))));

    const face = (breed: string) =>
      `<span class="rl-face" title="${escapeHtml(breedLabel(breed))}" style="background-image:url('${catPicture(breed)}')"></span>`;

    this.mainEl.innerHTML = `
      <header class="rl-versus">
        <button class="rl-versus-team a" data-act="team" data-id="${escapeHtml(a)}" type="button">${escapeHtml(teamA.name)}</button>
        <strong><span class="a">${winsA}</span><i>–</i><span class="b">${winsB}</span></strong>
        <button class="rl-versus-team b" data-act="team" data-id="${escapeHtml(b)}" type="button">${escapeHtml(teamB.name)}</button>
        ${tugBar(winsA, winsB, items.length)}
      </header>
      <section>
        <p class="rl-legend">
          <span><i class="a"></i>${escapeHtml(teamA.name)} won</span>
          <span><i class="b"></i>${escapeHtml(teamB.name)} won</span>
          <span>Numbers are cats left standing. In each pair, ${escapeHtml(teamA.name)} plays red on the left and blue on the right.</span>
        </p>
        <div class="rl-table-scroll"><table class="rl-table">
          <thead><tr>
            <th scope="col">Lineups</th>
            ${maps
              .map((m) => {
                const onMap = items.filter((it) => normalizeArenaId(it.mapId) === m);
                const [wa, wb] = countWins(onMap, a, b);
                return `<th scope="col"><div class="rl-map" style="background-image:url('/ui/mobile/arena-${m}.webp')"><span>${escapeHtml(mapLabel(onMap[0]))}</span></div><small>${wa}–${wb}</small></th>`;
              })
              .join('')}
          </tr></thead>
          <tbody>${drafts
            .map((d) => {
              const [wa, wb] = countWins(d.items, a, b);
              return `<tr>
                <th scope="row"><button class="rl-lineup" data-act="draft" data-id="${escapeHtml(d.items[0].filename)}" type="button" title="See the draft">
                  <span class="rl-faces">${d.breedsA.map(face).join('')}</span>
                  <strong>${wa}–${wb}</strong>
                  <span class="rl-faces">${d.breedsB.map(face).join('')}</span>
                </button></th>
                ${maps
                  .map((m) => {
                    const games = d.items.filter((it) => normalizeArenaId(it.mapId) === m);
                    const col = (red: boolean) =>
                      `<div>${games
                        .filter((it) => (it.teams[0].id === a) === red)
                        .map((it) => this.cell(it, a))
                        .join('')}</div>`;
                    return `<td><div class="rl-cells">${col(true)}${col(false)}</div></td>`;
                  })
                  .join('')}
              </tr>`;
            })
            .join('')}</tbody>
        </table></div>
      </section>
      <div data-slot="picks"></div>
    `;
    this.fillPicks(items);
  }

  private cell(item: ReplayListItem, a: string): string {
    const idxA = item.teams[0].id === a ? 0 : 1;
    const winner = winnerOf(item);
    const side = winner === null ? '' : winner === a ? 'a' : 'b';
    const left = item.teamStats[idxA]?.aliveCount ?? 0;
    const right = item.teamStats[1 - idxA]?.aliveCount ?? 0;
    const result = winner === null ? 'Draw' : `${item.teams[item.winnerTeam!].name} won`;
    const title = `${mapLabel(item)}: ${item.teams[0].name} (red) vs ${item.teams[1].name} (blue). ${result} in ${clock(item.durationSec)}${item.reason === 'timeout' ? ', time ran out' : ''}.`;
    return `<button class="rl-cell ${side} ${item.filename === this.currentFilename ? 'current' : ''}" data-act="cell" data-id="${escapeHtml(item.filename)}" type="button" title="${escapeHtml(title)}"><b>${left}–${right}</b><small>${clock(item.durationSec)}</small></button>`;
  }

  /** Splits one matchup into its drafts, each in map order with A on red first. */
  private groupDrafts(items: ReplayListItem[], a: string) {
    const groups = new Map<string, ReplayListItem[]>();
    for (const it of items) {
      const [breedsA, breedsB] = lineups(it, a);
      const key = [it.matchLabel, it.draftId ?? '', ...[...breedsA].sort(), '|', ...[...breedsB].sort()].join(' ');
      const list = groups.get(key);
      if (list) list.push(it);
      else groups.set(key, [it]);
    }
    const order = (it: ReplayListItem) => mapRank(normalizeArenaId(it.mapId)) * 2 + (it.teams[0].id === a ? 0 : 1);
    return [...groups.values()]
      .map((list) => {
        list.sort((x, y) => order(x) - order(y));
        const [breedsA, breedsB] = lineups(list[0], a);
        return { items: list, breedsA, breedsB };
      })
      .sort((x, y) => (x.items[0].draftId ?? 0) - (y.items[0].draftId ?? 0));
  }

  // --- Search ----------------------------------------------------------------

  private renderSearch(event: ReplayEvent): void {
    const query = this.searchInput.value.trim();
    const has = (word: string) => query.toLowerCase().includes(word.toLowerCase());
    const breeds = [...new Set(event.items.flatMap((it) => it.teams.flatMap((t) => t.breeds)))].sort((x, y) =>
      breedLabel(x).localeCompare(breedLabel(y))
    );
    const maps = new Map(event.items.map((it) => [normalizeArenaId(it.mapId), mapLabel(it)]));

    let found: ReplayListItem[] = [];
    let title = '';
    if (query) {
      found = matchQuery(event.items, query);
      title = `${plural(found.length, 'match', 'matches')} in ${event.label}`;
      if (!found.length) {
        found = matchQuery(this.items, query);
        title = found.length
          ? `None in ${event.label}, ${found.length} in other seasons and test runs`
          : 'Nothing matches that';
      }
    }

    this.mainEl.innerHTML = `
      <section class="rl-words">
        <div class="rl-cats">${breeds
          .map(
            (b) => `<button class="${has(breedLabel(b)) ? 'on' : ''}" data-act="word" data-id="${escapeHtml(breedLabel(b))}" type="button">
              <span class="rl-face" style="background-image:url('${catPicture(b)}')"></span>${escapeHtml(breedLabel(b))}</button>`
          )
          .join('')}</div>
        <div class="rl-maps">${sortMaps(maps.keys())
          .map(
            (m) => `<button class="rl-map ${has(maps.get(m)!) ? 'on' : ''}" data-act="word" data-kind="map" data-id="${escapeHtml(maps.get(m)!)}" type="button" style="background-image:url('/ui/mobile/arena-${m}.webp')"><span>${escapeHtml(maps.get(m)!)}</span></button>`
          )
          .join('')}</div>
      </section>
      ${query ? `<h3 class="rl-found" role="status">${escapeHtml(title)}</h3><div data-slot="picks"></div>` : '<p class="rl-hint">Pick cats and a map, or type. Words combine, so “Yolo Kitchen” finds Yolo’s kitchen matches.</p>'}
    `;
    if (found.length) this.fillPicks(found);
  }

  /** Adds or removes a word in the search box. A match has one map, so a new map replaces the old one. */
  private toggleWord(word: string, isMap: boolean): void {
    const remove = (text: string, w: string) => {
      const at = text.toLowerCase().indexOf(w.toLowerCase());
      return at < 0 ? text : text.slice(0, at) + text.slice(at + w.length);
    };
    const before = this.searchInput.value;
    let next = remove(before, word);
    const wasOn = next !== before;
    if (isMap) {
      for (const el of this.mainEl.querySelectorAll<HTMLElement>('[data-kind="map"]')) next = remove(next, el.dataset.id!);
    }
    if (!wasOn) next += ` ${word}`;
    this.searchInput.value = next.replace(/\s+/g, ' ').trim();
    this.resetView();
  }

  // --- Match cards -----------------------------------------------------------

  private pickSource: ReplayListItem[] = [];

  private fillPicks(items: ReplayListItem[]): void {
    this.pickSource = items;
    this.renderPicks();
  }

  private renderPicks(): void {
    const slot = this.mainEl.querySelector<HTMLElement>('[data-slot="picks"]');
    if (!slot) return;
    this.cardList = this.orderPicks(this.pickSource);
    const shown = this.cardList.slice(0, this.cardCount);
    slot.innerHTML = `
      <section>
        <div class="rl-picks-head">
          ${this.searchOpen ? '' : '<h3>Worth watching</h3>'}
          <div class="rl-tabs" role="group" aria-label="Show first">${PICKS.map(
            (p) =>
              `<button class="${p.id === this.pick ? 'on' : ''}" data-act="pick" data-id="${p.id}" aria-pressed="${p.id === this.pick}" type="button">${p.label}</button>`
          ).join('')}</div>
        </div>
        ${shown.length ? `<div class="rl-cards">${shown.map((it) => this.card(it)).join('')}</div>` : '<p class="rl-hint">None here.</p>'}
        ${this.cardList.length > shown.length ? `<button class="rl-btn rl-more" data-act="more" type="button">Show more</button>` : ''}
      </section>
    `;
  }

  private rankIn(item: ReplayListItem, id: string): TeamRecord | undefined {
    return this.events.find((ev) => ev.key === eventKeyOf(item))?.standings.find((t) => t.id === id);
  }

  private orderPicks(items: ReplayListItem[]): ReplayListItem[] {
    const by = (score: (it: ReplayListItem) => number, list = items) => {
      const keyed = list.map((it) => ({ it, s: score(it), c: closeness(it) }));
      return keyed.sort((x, y) => x.s - y.s || x.c - y.c).map((k) => k.it);
    };
    switch (this.pick) {
      case 'closest':
        return by(closeness);
      case 'revives':
        return by((it) => -sumStat(it, 'totalRevivesCompleted'), items.filter((it) => sumStat(it, 'totalRevivesCompleted') > 0));
      case 'ults':
        return by((it) => -sumStat(it, 'totalSkillsCast'));
      case 'quick':
        return by((it) => it.durationSec, items.filter((it) => it.reason === 'ko'));
      case 'upsets': {
        const gaps = new Map<ReplayListItem, number>();
        for (const it of items) {
          if (it.winnerTeam === null) continue;
          const win = this.rankIn(it, it.teams[it.winnerTeam].id);
          const lose = this.rankIn(it, it.teams[1 - it.winnerTeam].id);
          if (win && lose && win.rank > lose.rank) gaps.set(it, win.rank - lose.rank);
        }
        // Take turns between matchups, or last-beats-first would fill the whole page
        const seen = new Map<string, number>();
        const sorted = by((it) => -gaps.get(it)!, [...gaps.keys()]);
        const turn = new Map(
          sorted.map((it) => {
            const pair = it.teams.map((t) => t.id).sort().join(' ');
            seen.set(pair, (seen.get(pair) ?? 0) + 1);
            return [it, seen.get(pair)!];
          })
        );
        return sorted.sort((x, y) => turn.get(x)! - turn.get(y)!);
      }
    }
  }

  private reason(item: ReplayListItem): string {
    if (this.pick === 'revives') return plural(sumStat(item, 'totalRevivesCompleted'), 'revive');
    if (this.pick === 'ults') return plural(sumStat(item, 'totalSkillsCast'), 'ultimate');
    if (item.winnerTeam === null) return 'Draw';
    const win = item.teamStats[item.winnerTeam];
    const lose = item.teamStats[1 - item.winnerTeam];
    if (this.pick === 'upsets') {
      const rank = (i: number) => this.rankIn(item, item.teams[i].id)?.rank;
      return `No. ${rank(item.winnerTeam)} beat No. ${rank(1 - item.winnerTeam)}`;
    }
    if (!win || !lose) return '';
    if (item.reason === 'timeout') {
      // The match rules call health within 1% level and go to damage dealt
      const level = win.aliveCount === lose.aliveCount && Math.abs(win.remainingHpFraction - lose.remainingHpFraction) < 0.01;
      if (level) return 'Time ran out, won on damage';
      return `Time ran out, ${hp(item.teamStats[0])} to ${hp(item.teamStats[1])} health`;
    }
    return `Won with ${hp(win)} health left`;
  }

  private card(item: ReplayListItem): string {
    const side = (i: 0 | 1) => {
      const lost = item.winnerTeam !== null && item.winnerTeam !== i;
      return `<div class="rl-squad ${i ? 'blue' : 'red'} ${lost ? 'lost' : ''}">${item.teams[i].breeds
        .map((b) => `<img src="${catPicture(b)}" alt="${escapeHtml(breedLabel(b))}" loading="lazy" />`)
        .join('')}</div>`;
    };
    const name = (i: 0 | 1) =>
      `<span class="rl-card-team ${i ? 'blue' : 'red'} ${item.winnerTeam === i ? 'won' : ''}">${escapeHtml(item.teams[i].name)}</span>`;
    const current = item.filename === this.currentFilename;
    return `
      <button class="rl-card ${current ? 'current' : ''}" data-act="card" data-id="${escapeHtml(item.filename)}" type="button">
        <span class="rl-card-art" style="background-image:url('${mapPicture(normalizeArenaId(item.mapId))}')">
          <span class="rl-card-map">${escapeHtml(mapLabel(item))}</span>
          <span class="rl-card-time">${current ? 'Loaded' : clock(item.durationSec)}</span>
          ${side(0)}${side(1)}
        </span>
        <span class="rl-card-foot">
          ${name(0)}
          <strong>${item.teamStats[0]?.aliveCount ?? 0}–${item.teamStats[1]?.aliveCount ?? 0}</strong>
          ${name(1)}
          <small>${escapeHtml(this.reason(item))}</small>
        </span>
      </button>`;
  }
}

// --- Helpers -----------------------------------------------------------------

const hp = (t: ReplayTeamStats) =>
  t.remainingHpFraction > 0 && t.remainingHpFraction < 0.01 ? 'under 1%' : pct(t.remainingHpFraction);

const eventKeyOf = (it: ReplayListItem) => `${it.season ?? ''}/${it.stage ?? ''}`;

const mapRank = (id: string) => {
  const i = MAP_ORDER.indexOf(id);
  return i < 0 ? MAP_ORDER.length : i;
};
const sortMaps = (ids: Iterable<string>) => [...ids].sort((a, b) => mapRank(a) - mapRank(b) || a.localeCompare(b));

function lineups(item: ReplayListItem, a: string): [string[], string[]] {
  const [red, blue] = item.teams;
  return red.id === a ? [red.breeds, blue.breeds] : [blue.breeds, red.breeds];
}

function pairItems(items: ReplayListItem[], a: string, b: string): ReplayListItem[] {
  return items.filter((it) => hasTeam(it, a) && hasTeam(it, b));
}

function countWins(items: ReplayListItem[], a: string, b: string): [number, number] {
  let winsA = 0;
  let winsB = 0;
  for (const it of items) {
    const w = winnerOf(it);
    if (w === a) winsA++;
    else if (w === b) winsB++;
  }
  return [winsA, winsB];
}

function tugBar(a: number, b: number, total: number): string {
  return `<i class="rl-tug" aria-hidden="true"><i class="a" style="width:${(a / total) * 100}%"></i><i class="b" style="width:${(b / total) * 100}%"></i></i>`;
}

/** Every word must match. A copied replay ID ("s3/.../x.replay.json @ 12.3s") works too. */
function matchQuery(items: ReplayListItem[], query: string): ReplayListItem[] {
  const text = query.toLowerCase().replace(/\s*@\s*[\d.]+s?$/, '');
  if (text.includes('.replay.json')) {
    const base = text.split('/').pop()!;
    return items.filter((it) => it.filename.toLowerCase().endsWith(text.includes('/') ? text : base));
  }
  const words = text.replace(/#/g, '').split(/\s+/).filter(Boolean);
  return items.filter((it) => {
    // The file name without its folder: run names such as "yolo-clone-fix" are not about the match
    const hay = [
      ...it.teams.flatMap((t) => [t.name, t.id, ...t.breeds, ...t.breeds.map(breedLabel)]),
      it.mapName,
      mapLabel(it),
      it.seed ?? '',
      it.filename.split('/').pop(),
    ]
      .join(' ')
      .toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
