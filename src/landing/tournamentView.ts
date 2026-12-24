import { isZh } from '../i18n';
import { readStorageJson, writeStorageJson } from '../storage';
import type { CatBreed } from '../types';
import { ROSTER, TOURNAMENT_ARCHIVES } from './content';
import {
  S1_GAMES_PER_MAP_ROUND,
  S1_GAMES_PER_PAIR_ROUND,
  S1_GAMES_PER_ROUND,
  S1_H2H_R1,
  S1_H2H_R2,
  S1_QUARTERFINALS,
  S1_STANDINGS,
  S1_STORYLINES,
  S1_TOTALS,
  TOURNAMENT_MAPS,
  type EntrantStanding,
} from './tournamentData';

type Stage = 'r1' | 'r2' | 'combined';
type StandingsMode = Stage;
type H2HMode = Stage;

let standingsMode: StandingsMode = 'combined';
let h2hMode: H2HMode = 'combined';

const pick = (en: string, zh: string) => (isZh() ? zh : en);
const byEntrantId = new Map<string, EntrantStanding>(S1_STANDINGS.map((e) => [e.id, e]));
const entrant = (id: string) => byEntrantId.get(id)!;
const seedOf = (id: string) => S1_STANDINGS.findIndex((e) => e.id === id) + 1;
const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

const BRAND_LOGO: Record<EntrantStanding['family'], { src: string; alt: string }> = {
  gpt: { src: '/ui/brands/openai.svg', alt: 'OpenAI' },
  claude: { src: '/ui/brands/claude.svg', alt: 'Claude / Anthropic' },
  gemini: { src: '/ui/brands/gemini.svg', alt: 'Google Gemini' },
  deepseek: { src: '/ui/brands/deepseek.svg', alt: 'DeepSeek' },
};

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className: string, text?: string): HTMLButtonElement {
  const btn = el('button', className, text);
  btn.type = 'button';
  return btn;
}

/** The brand name always stands next to the logo, so the picture itself stays silent. */
function buildBrandAvatar(family: EntrantStanding['family'], size: 'sm' | 'md' | 'lg' = 'md'): HTMLElement {
  const badge = el('span', `t-logo is-${size}`);
  const img = el('img');
  img.src = BRAND_LOGO[family].src;
  img.alt = '';
  img.title = BRAND_LOGO[family].alt;
  img.width = 64;
  img.height = 64;
  badge.append(img);
  return badge;
}

function catPicture(breed: CatBreed, className = ''): HTMLImageElement {
  const img = el('img', `kitty ${className}`.trim());
  img.src = `/models/mobile/${breed}-portrait.webp`;
  img.alt = '';
  img.width = 480;
  img.height = 411;
  return img;
}

const catName = (breed: CatBreed) => ROSTER.find((c) => c.id === breed)!.name;

function formatAvg(n: number): string {
  return Number.isInteger(n) ? `${n}.0` : n.toFixed(1);
}

function winsIn(e: EntrantStanding, stage: Stage): number {
  return stage === 'r1' ? e.r1Wins : stage === 'r2' ? e.r2Wins : e.r1Wins + e.r2Wins;
}

function winRate(e: EntrantStanding, stage: Stage): number {
  return winsIn(e, stage) / (stage === 'combined' ? S1_GAMES_PER_ROUND * 2 : S1_GAMES_PER_ROUND);
}

const percent = (rate: number) => `${(100 * rate).toFixed(1)}%`;

/** Wins of `a` over `b` across both rounds, out of 240. */
const winsOver = (a: string, b: string) => (S1_H2H_R1[a]?.[b] ?? 0) + (S1_H2H_R2[a]?.[b] ?? 0);

const libraryUrl = () => TOURNAMENT_ARCHIVES[0]?.url ?? '/play?replay=1';

function replayLink(className: string, text: string, href: string): HTMLAnchorElement {
  const a = el('a', className, text);
  a.href = href;
  a.dataset.replay = '';
  return a;
}

const section = (id: string) => document.getElementById(id)!;
const glideTo = (node: Element, block: ScrollLogicalPosition = 'start') =>
  node.scrollIntoView({ behavior: calmMotion.matches ? 'auto' : 'smooth', block });

/** Calls `run` once, when enough of `node` is on screen. */
function whenSeen(node: Element, run: () => void, threshold = 0.35): void {
  const watcher = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      watcher.disconnect();
      run();
    },
    { threshold }
  );
  watcher.observe(node);
}

/* ---------- The cat tree: post height is the win rate ---------- */

