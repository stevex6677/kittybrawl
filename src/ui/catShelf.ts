import { BREEDS, drawCatPortrait } from '../render/cat';
import { CatBreed } from '../types';
import { el } from './dom';

/** Fills a painted arch with one or more colors side by side. */
export function paintArch(node: HTMLElement, colors: string[]): void {
  const stripes = colors.map((c, i) => `${c} ${(i / colors.length) * 100}% ${((i + 1) / colors.length) * 100}%`);
  node.style.setProperty('--pc', colors[0]);
  node.style.setProperty('--arch', `linear-gradient(90deg, ${stripes.join(', ')})`);
}

/** A cat standing on its named shelf under a painted arch, sized to fit its place in a `.fe-lineup`. */
export function catSpot(breed: CatBreed, color: string, tags: Node[] = []): HTMLElement {
  const spot = el('div', 'fe-spot');
  const cat = el('div', 'fe-cat');
  const cv = el('canvas', 'fe-cat-img');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(260 * dpr);
  cv.height = Math.round(350 * dpr);
  const shelf = el('span', 'fe-cat-shelf');
  shelf.append(el('span', 'fe-cat-name', BREEDS[breed].name));
  const tagRow = el('span', 'fe-cat-tags');
  tagRow.append(...tags);
  cat.append(el('span', 'fe-cat-arch'), cv, shelf, tagRow);
  paintArch(cat, [color]);
  spot.append(cat);
  drawCatPortrait(cv, breed, color, '#ffffff');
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
