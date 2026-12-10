import { AiManager } from '../ai';
import { ARENA_MAPS } from '../arena';
import { AudioVolumes, SoundEffects } from '../audio';
import { GameEngine } from '../engine';
import { renderDeviceSvg } from '../input/gamepadProfiles';
import { GestureController } from '../input/gesture';
import { InputManager } from '../input/inputManager';
import { BREED_ORDER, BREEDS, drawCatPortrait } from '../render/cat';
import { Render3DController } from '../render3d/controller';
import { QualityPreset } from '../render3d/prefs';
import { readStorage, readStorageJson, writeStorage, writeStorageJson } from '../storage';
import { CatBreed, InputDeviceSelection, PlayerId } from '../types';
import { byId, setSwitch } from './dom';
import { renderHowToPlay } from './howToPlay';
import { Hud } from './hud';
import { drawMapPreview } from './mapPreview';
import { MAX_PLAYER_SLOTS, PLAYER_COLORS, PLAYER_IDS } from './players';

const BREEDS_STORAGE_KEY = 'kitty_brawl_breeds_v1';
const TELEMETRY_STORAGE_KEY = 'kitty_brawl_show_telemetry';
const MENU_TAB_STORAGE_KEY = 'kitty_brawl_menu_tab';

/** Pause-menu sections, in nav order (Q/E and LB/RB or SL/SR cycle through these). */
export const MENU_TABS = ['fighters', 'controllers', 'arena', 'options', 'howto'] as const;
export type MenuTab = (typeof MENU_TABS)[number];
const MENU_TAB_TITLES: Record<MenuTab, string> = {
  fighters: 'Fighters',
  controllers: 'Controllers',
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
    b === 'maine-coon'
      ? 'mocha'
      : b === 'ragdoll'
        ? 'coco'
        : b === 'american-shorthair'
          ? 'momo'
          : b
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
  openModal: (which: 'settings') => void;
  closeModals: () => void;
  isModalOpen: () => boolean;
  onTabChange?: (tab: MenuTab) => void;
  onMenuClose?: () => void;
}