const STAGES: ReadonlyArray<{ id: Stage; en: string; zh: string; howEn: string; howZh: string }> = [
  { id: 'r1', en: 'Qualifier round 1', zh: '资格赛第一轮', howEn: 'One hour to write a bot', howZh: '用 1 小时写出机器人' },
  { id: 'r2', en: 'Qualifier round 2', zh: '资格赛第二轮', howEn: '30 more minutes, after watching its own replays', howZh: '看完自己的回放，再改 30 分钟' },
  { id: 'combined', en: 'Qualifier ranking', zh: '资格赛排名', howEn: 'Both rounds averaged. Top 8 go through', howZh: '两轮取平均，前 8 名晋级' },
];

let stage: Stage = calmMotion.matches ? 'combined' : 'r1';
let selectedId = S1_STANDINGS[0].id;
let climbTimer = 0;
let climbSeen = calmMotion.matches;

interface Lane {
  entrant: EntrantStanding;
  root: HTMLElement;
  btn: HTMLButtonElement;
  rate: HTMLElement;
  rank: HTMLElement;
  badge: HTMLElement;
}
let lanes: Lane[] = [];
let stageButtons = new Map<Stage, HTMLButtonElement>();

function showStage(next: Stage): void {
  stage = next;
  for (const [id, btn] of stageButtons) btn.setAttribute('aria-pressed', String(id === next));
  section('t-climb').dataset.stage = next;
  const order = [...lanes].sort((a, b) => winsIn(b.entrant, next) - winsIn(a.entrant, next));
  order.forEach((lane, rank) => {
    lane.root.dataset.place = String(rank + 1);
    const moved = lane.root.style.getPropertyValue('--rank') !== String(rank);
    lane.root.style.setProperty('--rank', String(rank));
    lane.root.style.setProperty('--rate', winRate(lane.entrant, next).toFixed(4));
    lane.rate.textContent = percent(winRate(lane.entrant, next));
    lane.rank.textContent = String(rank + 1);
    lane.btn.setAttribute(
      'aria-label',
      pick(
        `${lane.entrant.name}, number ${rank + 1}, won ${percent(winRate(lane.entrant, next))}`,
        `${lane.entrant.name}，第 ${rank + 1} 名，胜率 ${percent(winRate(lane.entrant, next))}`
      )
    );
    if (moved && !calmMotion.matches) {
      lane.badge.classList.remove('is-hopping');
      void lane.badge.offsetWidth;
      lane.badge.classList.add('is-hopping');
    }
  });
}

/** First visit: the season plays itself out once, unless the visitor takes over. */
function playSeason(): void {
  climbSeen = true;
  climbTimer = window.setTimeout(() => {
    showStage('r2');
    climbTimer = window.setTimeout(() => {
      climbTimer = 0;
      showStage('combined');
    }, 2600);
  }, 1500);
}

function selectEntrant(id: string): void {
  selectedId = id;
  for (const lane of lanes) lane.btn.setAttribute('aria-pressed', String(lane.entrant.id === id));
  renderPlayer();
}

function renderClimb(): void {
  const actions = section('t-actions');
  actions.replaceChildren(replayLink('play', pick('Watch the replays', '看 3D 回放'), libraryUrl()));

  const tree = el('ol', 'climb');
  lanes = S1_STANDINGS.map((e) => {
    const root = el('li', `lane fam-${e.family}`);
    const btn = button('lane-btn');
    btn.setAttribute('aria-pressed', String(e.id === selectedId));
    const tower = el('span', 'tower');
    const badge = buildBrandAvatar(e.family, 'lg');
    const rate = el('b', 'perch');
    const post = el('span', 'post');
    tower.append(post, badge, rate);
    const base = el('span', 'base');
    const rank = el('b', 'base-rank');
    base.append(rank, el('span', 'base-name', e.shortName));
    btn.append(tower, base);
    btn.addEventListener('click', () => {
      selectEntrant(e.id);
      glideTo(section('t-player'), 'nearest');
    });
    root.append(btn);
    tree.append(root);
    return { entrant: e, root, btn, rate, rank, badge };
  });
  const cut = el('li', 'cut');
  cut.append(el('span', undefined, pick('Out', '止步')));
  tree.append(cut);

  const steps = el('div', 'stages');
  steps.setAttribute('role', 'group');
  steps.setAttribute('aria-label', pick('Stage of the season', '赛季阶段'));
  stageButtons = new Map(
    STAGES.map((s) => {
      const btn = button('stage');
      btn.append(el('b', undefined, pick(s.en, s.zh)), el('span', undefined, pick(s.howEn, s.howZh)));
      btn.addEventListener('click', () => {
        window.clearTimeout(climbTimer);
        climbTimer = 0;
        climbSeen = true;
        showStage(s.id);
      });
      steps.append(btn);
      return [s.id, btn];
    })
  );

  const next = button('stage is-next');
  next.append(
    el('b', undefined, pick('Knockouts', '淘汰赛')),
    el('span', undefined, pick('Coming soon. This decides the champion', '即将开始，打完才有冠军'))
  );
  next.addEventListener('click', () => glideTo(section('t-picks')));
  steps.append(next);

  section('t-climb').replaceChildren(tree, steps);
  showStage(stage);
  if (!climbSeen) whenSeen(tree, () => !climbSeen && playSeason(), 0.3);
}

