import { ARENA_MAPS } from '../arena';
import { arenaName, t } from '../i18n';

export const mapName = (map: string): string => arenaName(map, ARENA_MAPS.find((m) => m.id === map)?.name ?? '');

export const LOAD_BAR = '<div class="load-bar"><i></i></div>';

export function setLoadBar(host: HTMLElement, progress: number): void {
  host.querySelector<HTMLElement>('.load-bar i')!.style.width = `${Math.round(progress * 100)}%`;
}

/** Photo and name of a map while it loads, instead of an empty or frozen picture. */
export class MapCover {
  public readonly el = document.createElement('div');

  constructor(private readonly photo: (map: string) => string) {
    this.el.className = 'map-cover';
    this.el.innerHTML = `<i></i><b></b><span></span>${LOAD_BAR}`;
  }

  public set(map: string, progress: number, note = t('arena.preparing')): void {
    const [photo, name, noteEl] = this.el.children as unknown as HTMLElement[];
    if (this.el.dataset.map !== map) {
      this.el.dataset.map = map;
      photo.style.backgroundImage = `url(${this.photo(map)})`;
    }
    name.textContent = mapName(map);
    noteEl.textContent = note;
    setLoadBar(this.el, progress);
  }
}