/** Tabbed pause menu: Fighters (up to 6 player slots), Controllers, Arena, Options, How to Play. */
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
  private readonly devicePopover = byId('slot-device-popover');

  private open = false;
  private tab: MenuTab = 'fighters';
  /** Player whose cat the Fighters roster currently assigns. */
  private rosterPid: PlayerId = 0;
  private popoverPid: PlayerId | null = null;
  private slotDeviceBtns = new Map<PlayerId, HTMLButtonElement>();
  private padPrev = new Map<number, boolean[]>();

  constructor(private readonly deps: PauseMenuDeps) {
    const { engine, input } = deps;

    const savedBreeds = loadBreeds();
    savedBreeds?.forEach((breed, id) => engine.setBreed(id as PlayerId, breed));

    byId('btn-menu').addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      this.openMenu();
    });
    byId('btn-resume').addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => {
      if (e.target === this.root) this.close();
      else if (
        this.popoverPid !== null &&
        !this.devicePopover.contains(e.target as Node)
      ) {
        this.closeDevicePopover();
      }
    });
    byId('btn-restart').addEventListener('click', () => {
      engine.resetRound(false);
      this.close();
    });
    byId('btn-reset-match-menu').addEventListener('click', () => {
      engine.resetRound(true);
      this.close();
    });

    input.onChange(() => {
      if (this.open) {
        this.renderPlayerSlots();
        this.refreshHowTo();
        if (this.popoverPid !== null) {
          this.closeDevicePopover();
        }
      }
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

  getTab(): MenuTab {
    return this.tab;
  }

  openToTab(tab: MenuTab): void {
    this.setTab(tab);
    if (!this.open) this.openMenu();
  }

  toggle(): void {
    if (this.deps.isModalOpen()) return;
    if (this.open) this.close();
    else this.openMenu();
  }

  close(): void {
    this.closeDevicePopover();
    if (this.deps.isModalOpen()) this.deps.closeModals();
    this.open = false;
    this.root.classList.add('hidden');
    this.deps.engine.paused = false;
    this.deps.input.inputBlocked = false;
    this.deps.onMenuClose?.();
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

  /** Re-renders Fighters slots (e.g. when AI mode changes externally). */
  refreshFighters(): void {
    if (this.open) {
      this.renderFighters();
      this.renderScoreboard();
    }
  }

  /** Called every frame while open: LB/RB (or SL/SR on Joy-Con) cycle tabs; pulses active player device pills. */
  update(): void {
    if (!this.open || this.deps.isModalOpen() || this.deps.input.isCapturing()) return;

    // Subtle live pulse on Fighters player slot device buttons when that player's controller is active
    if (this.tab === 'fighters' && this.slotDeviceBtns.size > 0) {
      const pads = this.deps.input.getConnectedGamepads();
      for (const [pid, btn] of this.slotDeviceBtns) {
        const dev = this.deps.input.getPlayerDevice(pid);
        const active =
          dev.kind === 'gamepad' &&
          Boolean(pads.find((p) => p.index === dev.gamepadIndex)?.isActive);
        btn.classList.toggle('live-pulse', active);
      }
    }

    const pads = this.deps.input.getAllLiveGamepads();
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
    this.closeDevicePopover();
    this.renderFighters();
    this.renderMapGrid();
    this.refreshHowTo();
    this.syncQualitySeg();
    this.renderScoreboard();
    this.deps.onTabChange?.(this.tab);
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

  setTab(tab: MenuTab): void {
    this.closeDevicePopover();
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
    this.deps.onTabChange?.(tab);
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
      byId(id).addEventListener('click', () => this.setTab('controllers'));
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
    const { engine, input, ai } = this.deps;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.playerSlots.innerHTML = '';
    this.slotDeviceBtns.clear();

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
          this.closeDevicePopover();
          ai.setAi(id, wantAi ? ai.getLastDifficulty(id) : null);
          this.renderFighters();
          this.renderScoreboard();
        });
        return btn;
      };
      ctrlSeg.append(makeCtrlBtn('Human', false), makeCtrlBtn('🤖 AI', true));

      // Sub-row: AI difficulty (if AI) OR interactive Input Device selector button (if Human)
      let subControl: HTMLElement;
      if (isAi) {
        const diffSeg = document.createElement('div');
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
        subControl = diffSeg;
      } else {
        const summary = input.getPlayerDeviceSummary(id);
        const devBtn = document.createElement('button');
        devBtn.type = 'button';
        devBtn.className =
          'slot-device-btn' +
          (summary.kind === 'gamepad' ? ' is-pad' : '') +
          (!summary.connected ? ' is-offline' : '') +
          (this.popoverPid === id ? ' open' : '');
        devBtn.style.setProperty('--dev-accent', summary.accentColor);
        devBtn.title = `Input: ${summary.label} — click to switch device`;
        devBtn.innerHTML = `
          <span class="slot-device-icon">${renderDeviceSvg(summary.svgKind, 18)}</span>
          <span class="slot-device-label">${summary.shortLabel}</span>
          <span class="slot-device-caret">▾</span>
        `;
        devBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.popoverPid === id) {
            this.closeDevicePopover();
          } else {
            this.openDevicePopover(id, devBtn);
          }
        });
        this.slotDeviceBtns.set(id, devBtn);
        subControl = devBtn;
      }

      const meta = document.createElement('div');
      meta.className = 'slot-meta';
      const wins = document.createElement('span');
      wins.className = 'slot-wins';
      wins.textContent = `★ ${player.wins} win${player.wins === 1 ? '' : 's'}`;
      meta.appendChild(wins);

      slot.append(tag, art, name, ctrlSeg, subControl, meta);

      const selectSlot = () => {
        this.closeDevicePopover();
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

  private openDevicePopover(pid: PlayerId, anchor: HTMLElement): void {
    const { input } = this.deps;
    const pads = input.getConnectedGamepads();
    this.popoverPid = pid;

    this.devicePopover.innerHTML = '';
    this.devicePopover.style.setProperty('--pc', PLAYER_COLORS[pid]);

    const head = document.createElement('div');
    head.className = 'dev-pop-head';
    head.innerHTML = `<span class="dev-pop-badge">P${pid + 1}</span><span>Choose Input Device</span>`;
    this.devicePopover.appendChild(head);

    const list = document.createElement('div');
    list.className = 'dev-pop-list';

    const addOpt = (
      device: InputDeviceSelection,
      svgKind: Parameters<typeof renderDeviceSvg>[0],
      label: string,
      accent: string
    ) => {
      const owner = input.getDeviceOwner(device);
      const selected = owner === pid;
      const ownedByOther = owner !== null && owner !== pid;

      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'dev-pop-item' + (selected ? ' active' : '');
      item.style.setProperty('--opt-accent', accent);
      const rightTag = selected
        ? '<span class="dev-pop-tag active">✓</span>'
        : ownedByOther
          ? `<span class="dev-pop-tag swap" style="--other-pc:${PLAYER_COLORS[owner]}">⇄ P${owner + 1}</span>`
          : '';
      item.innerHTML = `
        <span class="dev-pop-icon">${renderDeviceSvg(svgKind, 20)}</span>
        <span class="dev-pop-label">${label}</span>
        ${rightTag}
      `;
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        input.assignDevice(pid, device);
        this.closeDevicePopover();
      });
      list.appendChild(item);
    };

    addOpt({ kind: 'keyboard', preset: 'wasd' }, 'keyboard-wasd', 'Keyboard (WASD)', '#ffd166');
    addOpt(
      { kind: 'keyboard', preset: 'arrows' },
      'keyboard-arrows',
      'Keyboard (Arrows)',
      '#7dd3fc'
    );

    for (const pad of pads) {
      addOpt(
        {
          kind: 'gamepad',
          gamepadIndex: pad.index,
          preferredId: pad.id,
          preferredName: pad.displayName,
        },
        pad.profile.kind,
        pad.displayName,
        pad.profile.accentColor
      );
    }

    if (pads.length === 0) {
      const tip = document.createElement('div');
      tip.className = 'dev-pop-empty';
      tip.textContent = input.isWebHidSupported()
        ? 'Press any button to wake a standard pad, or connect a Switch / 3rd-party Bluetooth pad below.'
        : 'Connect a Switch / game controller & press any button to wake it';
      list.appendChild(tip);
    }

    if (input.isWebHidSupported()) {
      const hidItem = document.createElement('button');
      hidItem.type = 'button';
      hidItem.className = 'dev-pop-item hid-pair';
      hidItem.innerHTML = `
        <span class="dev-pop-icon">${renderDeviceSvg('switch-pro', 20)}</span>
        <span class="dev-pop-label">+ Connect Switch / 3rd-Party Pad</span>
      `;
      hidItem.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeDevicePopover();
        void input.pairSwitchController(pid);
      });
      list.appendChild(hidItem);
    }

    this.devicePopover.appendChild(list);

    const foot = document.createElement('div');
    foot.className = 'dev-pop-foot';

    const quickJoin = document.createElement('button');
    quickJoin.type = 'button';
    quickJoin.className = 'dev-pop-action accent';
    quickJoin.textContent = '⚡ Press Pad Button';
    quickJoin.addEventListener('click', (e) => {
      e.stopPropagation();
      quickJoin.textContent = 'Press any button on controller…';
      quickJoin.disabled = true;
      input.startCapture(
        (cap) => {
          if (cap.source === 'gamepad') {
            input.assignDevice(pid, { kind: 'gamepad', gamepadIndex: cap.gamepadIndex });
          }
          this.closeDevicePopover();
        },
        () => this.closeDevicePopover()
      );
    });

    const openStudio = document.createElement('button');
    openStudio.type = 'button';
    openStudio.className = 'dev-pop-action';
    openStudio.textContent = '⚙ Configure & Test…';
    openStudio.addEventListener('click', (e) => {
      e.stopPropagation();
      this.closeDevicePopover();
      this.setTab('controllers');
    });

    foot.append(quickJoin, openStudio);
    this.devicePopover.appendChild(foot);

    // Position popover neatly under the clicked button, clamped to viewport
    this.devicePopover.classList.remove('hidden');
    const anchorRect = anchor.getBoundingClientRect();
    const popRect = this.devicePopover.getBoundingClientRect();
    const margin = 12;
    let left = anchorRect.left + anchorRect.width / 2 - popRect.width / 2;
    left = Math.max(margin, Math.min(window.innerWidth - popRect.width - margin, left));
    let top = anchorRect.bottom + 8;
    if (top + popRect.height > window.innerHeight - margin) {
      top = Math.max(margin, anchorRect.top - popRect.height - 8);
    }
    this.devicePopover.style.left = `${Math.round(left)}px`;
    this.devicePopover.style.top = `${Math.round(top)}px`;

    for (const [id, btn] of this.slotDeviceBtns) {
      btn.classList.toggle('open', id === pid);
    }
  }

  public closeDevicePopover(): void {
    if (this.popoverPid === null) return;
    this.popoverPid = null;
    this.devicePopover.classList.add('hidden');
    for (const btn of this.slotDeviceBtns.values()) {
      btn.classList.remove('open');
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