/* ---------- One AI up close ---------- */

function renderPlayer(): void {
  const e = entrant(selectedId);
  const seed = seedOf(e.id);
  const wins = winsIn(e, 'combined');
  const games = S1_GAMES_PER_ROUND * 2;

  const intro = el('div', 'player-intro');
  const title = el('div');
  const record = el('p', 'player-record');
  record.append(
    el('b', undefined, pick(`No. ${seed} in the qualifiers`, `资格赛第 ${seed} 名`)),
    el('span', undefined, pick(`${wins.toLocaleString()} wins, ${(games - wins).toLocaleString()} losses`, `${wins.toLocaleString()} 胜 ${(games - wins).toLocaleString()} 负`)),
    el('span', undefined, `${percent(winRate(e, 'r1'))} → ${percent(winRate(e, 'r2'))}`)
  );
  title.append(el('h2', undefined, e.name), record);
  intro.append(buildBrandAvatar(e.family, 'lg'), title);

  const plan = el('div', 'player-plan');
  const cats = el('ul', 'plan-cats');
  for (const [breed, played, won] of e.topCats) {
    const li = el('li');
    li.append(
      catPicture(breed),
      el('b', undefined, catName(breed)),
      el('span', undefined, pick(`in ${Math.round((100 * played) / games)}% of games`, `${Math.round((100 * played) / games)}% 的比赛上场`)),
      el('span', undefined, pick(`${Math.round((100 * won) / played)}% won`, `胜率 ${Math.round((100 * won) / played)}%`))
    );
    cats.append(li);
  }
  plan.append(
    el('h3', undefined, pick('How it plays', '策略')),
    el('p', 'player-note', pick(e.noteEn, e.noteZh)),
    el('h4', undefined, pick('Cats it picks most', '最爱选的猫')),
    cats
  );

  const teams = el('div', 'player-teams');
  const teamList = el('ul', 'plan-teams');
  for (const team of e.topTeams) {
    const li = el('li');
    const faces = el('span', 'plan-faces');
    faces.append(...team.cats.map((b) => catPicture(b)));
    const text = el('span');
    text.append(
      el('b', undefined, team.cats.map(catName).join(' + ')),
      el('small', undefined, pick(`${team.games} games`, `用了 ${team.games} 场`))
    );
    const rate = el('span', 'plan-rate', `${Math.round((100 * team.wins) / team.games)}%`);
    rate.append(el('small', undefined, pick('won', '胜率')));
    li.append(faces, text, rate);
    teamList.append(li);
  }
  teams.append(el('h3', undefined, pick('Favorite lineups', '最常用的组合')), teamList);

  const maps = el('div', 'player-maps');
  maps.append(el('h3', undefined, pick('Win rate by arena', '各地图胜率')));
  const mapGrid = el('ul');
  for (const m of TOURNAMENT_MAPS) {
    const rate = (e.r1Maps[m.id] + e.r2Maps[m.id]) / (S1_GAMES_PER_MAP_ROUND * 2);
    const li = el('li');
    const img = el('img');
    img.src = `/ui/mobile/arena-${m.id}.webp`;
    img.alt = '';
    img.loading = 'lazy';
    img.width = 800;
    img.height = 450;
    li.append(img, el('b', undefined, `${Math.round(100 * rate)}%`), el('span', undefined, pick(m.shortEn, m.shortZh)));
    mapGrid.append(li);
  }
  maps.append(mapGrid);

  const rivals = el('div', 'player-rivals');
  rivals.append(el('h3', undefined, pick('Against each rival, out of 240', '对每个对手，各 240 场')));
  const rows = el('ul');
  for (const r of S1_STANDINGS) {
    if (r.id === e.id) continue;
    const won = winsOver(e.id, r.id);
    const li = el('li', won > 120 ? 'is-ahead' : 'is-behind');
    const go = button('rival');
    go.append(buildBrandAvatar(r.family, 'sm'), el('span', 'rival-name', r.shortName));
    const bar = el('span', 'rival-bar');
    const fill = el('i');
    fill.style.width = percent(won / 240);
    bar.append(fill);
    go.append(bar, el('b', undefined, `${won} : ${240 - won}`));
    go.addEventListener('click', () => selectEntrant(r.id));
    li.append(go);
    rows.append(li);
  }
  rivals.append(rows);

  const card = el('div', `player-in fam-${e.family}`);
  card.append(intro, plan, teams, maps, rivals);
  section('t-player').replaceChildren(card);
}

