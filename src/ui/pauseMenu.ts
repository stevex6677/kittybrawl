import { AiManager } from '../ai';
import { ARENA_MAPS } from '../arena';
import { AudioVolumes, SoundEffects } from '../audio';
import { GameEngine } from '../engine';
import { GestureController } from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { BREED_ORDER, BREEDS, drawCatPortrait } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { QualityPreset } from '../render3d/prefs';
import { readStorage, readStorageJson, writeStorage, writeStorageJson } from '../storage';
import { CatBreed, PlayerId } from '../types';
import { byId, setSwitch } from './dom';
import { renderHowToPlay } from './howToPlay';
import { Hud } from './hud';
import { drawMapPreview } from './mapPreview';
import { MAX_PLAYER_SLOTS, PLAYER_COLORS, PLAYER_IDS } from './players';

const BREEDS_STORAGE_KEY = 'kitty_brawl_breeds_v1';
const TELEMETRY_STORAGE_KEY = 'kitty_brawl_show_telemetry';
const MENU_TAB_STORAGE_KEY = 'kitty_brawl_menu_tab';

/** Pause-menu sections, in nav order (Q/E and LB/RB cycle through these). */
const MENU_TABS = ['fighters', 'arena', 'options', 'howto'] as const;
type MenuTab = (typeof MENU_TABS)[number];
const MENU_TAB_TITLES: Record<MenuTab, string> = {
  fighters: 'Fighters',
  arena: 'Arena',
  options: 'Options',
  howto: 'How to Play',
};

const AUDIO_SLIDERS: [keyof AudioVolumes, string][] = [
  ['music', 'Music'],
  ['sfx', 'Effects'],
  ['voice', 'Cat voices'],
  ['ambience', 'Ambience'],
];

/** Saved cat choice per player, or null if missing/invalid. */
function loadBreeds(): CatBreed[] | null {
  const parsed = readStorageJson(BREEDS_STORAGE_KEY);
  if (!Array.isArray(parsed) || parsed.length !== PLAYER_IDS.length) return null;
  const migrated = parsed.map((b) =>
    b === 'maine-coon' ? 'mocha' : b === 'ragdoll' ? 'coco' : b
  );
  if (migrated.every((b): b is CatBreed => BREED_ORDER.includes(b as CatBreed))) {
    return migrated;
  }
  return null;
}

export interface PauseMenuDeps {
  engine: GameEngine;
  input: InputManager;
  audio: SoundEffects;
  gesture: GestureController;
  render3d: Render3DController;
  hud: Hud;
  ai: AiManager;
  openModal: (which: 'settings' | 'controls') => void;
  closeModals: () => void;
  isModalOpen: () => boolean;
}

/** Tabbed pause menu: Fighters (up to 6 player slots), Arena, Options, How to Play. */
export class PauseMenu {
  private readonly root = byId('pause-menu');
  private readonly pageTitle = byId('gm-page-title');
  private readonly scoreboard = byId('menu-score');
  private readonly playerSlots = byId('player-slots');
  private readonly roster = byId('breed-picker');
  private readonly rosterTarget = byId('roster-target');
  private readonly rosterBio = byId('roster-bio');
  private readonly mapGrid = byId('map-grid');
  private readonly qualitySeg = byId('quality-seg');
  private readonly howTo = byId('controls-hint-bar');
  private readonly menuTip = byId('menu-tip');

  private open = false;
  private tab: MenuTab = 'fighters';
  /** Player whose cat the Fighters roster currently assigns. */
  private rosterPid: PlayerId = 0;
  private padPrev = new Map<number, boolean[]>();

