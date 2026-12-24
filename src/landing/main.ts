import { BREED_STATS } from '../breedStats';
import { getLocale, initI18n, isZh, onLocaleChange, skillName, toggleLocale } from '../i18n';
import { BREED_SKILLS } from '../skills';
import { ROSTER, TRAILER_YOUTUBE_ID, type RosterCat } from './content';
import { renderTournamentView } from './tournamentView';

const byId = (id: string) => document.getElementById(id)!;
const pick = (en: string, zh: string) => (isZh() ? zh : en);

/* ---------- Language: English is in the markup, Chinese in data-zh / data-zh-alt ---------- */

const englishText = new Map<HTMLElement, string>();
const englishAlt = new Map<HTMLImageElement, string>();
document.querySelectorAll<HTMLElement>('[data-zh]').forEach((el) => englishText.set(el, el.textContent!));
document.querySelectorAll<HTMLImageElement>('[data-zh-alt]').forEach((el) => englishAlt.set(el, el.alt));

function syncLanguage(): void {
  for (const [el, en] of englishText) el.textContent = pick(en, el.dataset.zh!);
  for (const [img, en] of englishAlt) img.alt = pick(en, img.dataset.zhAlt!);
  const lang = byId('lang');
  lang.textContent = pick('中文', 'English');
  lang.lang = pick('zh-CN', 'en');
  roster.setAttribute('aria-label', pick('Cats', '猫咪'));
  document.title = pick('Kitty Brawl: a couch party brawler with cats', 'Kitty Brawl：猫咪派对乱斗');
  showCat(selected);
  renderTournamentView();
  syncPlayLinks();
}

/* ---------- Showing the page: only once its fonts are in, so the lettering never changes under the reader ---------- */

/** Same as the delay of `.page-pending` in style.css. */
const PENDING_MS = 4000;
const page = document.documentElement;

/** The display face comes in slices of a few hundred characters: fetches those the headings and buttons need. */
async function loadChineseFace(): Promise<void> {
  await import('@fontsource/zcool-kuaile/400.css');
  const loud = [...document.body.querySelectorAll<HTMLElement>('*')].filter(
    (el) => el.childElementCount < el.childNodes.length && getComputedStyle(el).fontFamily.includes('Lilita One')
  );
  await document.fonts.load("400 1em 'ZCOOL KuaiLe'", loud.map((el) => el.textContent).join(''));
}

async function showPage(waitMs: number): Promise<void> {
  if (isZh() && !page.classList.contains('zh-face')) {
    if (waitMs > 0) page.classList.add('page-pending');
    const inTime = await Promise.race([
      loadChineseFace().then(() => true, () => false),
      new Promise<boolean>((resolve) => window.setTimeout(() => resolve(false), waitMs)),
    ]);
    // Too late: this visit keeps the system font
    if (inTime) page.classList.add('zh-face');
  }
  page.classList.remove('page-pending');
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

/** `?lang=` is not saved, so hand the current language on to the game. On phones `/play` first asks: solo or full game. */
function syncPlayLinks(): void {
  const href = new URLSearchParams(location.search).has('lang') ? `/play?lang=${getLocale()}` : '/play';
  document.querySelectorAll<HTMLAnchorElement>('a.play:not([data-replay])').forEach((a) => (a.href = href));
}

initI18n();
mountTrailer();
syncTab();
syncLanguage();
onLocaleChange(() => {
  syncLanguage();
  void showPage(PENDING_MS);
});
byId('lang').addEventListener('click', () => toggleLocale());
window.addEventListener('hashchange', () => {
  syncTab();
  window.scrollTo(0, 0);
});
void showPage(PENDING_MS - performance.now());