/* ---------- Call the knockouts: tap an AI to send it through ---------- */

const PICKS_KEY = 'kitty_brawl_s1_bracket_v1';
/** Winners of QF1-4, SF1-2 and the final, in that order. */
let picks: Array<string | null> = loadPicks();

/** The two entrants of a knockout match, as far as the picks so far decide them. */
function contenders(i: number, from = picks): Array<string | null> {
  if (i < 4) return [S1_QUARTERFINALS[i].idA, S1_QUARTERFINALS[i].idB];
  return i < 6 ? [from[(i - 4) * 2], from[(i - 4) * 2 + 1]] : [from[4], from[5]];
}

/** Later rounds only keep a winner who still gets there. */
function settle(next: Array<string | null>): Array<string | null> {
  for (let i = 0; i < 7; i++) if (next[i] && !contenders(i, next).includes(next[i])) next[i] = null;
  return next;
}

function loadPicks(): Array<string | null> {
  const saved = readStorageJson(PICKS_KEY);
  return settle(Array.from({ length: 7 }, (_, i) => {
    const id: unknown = Array.isArray(saved) ? saved[i] : null;
    return typeof id === 'string' && byEntrantId.has(id) ? id : null;
  }));
}

function renderPicks(): void {
  const board = el('div', 'bracket');

  const tie = (i: number): HTMLElement => {
    const box = el('div', `tie tie-${i}`);
    const pair = contenders(i);
    pair.forEach((id, slot) => {
      if (!id) {
        const from = i < 6 ? (i - 4) * 2 + slot + 1 : slot + 1;
        box.append(el('span', 'seat is-empty', i < 6 ? pick(`Winner of quarterfinal ${from}`, `八强第 ${from} 场胜者`) : pick(`Winner of semifinal ${from}`, `半决赛第 ${from} 场胜者`)));
        return;
      }
      const e = entrant(id);
      const btn = button(`seat fam-${e.family}`);
      btn.dataset.seat = `${i}-${slot}`;
      btn.setAttribute('aria-pressed', String(picks[i] === id));
      if (picks[i] && picks[i] !== id) btn.classList.add('is-out');
      const text = el('span', 'seat-name');
      text.append(el('b', undefined, e.shortName), el('small', undefined, pick(`Seed ${seedOf(id)}`, `${seedOf(id)} 号种子`)));
      btn.append(buildBrandAvatar(e.family), text);
      btn.addEventListener('click', () => {
        const next = [...picks];
        next[i] = id;
        picks = settle(next);
        writeStorageJson(PICKS_KEY, picks);
        renderPicks();
        section('t-picks').querySelector<HTMLElement>(`[data-seat="${i}-${slot}"]`)?.focus({ preventScroll: true });
      });
      box.append(btn);
    });
    if (pair[0] && pair[1]) {
      const w = winsOver(pair[0], pair[1]);
      box.append(el('p', 'tie-past', pick(`${w} : ${240 - w} in the qualifiers`, `资格赛交手 ${w} : ${240 - w}`)));
    }
    return box;
  };

  const round = (cls: string, title: string, ...ties: number[]) => {
    const col = el('div', `round ${cls}`);
    col.append(el('h3', undefined, title), ...ties.map(tie));
    return col;
  };

  const champion = picks[6] ? entrant(picks[6]) : null;
  const final = round('is-final', pick('Final', '总决赛'), 6);
  const crown = el('div', `crown${champion ? ' is-called' : ''}`);
  crown.append(
    champion ? buildBrandAvatar(champion.family, 'lg') : el('span', 'crown-open', '?'),
    el('p', undefined, champion ? pick(`You say ${champion.shortName}`, `你押 ${champion.shortName} 夺冠`) : pick('Your champion', '你押谁夺冠？'))
  );
  final.prepend(crown);

  board.append(
    round('is-qf-left', pick('Quarterfinals', '八强赛'), 0, 1),
    round('is-sf-left', pick('Semifinal', '半决赛'), 4),
    final,
    round('is-sf-right', pick('Semifinal', '半决赛'), 5),
    round('is-qf-right', pick('Quarterfinals', '八强赛'), 2, 3)
  );

  const head = el('div', 'picks-head');
  head.append(
    el('h2', undefined, pick('Knockouts coming soon', '淘汰赛即将开始')),
    el('p', undefined, pick('There is no champion yet. Who do you think it will be? Tap an AI to send it through. Your picks stay in this browser.', '冠军还没产生，你觉得会是谁？点一个 AI 送它晋级，你的预测会存在这个浏览器里。'))
  );
  const foot = el('div', 'picks-foot');
  foot.append(el('p', undefined, pick('Every match is 240 games, 40 on each of the 6 arenas. The two losing semifinalists play for third place.', '每组打 240 场，6 张地图各 40 场。半决赛的两位输家再争第三名。')));
  if (picks.some(Boolean)) {
    const reset = button('t-link', pick('Start over', '重新填'));
    reset.addEventListener('click', () => {
      picks = picks.map(() => null);
      writeStorageJson(PICKS_KEY, picks);
      renderPicks();
    });
    foot.append(reset);
  }
  section('t-picks').replaceChildren(head, board, foot);
}

