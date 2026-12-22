import { BREEDS, drawCatPortrait } from '../render/cat';
import { CatBreed } from '../types';
import { el } from './dom';

/** Fills a painted arch with one or more colors side by side. */
export function paintArch(node: HTMLElement, colors: string[]): void {
  const stripes = colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`);
  node.style.setProperty('--pc', colors[0]);
  node.style.setProperty('--arch', `linear-gradient(90deg, ${stripes.join(', ')})`);
}

const portraitDraws = new WeakMap<Element, () => void>();
let portraitSizes: ResizeObserver | null = null;

/**
 * Keeps a portrait canvas as sharp as the screen allows: its pixels follow the size it is shown at, which
 * runs from a small lobby shelf to a winner filling half the screen.
 */
export function drawSharpPortrait(cv: HTMLCanvasElement, breed: CatBreed, color: string, accent: string, time = 0): void {
  const draw = () => drawCatPortrait(cv, breed, color, accent, time);
  portraitDraws.set(cv, draw);
  draw();
  portraitSizes ??= new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const canvas = target as HTMLCanvasElement;
      if (!canvas.isConnected) {
        portraitSizes!.unobserve(canvas);
        continue;
      }
      // Picked cats are scaled up by 5%
      const scale = Math.min(window.devicePixelRatio || 1, 2) * 1.05;
      const width = Math.round(canvas.clientWidth * scale);
      const height = Math.round(canvas.clientHeight * scale);
      if (!width || !height || (width === canvas.width && height === canvas.height)) continue;
      canvas.width = width;
      canvas.height = height;
      portraitDraws.get(canvas)?.();
    }
  });
  portraitSizes.observe(cv);
}

/** A cat standing on its named shelf under a painted arch, sized to fit its place in a `.fe-lineup`. */
export function catSpot(breed: CatBreed, color: string, tags: Node[] = []): HTMLElement {
  const spot = el('div', 'fe-spot');
  const cat = el('div', 'fe-cat');
  const cv = el('canvas', 'fe-cat-img');
  cv.width = 260;
  cv.height = 350;
  const shelf = el('span', 'fe-cat-shelf');
  shelf.append(el('span', 'fe-cat-name', BREEDS[breed].name));
  const tagRow = el('span', 'fe-cat-tags');
  tagRow.append(...tags);
  cat.append(el('span', 'fe-cat-arch'), cv, shelf, tagRow);
  paintArch(cat, [color]);
  spot.append(cat);
  drawSharpPortrait(cv, breed, color, '#ffffff');
  return spot;
}

export function catTag(text: string, color: string, locked: boolean): HTMLElement {
  const tag = el('span', 'fe-tag' + (locked ? ' locked' : ''), text);
  tag.style.setProperty('--pc', color);
  return tag;
}

/** Spreads a line-up over staggered shelves; a short last row centers itself. */
export function shapeLineup(host: HTMLElement, count: number, rows: number): void {
  host.style.setProperty('--rows', String(rows));
  host.style.setProperty('--cols', String(Math.max(1, Math.ceil(count / rows))));
}
