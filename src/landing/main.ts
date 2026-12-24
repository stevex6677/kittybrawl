import '@fontsource/lilita-one/latin-400.css';
import '@fontsource/playfair-display/latin-500-italic.css';
import { BREED_STATS } from '../breedStats';
import { getLocale, initI18n, isZh, onLocaleChange, skillName, toggleLocale } from '../i18n';
import { BREED_SKILLS } from '../skills';
import { ROSTER, TOURNAMENT_ARCHIVES, TRAILER_YOUTUBE_ID, type RosterCat } from './content';

const byId = (id: string) => document.getElementById(id)!;
const pick = (en: string, zh: string) => (isZh() ? zh : en);

/* ---------- Language: English is in the markup, Chinese in data-zh / data-zh-alt ---------- */

const englishText = new Map<HTMLElement, string>();
const englishAlt = new Map<HTMLImageElement, string>();
document.querySelectorAll<HTMLElement>('[data-zh]').forEach((el) => englishText.set(el, el.textContent!));
document.querySelectorAll<HTMLImageElement>('[data-zh-alt]').forEach((el) => englishAlt.set(el, el.alt));

function syncLanguage(): void {
  // The Chinese display face is large, so only Chinese readers fetch it (in small slices)
  if (isZh()) void import('@fontsource/zcool-kuaile/400.css');
  for (const [el, en] of englishText) el.textContent = pick(en, el.dataset.zh!);
  for (const [img, en] of englishAlt) img.alt = pick(en, img.dataset.zhAlt!);
  const lang = byId('lang');
  lang.textContent = pick('中文', 'English');
  lang.lang = pick('zh-CN', 'en');
  roster.setAttribute('aria-label', pick('Cats', '猫咪'));
  document.title = pick('Kitty Brawl: a couch party brawler with cats', 'Kitty Brawl：猫咪派对乱斗');
  showCat(selected);
  renderTournamentArchives();
  syncPlayLinks();
}

/* ---------- Tabs: #game (default) and #tournament ---------- */

function syncTab(): void {
  const tab = location.hash === '#tournament' ? 'tournament' : 'game';
  document.body.dataset.showing = tab;
  document.querySelectorAll<HTMLElement>('[data-view]').forEach((view) => {
    view.hidden = view.dataset.view !== tab;
  });
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach((link) => {
    if (link.dataset.tab === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

/* ---------- The shelf of cats ---------- */

const roster = byId('roster');
const catInfo = byId('cat-info');
const catButtons = new Map<RosterCat, HTMLButtonElement>();
let selected = ROSTER.find((cat) => cat.id === 'maodie')!;

function showCat(cat: RosterCat): void {
  selected = cat;
  for (const [c, btn] of catButtons) btn.setAttribute('aria-pressed', String(c === cat));

  const who = document.createElement('b');
  who.textContent = cat.name;
  const kind = document.createElement('span');
  kind.textContent = pick(BREED_STATS[cat.id].archetype, cat.archetypeZh);
  const move = document.createElement('b');
  move.textContent = skillName(BREED_SKILLS[cat.id]!);
  const text = document.createElement('span');
  text.textContent = pick(cat.skill, cat.skillZh);
  const left = document.createElement('span');
  left.append(who, ' ', kind);
  const right = document.createElement('span');
  right.append(move, ' ', text);
  catInfo.replaceChildren(left, ' ', right);
}

for (const cat of ROSTER) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cat';
  const img = document.createElement('img');
  // Phones get the small picture: ten big ones came in one by one
  img.sizes = '(max-width: 719px) 160px, 271px';
  img.srcset = `/models/mobile/${cat.id}-portrait.webp 480w, /models/${cat.id}-portrait.webp 1400w`;
  img.src = `/models/${cat.id}-portrait.webp`;
  img.alt = '';
  img.width = 1400;
  img.height = 1200;
  const name = document.createElement('span');
  name.textContent = cat.name;
  btn.append(img, name);
  btn.addEventListener('click', () => showCat(cat));
  btn.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') showCat(cat);
  });
  catButtons.set(cat, btn);
  roster.append(btn);
}

/* ---------- Trailer: poster first, YouTube only loads after a click ---------- */

function mountTrailer(): void {
  if (!TRAILER_YOUTUBE_ID) return;
  const screen = byId('trailer');
  const label = screen.querySelector<HTMLElement>('.tv-soon')!;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'tv-play';
  btn.dataset.zh = '看宣传片';
  btn.textContent = 'Watch the trailer';
  englishText.delete(label);
  englishText.set(btn, btn.textContent);
  label.replaceWith(btn);
  btn.addEventListener('click', () => {
    const frame = document.createElement('iframe');
    frame.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(TRAILER_YOUTUBE_ID)}?autoplay=1&rel=0`;
    frame.title = 'Kitty Brawl trailer';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    screen.replaceChildren(frame);
    frame.focus();
  });
}

/* ---------- Frozen per-season replay archives ---------- */

function renderTournamentArchives(): void {
  const container = document.getElementById('tournament-archives');
  if (!container) return;
  if (TOURNAMENT_ARCHIVES.length === 0) {
    container.hidden = true;
    container.replaceChildren();
    return;
  }

  container.hidden = false;
  const heading = document.createElement('h2');
  heading.className = 'loud';
  heading.textContent = pick('Watch match replays', '观看赛事回放');

  const list = document.createElement('div');
  list.className = 'archive-list';

  for (const season of TOURNAMENT_ARCHIVES) {
    const link = document.createElement('a');
    link.className = 'archive-card';
    link.href = season.url;

    const title = document.createElement('strong');
    title.textContent = pick(season.name, season.nameZh);
    link.append(title);

    const note = pick(season.note ?? '', season.noteZh ?? season.note ?? '');
    if (note) {
      const sub = document.createElement('span');
      sub.textContent = note;
      link.append(sub);
    }

    const cta = document.createElement('em');
    cta.textContent = pick('Open 3D replays →', '打开 3D 回放 →');
    link.append(cta);

    list.append(link);
  }

  container.replaceChildren(heading, list);
}

/** Phones can't fit the shared screen, so there "Play now" starts a solo match (same query as `.phone-only`). */
const onPhone = window.matchMedia('(pointer: coarse) and (max-width: 719px), (pointer: coarse) and (max-height: 519px)');

function syncPlayLinks(): void {
  const query = new URLSearchParams(onPhone.matches ? { solo: '1' } : {});
  // `?lang=` is not saved, so hand the current language on to the game
  if (new URLSearchParams(location.search).has('lang')) query.set('lang', getLocale());
  const href = `${onPhone.matches ? '/controller.html' : '/play'}${query.size ? `?${query}` : ''}`;
  document.querySelectorAll<HTMLAnchorElement>('a.play').forEach((a) => (a.href = href));
}

initI18n();
mountTrailer();
syncTab();
syncLanguage();
onLocaleChange(syncLanguage);
onPhone.addEventListener('change', syncPlayLinks);
byId('lang').addEventListener('click', () => toggleLocale());
window.addEventListener('hashchange', () => {
  syncTab();
  window.scrollTo(0, 0);
});
document.documentElement.classList.remove('lang-pending');