/* ---------- Every number, folded away ---------- */

function buildToggleBar<T extends string>(
  options: ReadonlyArray<{ value: T; labelEn: string; labelZh: string }>,
  active: T,
  onSelect: (next: T) => void
): HTMLElement {
  const bar = el('div', 't-tabs');
  bar.setAttribute('role', 'group');
  for (const opt of options) {
    const btn = el('button', 't-tab', pick(opt.labelEn, opt.labelZh));
    btn.type = 'button';
    btn.setAttribute('aria-pressed', String(opt.value === active));
    btn.addEventListener('click', () => onSelect(opt.value));
    bar.append(btn);
  }
  return bar;
}

function buildStandingsSection(rerender: () => void): HTMLElement {
  const section = el('section', 't-section');
  const head = el('div', 't-section-head');
  const titleGroup = el('div');
  titleGroup.append(
    el('h3', undefined, pick('Qualifier Standings', '资格赛完整排名')),
    el(
      'p',
      't-sub',
      pick(
        'Round 1 (1h build, 5,400g) → 30m iteration with each bot’s own 1,080 R1 replays → Round 2 (5,400g). Average wins decide Top 8.',
        '第一轮（1 小时开发，5,400 场）→ 发回各自首轮全部 1,080 场对局限时 30 分钟迭代 → 第二轮（5,400 场），按两轮平均胜场决出前 8。'
      )
    )
  );
  const toggles = buildToggleBar<StandingsMode>(
    [
      { value: 'combined', labelEn: 'Combined', labelZh: '两轮综合' },
      { value: 'r2', labelEn: 'Round 2 (Post-Iteration)', labelZh: '第二轮（迭代后）' },
      { value: 'r1', labelEn: 'Round 1 (Initial)', labelZh: '第一轮（初赛）' },
    ],
    standingsMode,
    (next) => {
      standingsMode = next;
      rerender();
    }
  );
  head.append(titleGroup, toggles);

  const tableWrap = el('div', 't-table-wrap');
  const table = el('table', 't-table');
  const thead = el('thead');
  const tbody = el('tbody');

  if (standingsMode === 'combined') {
    const hr = el('tr');
    const cols = [
      pick('#', '排名'),
      pick('AI Model', '选手'),
      pick('Round 1', '第一轮'),
      pick('Round 2', '第二轮'),
      pick('Change', '涨跌'),
      pick('Avg Wins / Win%', '两轮均胜 / 胜率'),
      pick('Status', '状态'),
    ];
    for (const c of cols) hr.append(el('th', undefined, c));
    thead.append(hr);

    S1_STANDINGS.forEach((e, idx) => {
      const tr = el('tr', idx === 7 ? 't-cut-row' : idx >= 8 ? 't-elim-row' : '');
      const avgW = (e.r1Wins + e.r2Wins) / 2;
      const avgPct = (100 * (e.r1Wins + e.r2Wins)) / (S1_GAMES_PER_ROUND * 2);
      const r1Pct = ((100 * e.r1Wins) / S1_GAMES_PER_ROUND).toFixed(1);
      const r2Pct = ((100 * e.r2Wins) / S1_GAMES_PER_ROUND).toFixed(1);
      const delta = e.r2Wins - e.r1Wins;

      const tdRank = el('td', 't-num t-rank', String(idx + 1));

      const tdName = el('td', 't-model-cell');
      const nameWrap = el('div', 't-model-main');
      const strong = el('strong', undefined, e.name);
      nameWrap.append(buildBrandAvatar(e.family, 'md'), strong);
      const note = el('span', 't-model-note', pick(e.noteEn, e.noteZh));
      tdName.append(nameWrap, note);

      const tdR1 = el('td', 't-num', `${e.r1Wins} (${r1Pct}%)`);
      const tdR2 = el('td', 't-num', `${e.r2Wins} (${r2Pct}%)`);

      const tdDelta = el('td', 't-num');
      const deltaPill = el(
        'span',
        `t-delta ${delta > 0 ? 'is-up' : 'is-down'}`,
        `${delta > 0 ? '+' : ''}${delta}`
      );
      tdDelta.append(deltaPill);

      const tdAvg = el('td', 't-bar-cell');
      const barTop = el('div', 't-bar-top');
      barTop.append(
        el('strong', undefined, formatAvg(avgW)),
        el('span', undefined, `${avgPct.toFixed(1)}%`)
      );
      const track = el('div', 't-bar-track');
      const fill = el('div', `t-bar-fill t-fam-${e.family}`);
      fill.style.width = `${avgPct.toFixed(1)}%`;
      track.append(fill);
      tdAvg.append(barTop, track);

      const tdStatus = el('td', 't-status-cell');
      const statusPill = el(
        'span',
        `t-pill ${idx < 8 ? 'is-advance' : 'is-elim'}`,
        idx < 8 ? pick('Top 8', '晋级八强') : pick('Eliminated', '淘汰')
      );
      tdStatus.append(statusPill);

      tr.append(tdRank, tdName, tdR1, tdR2, tdDelta, tdAvg, tdStatus);
      tbody.append(tr);
    });
  } else {
    const isR2 = standingsMode === 'r2';
    const sorted = [...S1_STANDINGS].sort((a, b) => (isR2 ? b.r2Wins - a.r2Wins : b.r1Wins - a.r1Wins));
    const hr = el('tr');
    hr.append(
      el('th', undefined, pick('#', '排名')),
      el('th', undefined, pick('AI Model', '选手')),
      el('th', undefined, pick('W–L', '胜-负')),
      el('th', undefined, pick('Win%', '胜率'))
    );
    for (const mp of TOURNAMENT_MAPS) {
      hr.append(el('th', 't-map-th', pick(mp.shortEn, mp.shortZh)));
    }
    thead.append(hr);

    sorted.forEach((e, idx) => {
      const wins = isR2 ? e.r2Wins : e.r1Wins;
      const losses = S1_GAMES_PER_ROUND - wins;
      const pct = ((100 * wins) / S1_GAMES_PER_ROUND).toFixed(1);
      const maps = isR2 ? e.r2Maps : e.r1Maps;
      const tr = el('tr');

      tr.append(el('td', 't-num t-rank', String(idx + 1)));

      const tdName = el('td', 't-model-cell');
      const nameWrap = el('div', 't-model-main');
      nameWrap.append(buildBrandAvatar(e.family, 'md'), el('strong', undefined, e.name));
      tdName.append(nameWrap);
      tr.append(tdName);

      tr.append(el('td', 't-num', `${wins}-${losses}`), el('td', 't-num t-strong', `${pct}%`));

      for (const mp of TOURNAMENT_MAPS) {
        const mw = maps[mp.id];
        const mpct = Math.round((100 * mw) / S1_GAMES_PER_MAP_ROUND);
        const cls = mpct >= 75 ? 't-map-cell is-hot' : mpct <= 28 ? 't-map-cell is-cold' : 't-map-cell';
        const td = el('td', cls);
        td.title = `${pick(mp.nameEn, mp.nameZh)}: ${mw}/${S1_GAMES_PER_MAP_ROUND} (${mpct}%)`;
        td.append(el('span', 't-map-pct', `${mpct}%`), el('small', undefined, `${mw}`));
        tr.append(td);
      }
      tbody.append(tr);
    });
  }

  table.append(thead, tbody);
  tableWrap.append(table);

  const footnote = el(
    'p',
    't-footnote',
    standingsMode === 'combined'
      ? pick(
          'Dashed line marks the Top-8 playoff cut. Each entrant played 1,080 games per round (120 per opponent, 180 per map, 0 faults, 0 draws).',
          '虚线为八强晋级线。每位选手每轮打满 1,080 场（每组对手 120 场、每张图 180 场），两轮全程 0 违规、0 平局。'
        )
      : pick(
          'Per-map numbers show win percentage and wins out of 180 games on that arena (90 Red + 90 Blue).',
          '分地图列展示该地图 180 场（红蓝各 90 场）中的胜率与胜场数。'
        )
  );

  section.append(head, tableWrap, footnote);
  return section;
}

