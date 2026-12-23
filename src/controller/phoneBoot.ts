import { bootTips, t } from '../i18n';
import { BREED_ORDER } from '../render/cat';
import { loadPicture } from '../ui/loadPicture';
import { catPortrait, MAP_PHOTOS } from './pictures';

/** Long enough to read as a screen, not a flash. */
const MIN_MS = 1200;
/** The 3D part may finish later, behind the VS screen; a slow network must not lock the menus. */
const MAX_3D_MS = 20_000;
const FADE_MS = 300;

const PICTURES = [
  '/ui/mobile/title-keyart.webp', '/ui/menu-bg.webp', '/ui/logo.webp', '/ui/cat-wall.webp', '/ui/shelf.webp',
  '/ui/mystery-box.webp', ...MAP_PHOTOS, ...BREED_ORDER.map(catPortrait),
];

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/**
 * The loading screen before the title, like the big screen's. Everything the menus show is loaded and
 * unpacked behind it, so no picture ever arrives after its screen.
 */
export async function runPhoneBoot(prepare3d?: (progress: (f: number) => void) => Promise<unknown>): Promise<void> {
  const boot = document.getElementById('pad-boot')!;
  const bar = boot.querySelector<HTMLElement>('.load-bar i')!;
  const status = boot.querySelector<HTMLElement>('.pad-boot-status')!;
  const percent = boot.querySelector<HTMLElement>('.pad-boot-pct')!;
  const tips = bootTips();
  // The first tip is about buying a controller
  boot.querySelector<HTMLElement>('.pad-boot-tip')!.innerHTML = tips[1 + Math.floor(Math.random() * (tips.length - 1))];

  const parts: { weight: number; done: number }[] = [];
  const part = (weight: number) => {
    const entry = { weight, done: 0 };
    parts.push(entry);
    return (done: number) => {
      entry.done = done;
      const share = parts.reduce((sum, p) => sum + p.weight * p.done, 0) / parts.reduce((sum, p) => sum + p.weight, 0);
      bar.style.width = percent.textContent = `${Math.floor(share * 100)}%`;
    };
  };

  const pictures = part(3);
  const music = part(1);
  const picture3d = prepare3d && part(5);
  status.textContent = t('boot.art');
  let loaded = 0;
  const start = performance.now();
  await Promise.all([
    ...PICTURES.map((url) => loadPicture(url).then(() => pictures(++loaded / PICTURES.length))),
    // Into the browser's cache, for when the first tap turns the sound on
    fetch('/audio/music/menu.mp3').then((res) => res.arrayBuffer()).catch(() => {}).then(() => music(1)),
    prepare3d &&
      Promise.race([
        prepare3d((f) => {
          status.textContent = t('boot.engine');
          picture3d!(f);
        }).catch(() => {}), // the match tries again, and reports it if it fails there too
        sleep(MAX_3D_MS),
      ]).then(() => picture3d!(1)),
  ]);
  status.textContent = t('boot.ready');
  await sleep(MIN_MS - (performance.now() - start));
  boot.classList.add('done');
  await sleep(FADE_MS);
  boot.remove();
}