  constructor(private readonly deps: PauseMenuDeps) {
    const { engine } = deps;

    const savedBreeds = loadBreeds();
    savedBreeds?.forEach((breed, id) => engine.setBreed(id as PlayerId, breed));

    byId('btn-menu').addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.openMenu();
    });
    byId('btn-resume').addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
    });
    byId('btn-restart').addEventListener('click', () => {
      engine.resetRound(false);
      this.close();
    });
    byId('btn-reset-match-menu').addEventListener('click', () => {
      engine.resetRound(true);
      this.close();
    });

    this.initTabs();
    this.initOptions();
    this.renderMapGrid();
    this.refreshHowTo();
    window.setTimeout(() => this.menuTip.classList.add('faded'), 4500);
  }

  isOpen(): boolean {
    return this.open;
  }

  toggle(): void {
    if (this.deps.isModalOpen()) return;
    if (this.open) this.close();
    else this.openMenu();
  }

  close(): void {
    if (this.deps.isModalOpen()) this.deps.closeModals();
    this.open = false;
    this.root.classList.add('hidden');
    this.deps.engine.paused = false;
    this.deps.input.inputBlocked = false;
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  /** Q/E keys from the global key handler. */
  cycleTab(dir: 1 | -1): void {
    const i = MENU_TABS.indexOf(this.tab);
    this.setTab(MENU_TABS[(i + dir + MENU_TABS.length) % MENU_TABS.length]);
  }

  /** Re-renders the How to Play page (bindings, settings or gesture mode changed). */
  refreshHowTo(): void {
    const { engine, input, gesture } = this.deps;
    renderHowToPlay(this.howTo, engine, input, gesture);
  }

  /** Called every frame while open: LB/RB cycle tabs (Start/+ resume is handled by the main loop). */
  update(): void {
    if (!this.open || this.deps.isModalOpen() || this.deps.input.isCapturing()) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const prev = this.padPrev.get(gp.index);
      const now = gp.buttons.map((b) => b.pressed);
      this.padPrev.set(gp.index, now);
      // First frame after opening only records state, so the press that opened the menu is ignored
      if (!prev) continue;
      const edge = (b: number) => now[b] && !prev[b];
      if (edge(4)) this.cycleTab(-1);
      if (edge(5)) this.cycleTab(1);
    }
  }

  private openMenu(): void {
    const { engine, input } = this.deps;
    this.open = true;
    engine.paused = true;
    input.inputBlocked = true;
    this.padPrev.clear();
    this.renderFighters();
    this.renderMapGrid();
    this.refreshHowTo();
    this.syncQualitySeg();
    this.renderScoreboard();
    this.root.classList.remove('hidden');
    this.menuTip.classList.add('faded');
  }

  // ---------------------------------------------------------------------------
  // Tabs
  // ---------------------------------------------------------------------------

  private initTabs(): void {
    const saved = readStorage(MENU_TAB_STORAGE_KEY) as MenuTab | null;
    if (saved && MENU_TABS.includes(saved)) this.tab = saved;
    this.root.querySelectorAll<HTMLButtonElement>('[data-menu-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.setTab(btn.dataset.menuTab as MenuTab);
        btn.blur();
      });
    });
    this.setTab(this.tab);
  }

  private setTab(tab: MenuTab): void {
    this.tab = tab;
    this.root.querySelectorAll<HTMLElement>('[data-menu-tab]').forEach((btn) => {
      const on = btn.dataset.menuTab === tab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    this.root.querySelectorAll<HTMLElement>('[data-menu-page]').forEach((page) => {
      page.classList.toggle('active', page.dataset.menuPage === tab);
    });
    this.pageTitle.textContent = MENU_TAB_TITLES[tab];
    writeStorage(MENU_TAB_STORAGE_KEY, tab);
  }

  // ---------------------------------------------------------------------------
  // Options page
  // ---------------------------------------------------------------------------

  private initOptions(): void {
    const { audio, render3d, hud, openModal } = this.deps;

    const btnMute = byId<HTMLButtonElement>('btn-mute');
    setSwitch(btnMute, !audio.muted);
    btnMute.addEventListener('click', () => {
      audio.muted = !audio.muted;
      setSwitch(btnMute, !audio.muted);
      btnMute.blur();
    });
    this.renderAudioSliders();

    let showTelemetry = readStorage(TELEMETRY_STORAGE_KEY) === '1';
    const btnTelemetry = byId<HTMLButtonElement>('btn-telemetry');
    const applyTelemetry = () => {
      setSwitch(btnTelemetry, showTelemetry);
      hud.setTelemetryVisible(showTelemetry);
    };
    applyTelemetry();
    btnTelemetry.addEventListener('click', () => {
      showTelemetry = !showTelemetry;
      writeStorage(TELEMETRY_STORAGE_KEY, showTelemetry ? '1' : '0');
      applyTelemetry();
    });

    this.syncQualitySeg();
    render3d.onChange(() => this.syncQualitySeg());
    this.qualitySeg.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      btn.addEventListener('click', () => {
        render3d.setQuality(btn.dataset.quality as QualityPreset);
        btn.blur();
      });
    });

    byId('btn-settings').addEventListener('click', () => openModal('settings'));
    for (const id of ['btn-controls', 'btn-controls-howto']) {
      byId(id).addEventListener('click', () => openModal('controls'));
    }
  }

  private renderAudioSliders(): void {
    const host = byId('audio-sliders');
    const { audio } = this.deps;
    const volumes = audio.getVolumes();
    host.innerHTML = '';
    for (const [key, label] of AUDIO_SLIDERS) {
      const row = document.createElement('label');
      row.className = 'audio-slider';
      const name = document.createElement('span');
      name.textContent = label;
      const input = document.createElement('input');
      input.type = 'range';
      input.min = '0';
      input.max = '100';
      input.value = String(Math.round(volumes[key] * 100));
      input.addEventListener('input', () => audio.setVolume(key, Number(input.value) / 100));
      // Don't let arrow keys on a focused slider also drive the game
      input.addEventListener('change', () => input.blur());
      row.append(name, input);
      host.append(row);
    }
  }

  private syncQualitySeg(): void {
    const q = this.deps.render3d.getQuality();
    this.qualitySeg.querySelectorAll<HTMLButtonElement>('[data-quality]').forEach((btn) => {
      const on = btn.dataset.quality === q;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
  }

  // ---------------------------------------------------------------------------
  // Fighters page
  // ---------------------------------------------------------------------------

  private setBreed(id: PlayerId, breed: CatBreed): void {
    const { engine } = this.deps;
    engine.setBreed(id, breed);
    writeStorageJson(BREEDS_STORAGE_KEY, engine.breeds);
  }

  private renderScoreboard(): void {
    const { engine } = this.deps;
    this.scoreboard.innerHTML = '';
    engine.players.forEach((p, i) => {
      const chip = document.createElement('div');
      chip.className = 'gm-score-chip';
      chip.style.setProperty('--pc', PLAYER_COLORS[i]);
      chip.title = `${BREEDS[engine.breeds[i]].name}${p.isAi ? ' (AI)' : ''} — ${p.wins} round win${p.wins === 1 ? '' : 's'}`;
      const tag = document.createElement('span');
      tag.className = 'gm-score-tag';
      tag.textContent = p.isAi ? `P${i + 1} AI` : `P${i + 1}`;
      const wins = document.createElement('span');
      wins.className = 'gm-score-wins';
      wins.textContent = String(p.wins);
      chip.append(tag, wins);
      this.scoreboard.appendChild(chip);
    });
  }

  private renderFighters(): void {
    if (this.rosterPid >= this.deps.engine.players.length) this.rosterPid = 0;
    this.renderPlayerSlots();
    this.renderRoster();
  }

  /** Active players first, then locked placeholders up to MAX_PLAYER_SLOTS. */
  private renderPlayerSlots(): void {
    const { engine, hud, ai } = this.deps;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.playerSlots.innerHTML = '';
    for (let i = 0; i < MAX_PLAYER_SLOTS; i++) {
      if (i >= engine.players.length) {
        const locked = document.createElement('button');
        locked.type = 'button';
        locked.style.setProperty('--pc', PLAYER_COLORS[i]);
        locked.className = 'player-slot locked';
        locked.disabled = true;
        locked.title = 'More players coming soon';
        const tag = document.createElement('div');
        tag.className = 'slot-tag';
        tag.textContent = `P${i + 1}`;
        const empty = document.createElement('div');
        empty.className = 'slot-empty';
        empty.innerHTML = '<span class="slot-empty-icon">+</span><span>Coming soon</span>';
        locked.append(tag, empty);
        this.playerSlots.appendChild(locked);
        continue;
      }

      const id = i as PlayerId;
      const player = engine.players[id];
      const breed = engine.breeds[id];
      const aiDiff = ai.getDifficulty(id);
      const isAi = aiDiff !== null;
      const picking = id === this.rosterPid;

      const slot = document.createElement('div');
      slot.role = 'button';
      slot.tabIndex = 0;
      slot.style.setProperty('--pc', PLAYER_COLORS[i]);
      slot.className =
        'player-slot' +
        (picking ? ' picking' : '') +
        (isAi ? ` is-ai is-ai-${aiDiff}` : '');
      slot.setAttribute('aria-pressed', String(picking));
      slot.title = `Choose a cat for P${i + 1}`;

      const tag = document.createElement('div');
      tag.className = 'slot-tag';
      tag.textContent = isAi ? `P${i + 1} · ${aiDiff === 'easy' ? 'EASY' : 'AI'}` : `P${i + 1}`;

      const art = document.createElement('div');
      art.className = 'slot-art';
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(160 * dpr);
      canvas.height = Math.round(137 * dpr);
      drawCatPortrait(canvas, breed, player.color, player.accentColor, id * 1.3);
      art.appendChild(canvas);

      const name = document.createElement('div');
      name.className = 'slot-name';
      name.textContent = BREEDS[breed].name;

      // Human / AI controller segmented toggle
      const ctrlSeg = document.createElement('div');
      ctrlSeg.className = 'slot-ctrl-seg';
      ctrlSeg.setAttribute('role', 'radiogroup');
      ctrlSeg.setAttribute('aria-label', `P${i + 1} controller`);
      const makeCtrlBtn = (label: string, wantAi: boolean) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = isAi === wantAi;
        btn.className = 'slot-ctrl-btn' + (active ? ' active' : '') + (wantAi ? ' ai' : '');
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(active));
        btn.textContent = label;
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          ai.setAi(id, wantAi ? ai.getLastDifficulty(id) : null);
          this.renderFighters();
          this.renderScoreboard();
        });
        return btn;
      };
      ctrlSeg.append(makeCtrlBtn('Human', false), makeCtrlBtn('🤖 AI', true));

      // AI difficulty sub-toggle (Easy / Smart) shown when AI is active
      let diffSeg: HTMLDivElement | null = null;
      if (isAi) {
        diffSeg = document.createElement('div');
        diffSeg.className = 'slot-diff-seg';
        diffSeg.setAttribute('role', 'radiogroup');
        diffSeg.setAttribute('aria-label', `P${i + 1} AI difficulty`);
        const makeDiffBtn = (label: string, diff: 'easy' | 'smart') => {
          const btn = document.createElement('button');
          btn.type = 'button';
          const active = aiDiff === diff;
          btn.className = `slot-diff-btn ${diff}` + (active ? ' active' : '');
          btn.setAttribute('role', 'radio');
          btn.setAttribute('aria-checked', String(active));
          btn.textContent = label;
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            ai.setAi(id, diff);
            this.renderFighters();
            this.renderScoreboard();
          });
          return btn;
        };
        diffSeg.append(makeDiffBtn('Easy', 'easy'), makeDiffBtn('Smart', 'smart'));
      }

      const meta = document.createElement('div');
      meta.className = 'slot-meta';
      const inputLabel = document.createElement('span');
      inputLabel.className = 'slot-input';
      inputLabel.textContent = isAi
        ? aiDiff === 'easy'
          ? '🤖 Easy'
          : '🤖 Smart'
        : hud.inputLabel(id);
      const wins = document.createElement('span');
      wins.className = 'slot-wins';
      wins.textContent = `★ ${player.wins}`;
      meta.append(inputLabel, wins);

      if (diffSeg) slot.append(tag, art, name, ctrlSeg, diffSeg, meta);
      else slot.append(tag, art, name, ctrlSeg, meta);
      const selectSlot = () => {
        this.rosterPid = id;
        this.renderFighters();
      };
      slot.addEventListener('click', selectSlot);
      slot.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          selectSlot();
        }
      });
      this.playerSlots.appendChild(slot);
    }
  }

  /** One card per breed, tagged with every player who picked it; clicking assigns it to the picking player. */
  private renderRoster(): void {
    const { engine } = this.deps;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pid = this.rosterPid;
    const target = engine.players[pid];
    const color = PLAYER_COLORS[pid];

    const targetDiff = engine.players[pid].aiDifficulty;
    const targetLabel = targetDiff
      ? `P${pid + 1} (${targetDiff === 'easy' ? 'Easy AI' : 'Smart AI'})`
      : `P${pid + 1}`;
    this.rosterTarget.textContent = `Choosing for ${targetLabel}`;
    this.rosterTarget.style.setProperty('--pc', color);
    this.roster.style.setProperty('--pc', color);
    this.rosterBio.style.setProperty('--pc', color);
    this.roster.innerHTML = '';

    const showBio = (breed: CatBreed) => {
      const name = document.createElement('strong');
      name.textContent = BREEDS[breed].name;
      this.rosterBio.replaceChildren(name, document.createTextNode(BREEDS[breed].blurb));
    };
    showBio(engine.breeds[pid]);

    for (const breed of BREED_ORDER) {
      const look = BREEDS[breed];
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'roster-card' + (engine.breeds[pid] === breed ? ' active' : '');
      card.title = look.blurb;

      const pips = document.createElement('div');
      pips.className = 'roster-pips';
      engine.breeds.forEach((b, owner) => {
        if (b !== breed) return;
        const pip = document.createElement('span');
        pip.className = 'roster-pip';
        pip.style.setProperty('--pc', PLAYER_COLORS[owner]);
        pip.textContent = `P${owner + 1}`;
        pips.appendChild(pip);
      });

      const canvas = document.createElement('canvas');
      canvas.width = Math.round(140 * dpr);
      canvas.height = Math.round(120 * dpr);
      drawCatPortrait(canvas, breed, target.color, target.accentColor, pid * 1.3);

      const name = document.createElement('div');
      name.className = 'roster-name';
      name.textContent = look.name;

      card.append(pips, canvas, name);
      card.addEventListener('mouseenter', () => showBio(breed));
      card.addEventListener('mouseleave', () => showBio(engine.breeds[this.rosterPid]));
      card.addEventListener('click', () => {
        this.setBreed(this.rosterPid, breed);
        this.renderFighters();
        this.renderScoreboard();
      });
      this.roster.appendChild(card);
    }
  }

  // ---------------------------------------------------------------------------
  // Arena page
  // ---------------------------------------------------------------------------

  private renderMapGrid(): void {
    const { engine } = this.deps;
    this.mapGrid.innerHTML = '';
    for (const m of ARENA_MAPS) {
      const card = document.createElement('button');
      card.className = 'map-card' + (m.id === engine.arena.id ? ' active' : '');
      card.appendChild(drawMapPreview(m));
      const name = document.createElement('div');
      name.className = 'map-card-name';
      name.textContent = m.name;
      card.appendChild(name);
      card.addEventListener('click', () => {
        engine.setArena(m.id);
        this.renderMapGrid();
      });
      this.mapGrid.appendChild(card);
    }
  }
}