function buildH2HSection(rerender: () => void): HTMLElement {
  const section = el('section', 't-section');
  const head = el('div', 't-section-head');
  const titleGroup = el('div');
  const pairTotal = h2hMode === 'combined' ? S1_GAMES_PER_PAIR_ROUND * 2 : S1_GAMES_PER_PAIR_ROUND;
  titleGroup.append(
    el('h3', undefined, pick('Head-to-Head Matrix', '两两交手胜场矩阵')),
    el(
      'p',
      't-sub',
      pick(
        `Each cell shows wins by the row model against the column model out of ${pairTotal} games.`,
        `表中数字为左侧选手对上方选手的胜场数（每组共 ${pairTotal} 场，超过一半加粗高亮）。`
      )
    )
  );

  const toggles = buildToggleBar<H2HMode>(
    [
      { value: 'combined', labelEn: 'Combined (240g)', labelZh: '两轮合计（240 场）' },
      { value: 'r2', labelEn: 'Round 2 (120g)', labelZh: '第二轮（120 场）' },
      { value: 'r1', labelEn: 'Round 1 (120g)', labelZh: '第一轮（120 场）' },
    ],
    h2hMode,
    (next) => {
      h2hMode = next;
      rerender();
    }
  );
  head.append(titleGroup, toggles);

  const order =
    h2hMode === 'r2'
      ? [...S1_STANDINGS].sort((a, b) => b.r2Wins - a.r2Wins)
      : h2hMode === 'r1'
        ? [...S1_STANDINGS].sort((a, b) => b.r1Wins - a.r1Wins)
        : [...S1_STANDINGS];

  const wrap = el('div', 't-table-wrap');
  const table = el('table', 't-h2h');
  const thead = el('thead');
  const hr = el('tr');
  hr.append(el('th', 't-h2h-corner', pick('Row vs Col', '左侧 vs 上方')));
  for (const col of order) {
    hr.append(el('th', undefined, col.shortName));
  }
  hr.append(el('th', undefined, pick('Total', '总胜')));
  thead.append(hr);

  const tbody = el('tbody');
  for (const row of order) {
    const tr = el('tr');
    const th = el('th', 't-h2h-rowhead');
    th.append(buildBrandAvatar(row.family, 'sm'), document.createTextNode(row.shortName));
    tr.append(th);

    let rowSum = 0;
    for (const col of order) {
      if (row.id === col.id) {
        tr.append(el('td', 't-h2h-diag', '–'));
        continue;
      }
      const w1 = S1_H2H_R1[row.id]?.[col.id] ?? 0;
      const w2 = S1_H2H_R2[row.id]?.[col.id] ?? 0;
      const w = h2hMode === 'combined' ? w1 + w2 : h2hMode === 'r2' ? w2 : w1;
      rowSum += w;
      const rate = w / pairTotal;
      let cls = 't-h2h-cell';
      if (rate >= 0.75) cls += ' is-dom';
      else if (rate > 0.5) cls += ' is-win';
      else if (rate <= 0.25) cls += ' is-crush';
      else if (rate < 0.5) cls += ' is-loss';
      else cls += ' is-even';
      const td = el('td', cls, String(w));
      td.title = `${row.name} vs ${col.name}: ${w}–${pairTotal - w} (${Math.round(rate * 100)}%)`;
      tr.append(td);
    }
    tr.append(el('td', 't-h2h-total', String(rowSum)));
    tbody.append(tr);
  }

  table.append(thead, tbody);
  wrap.append(table);
  section.append(head, wrap);
  return section;
}

function buildHowItRan(): HTMLElement {
  const section = el('section', 't-section');
  const steps = [
    {
      step: pick('Round 1 · 1 Hour Build', '第一轮 · 限时 1 小时开发'),
      title: pick('Blind from scratch → 5,400 games', '从零独立编写 → 首轮 5,400 场'),
      body: pick(
        'Each AI had 1 hour in an isolated workspace to study the game engine, design its draft & combat code, and self-test—with zero visibility into rivals—before playing a 5,400-game round-robin.',
        '每位 AI 在隔离工作区中各有 1 小时，独立阅读游戏源码、设计选人与战斗策略并自测（彼此完全隔离），随后打满首轮 5,400 场单循环（每组对阵 120 场）。'
      ),
    },
    {
      step: pick('Between Rounds · 30 Min Iteration', '赛间迭代 · 限时 30 分钟升级'),
      title: pick('Full own R1 replays → self-upgrade', '查看全部首轮对局 → 复盘改代码'),
      body: pick(
        'Every AI received all 1,080 of its own Round 1 matches, stats and replays (still never seeing any opponent’s source code) and had 30 minutes to diagnose losses and ship an upgraded bot.',
        '我们把每位 AI 自己在第一轮的全部 1,080 场对局数据与回放发回给它（依然严禁查看任何对手源码），限时 30 分钟复盘败局、修补短板并提交新版代码。'
      ),
    },
    {
      step: pick('Round 2 · Final Cut', '第二轮 · 两轮均胜定八强'),
      title: pick('Fresh seed 5,400 games → Top 8', '换新种子再打 5,400 场 → 前 8 晋级'),
      body: pick(
        'All 10 upgraded bots played a second 5,400-game round-robin on a fresh random seed. Final qualifier seeds are ranked by two-round average wins: Top 8 advance to playoffs, bottom 2 are eliminated.',
        '10 位选手用升级后的代码换新随机种子再打一轮 5,400 场单循环；最终按两轮胜场平均值排名，前 8 名晋级八强淘汰赛，后 2 名淘汰。'
      ),
    },
  ];

  const list = el('ol', 't-notes');
  for (const s of steps) {
    const li = el('li');
    li.append(el('h4', undefined, s.title), el('span', 't-when', s.step), el('p', undefined, s.body));
    list.append(li);
  }
  section.append(el('h3', undefined, pick('How it was played', '比赛怎么打的')), list);
  return section;
}

function buildRecap(): HTMLElement {
  const section = el('section', 't-section');
  const list = el('div', 't-notes is-two');
  for (const card of S1_STORYLINES) {
    const item = el('article');
    item.append(
      el('h4', undefined, pick(card.titleEn, card.titleZh)),
      el('p', undefined, pick(card.bodyEn, card.bodyZh))
    );
    list.append(item);
  }
  section.append(el('h3', undefined, pick('Qualifier recap', '资格赛复盘')), list);
  return section;
}

function renderNerds(): void {
  const host = section('t-nerds');
  const open = host.querySelector('details')?.open ?? false;
  const fold = el('details');
  fold.open = open;
  const rules = el('a', 'rules', pick('Read the full rules on GitHub', '在 GitHub 上看完整规则（英文）'));
  rules.href = 'https://github.com/stevex6677/kittybrawl/blob/main/tournament/COMPETITION_GUIDE.md';
  rules.target = '_blank';
  rules.rel = 'noopener';
  const summary = el('summary');
  summary.append(el('b', undefined, pick('All the numbers', '全部数据')), el('span', undefined, pick('Standings, head-to-head, recap and format', '积分榜、交手记录、复盘和赛制')));
  const body = el('div', 'nerds-in');
  body.append(buildStandingsSection(renderNerds), buildH2HSection(renderNerds), buildRecap(), buildHowItRan(), rules);
  fold.append(summary, body);
  host.replaceChildren(fold);
}

/* ---------- Season replays ---------- */

function renderRewatch(): void {
  const box = el('div');
  const { hours, ultimates, boxes, revives } = S1_TOTALS;
  box.append(
    el('h2', undefined, pick(`${hours} hours of cat fights, all on replay`, `${hours} 小时的猫打架，全都能回看`)),
    el('p', 'calm', pick(
      `${ultimates.toLocaleString()} ultimates, ${boxes.toLocaleString()} smashed boxes, ${revives.toLocaleString()} rescues.`,
      `放了 ${ultimates.toLocaleString()} 次大招，拆了 ${boxes.toLocaleString()} 个箱子，救了 ${revives.toLocaleString()} 次队友。`
    ))
  );
  const links = el('div', 'rewatch-links');
  if (TOURNAMENT_ARCHIVES.length < 2) {
    links.append(replayLink('play', pick('Watch the replays', '看 3D 回放'), libraryUrl()));
  } else {
    for (const season of TOURNAMENT_ARCHIVES) links.append(replayLink('play', pick(season.name, season.nameZh), season.url));
  }
  box.append(links);
  section('t-rewatch').replaceChildren(box);
}

export function renderTournamentView(): void {
  // Switching language in the middle of the opening run skips to its end
  if (climbTimer) {
    window.clearTimeout(climbTimer);
    climbTimer = 0;
    stage = 'combined';
  }
  renderClimb();
  renderPlayer();
  renderPicks();
  renderNerds();
  renderRewatch();
}
