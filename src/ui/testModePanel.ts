import { AiManager } from '../ai';
import { ARENA_MAPS, getArenaVariants } from '../arena';
import { InputManager } from '../input/inputManager';
import { GameEngine, MAX_ENERGY } from '../engine';
import { BREED_ORDER, BREEDS } from '../render/cat';
import { BREED_SKILLS, SKILL_NAMES } from '../skills';
import { readStorage, writeStorage } from '../storage';
import {
  AI_DIFFICULTIES,
  AI_DIFFICULTY_LABELS,
  AiDifficulty,
  CatBreed,
  CatBuffKind,
  DEFAULT_AI_DIFFICULTY,
  InputDeviceSelection,
  MAX_PLAYERS,
  parseAiDifficulty,
  PlayerId,
} from '../types';
import { byId, setSwitch } from './dom';
import { getSideColor } from './players';

const TEST_MODE_STORAGE_KEY = 'kitty_brawl_test_mode';

interface TestSlot {
  breed: CatBreed;
  ai: AiDifficulty | null;
  device: InputDeviceSelection;
  keyboardPinned?: boolean;
}

export function isTestModeUrl(url: URL): boolean {
  const shortcut = /^test(?:%20|[ +_-])?mode$/i;
  const path = url.pathname.replace(/\/+$/, '').split('/').pop() ?? '';
  return shortcut.test(path) || shortcut.test(url.hash.slice(1)) ||
    url.searchParams.get('test') === '1' ||
    Array.from(url.searchParams).some(([key, value]) =>
      shortcut.test(key) && ['', '1', 'true'].includes(value));
}

export class TestModePanel {
  private readonly panel = byId('test-mode-panel');
  private readonly menuSwitch = byId<HTMLButtonElement>('btn-test-mode');
  private readonly tabsHost = document.querySelector('#test-mode-panel .test-player-tabs') as HTMLElement;
  private tabs: HTMLButtonElement[] = [];
  readonly directEntry = isTestModeUrl(new URL(window.location.href));
  private readonly maps = ARENA_MAPS.flatMap(getArenaVariants);
  private readonly mapSelect = byId<HTMLSelectElement>('test-arena');
  private readonly control = byId<HTMLSelectElement>('test-control');
  private readonly addHuman = byId<HTMLButtonElement>('test-add-human');
  private readonly addAi = byId<HTMLButtonElement>('test-add-ai');
  private readonly remove = byId<HTMLButtonElement>('test-remove');
  private readonly summary = byId('test-summary');
  private controlDevices: InputDeviceSelection[] = [];
  private rosterDirty = true;
  private lastMap?: GameEngine['arena'];
  private readonly btnCollapse = byId<HTMLButtonElement>('btn-test-collapse');
  private readonly btnClose = byId<HTMLButtonElement>('btn-test-close');
  private readonly catGrid = byId('test-cat-grid');
  private readonly catBtns = new Map<CatBreed, HTMLButtonElement>();
  private readonly catOwnerBadges = new Map<CatBreed, HTMLSpanElement>();
  private readonly hpSlider = byId<HTMLInputElement>('test-hp-slider');
  private readonly hpVal = byId('test-hp-val');
  private readonly energySlider = byId<HTMLInputElement>('test-energy-slider');
  private readonly energyVal = byId('test-energy-val');

  private enabled: boolean;
  private inArena = false;
  private collapsed = false;
  private matchFinishPreview = false;
  private selectedPid: PlayerId = 0;
  private lastSyncedPid: PlayerId = -1;
  private lastSyncedBreedsSig = '';
  private draggingHp = false;
  private draggingEnergy = false;

  constructor(
    private readonly engine: GameEngine,
    private readonly input: InputManager,
    private readonly ai: AiManager
  ) {
    this.enabled = this.directEntry || readStorage(TEST_MODE_STORAGE_KEY) === '1';
    this.bindSandbox();

    this.menuSwitch.addEventListener('click', () => {
      this.setEnabled(!this.enabled);
      this.menuSwitch.blur();
    });
    this.btnClose.addEventListener('click', () => {
      this.setEnabled(false);
      this.btnClose.blur();
    });
    this.btnCollapse.addEventListener('click', () => {
      this.collapsed = !this.collapsed;
      this.applyVisibility();
      this.btnCollapse.blur();
    });
    this.buildCatGrid();
    this.bindSliders();
    this.bindQuickActions();
    this.applyVisibility();
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  /** True when the user triggered Match Point / Test Finish from Test Mode and wants the full match victory & results screen to run. */
  public isMatchFinishPreviewActive(): boolean {
    return this.enabled && this.matchFinishPreview;
  }

  public clearMatchFinishPreview(): void {
    this.matchFinishPreview = false;
  }

  public startSolo(): void {
    this.engine.roundIntroEnabled = false;
    this.engine.cancelRoundIntro();
    // Apply the initial map before the roster resets the round.
    this.engine.arena = this.maps.find(m => m.id === 'living-room' && m.size === 'large')!;
    this.applyRoster([{
      breed: this.engine.players[0].breed,
      ai: null,
      device: { kind: 'unassigned' },
    }], 0);
  }

  private roster(): TestSlot[] {
    return this.engine.players.map(p => ({
      breed: p.breed,
      ai: this.ai.getDifficulty(p.id),
      device: this.input.getPlayerDevice(p.id),
      keyboardPinned: this.input.getBindings()[p.id].keyboardPinned,
    }));
  }

  private applyRoster(slots: TestSlot[], selected: number): void {
    // Rebuild the round so removed IDs never remain in projectile owners, grabs or AI targets.
    // Mirror team play in the sandbox, keeping the first slot on Red.
    this.engine.setTeams(slots.length > 1 ? slots.map((_, id) => id % 2 === 0 ? 0 : 1) : null);
    slots.forEach((slot, id) => this.engine.setBreed(id, slot.breed));
    this.engine.setPlayerCount(slots.length);
    this.input.setActiveSlotCount(slots.length);
    slots.forEach((slot, id) => this.assign(id, slot.device, !!slot.keyboardPinned));
    this.ai.setTestRoster(slots.map(slot => slot.ai));
    this.setInArena(true);
    this.selectedPid = selected;
    this.update();
  }

  public setInArena(active: boolean): void {
    this.inArena = active;
    this.syncGamepadRouter();
  }

  private syncGamepadRouter(): void {
    this.input.setGamepadRouter(this.inArena && this.enabled ? this.routeDevices : null);
  }

  private assign(id: PlayerId, device: InputDeviceSelection, pinKeyboard = true): void {
    this.input.assignDevice(id, device, { rumble: false, persist: false, pinKeyboard });
  }

  // Keep live controllers and explicit keyboard choices. AI and unused slots don't reserve devices.
  private routeDevices = (): void => {
    const devices = this.devices();
    const humans = this.engine.players.filter(p => !this.ai.isAi(p.id));
    const available = (device: InputDeviceSelection) => {
      const owner = this.input.getDeviceOwner(device);
      return !humans.some(p => p.id === owner);
    };
    for (const { id } of humans) {
      const { device, keyboardPinned } = this.input.getBindings()[id];
      if (device.kind === 'keyboard' && keyboardPinned) continue;
      if (device.kind === 'gamepad' && devices.some(d =>
        d.kind === 'gamepad' && d.gamepadIndex === device.gamepadIndex)) continue;
      const pad = devices.find(d => d.kind === 'gamepad' && available(d));
      if (!pad && device.kind === 'keyboard') continue;
      const next = pad ?? devices.find(d => d.kind === 'keyboard' && available(d));
      this.assign(id, next ?? { kind: 'unassigned' }, false);
    }
  };

  private devices(): InputDeviceSelection[] {
    return [
      { kind: 'keyboard', preset: 'wasd' },
      { kind: 'keyboard', preset: 'arrows' },
      ...this.input.getConnectedGamepads().map(pad => ({
        kind: 'gamepad' as const, gamepadIndex: pad.index, preferredName: pad.displayName,
      })),
    ];
  }

  private addPlayer(bot: boolean): void {
    const slots = this.roster();
    const breed = BREED_ORDER.find(b => !slots.some(slot => slot.breed === b));
    if (!breed || slots.length >= MAX_PLAYERS) return;
    slots.push({ breed, ai: bot ? DEFAULT_AI_DIFFICULTY : null, device: { kind: 'unassigned' } });
    this.applyRoster(slots, slots.length - 1);
  }

  private bindSandbox(): void {
    for (const [i, map] of this.maps.entries()) {
      const size = map.size === 'large' ? 'Large' : 'Small';
      this.mapSelect.add(new Option(`${map.name} · ${size}`, String(i)));
    }
    this.mapSelect.addEventListener('change', () => {
      const map = this.maps[this.mapSelect.selectedIndex];
      this.engine.setArena(map.id, map.size, true);
      this.mapSelect.blur();
      this.update();
    });
    this.control.addEventListener('change', () => {
      const value = this.control.value;
      const modes = this.engine.players.map(p => this.ai.getDifficulty(p.id));
      const id = this.selectedPid;
      const tier = parseAiDifficulty(value);
      if (tier) {
        modes[id] = tier;
        this.assign(id, { kind: 'unassigned' });
      } else {
        const device = this.controlDevices[Number(value)];
        if (!device) return;
        // Taking over a bot hands its AI to the former keyboard/controller owner.
        const owner = this.input.getDeviceOwner(device);
        if (owner !== null && owner !== id && modes[id] && modes[owner] === null) {
          modes[owner] = modes[id];
        }
        modes[id] = null;
        this.assign(id, device);
      }
      this.ai.setTestRoster(modes);
      this.control.blur();
      this.update();
    });
    this.input.onChange(() => { this.rosterDirty = true; });
    this.ai.onChange(() => { this.rosterDirty = true; });
    this.panel.addEventListener('click', e => {
      if (e.target instanceof HTMLButtonElement) e.target.blur();
    });
    byId('btn-test-dock').addEventListener('click', () => this.panel.classList.toggle('dock-left'));
    byId('test-restart').addEventListener('click', () => {
      this.matchFinishPreview = false;
      this.engine.resetRound(true);
    });
    this.addHuman.addEventListener('click', () => this.addPlayer(false));
    this.addAi.addEventListener('click', () => this.addPlayer(true));
    this.remove.addEventListener('click', () => {
      const slots = this.roster();
      const target = this.removalTarget();
      if (!target) return;
      slots.splice(target.id, 1);
      const next = this.selectedPid - (target.id < this.selectedPid ? 1 : 0);
      this.applyRoster(slots, Math.min(next, slots.length - 1));
    });
  }

  // Keep the last human. From their tab, one click removes the newest bot.
  private removalTarget() {
    const players = this.engine.players;
    const selected = players[this.selectedPid];
    if (selected.isAi || players.some(p => p !== selected && !p.isAi)) return selected;
    return [...players].reverse().find(p => p.isAi);
  }

  private refreshControls(): void {
    const players = this.engine.players;
    const p = players[this.selectedPid];
    this.lastMap = this.engine.arena;
    this.mapSelect.selectedIndex = this.maps.indexOf(this.lastMap);
    this.summary.textContent = `P${p.id + 1} · ${BREEDS[p.breed].name} · ${players.length}/${MAX_PLAYERS}`;
    this.addHuman.disabled = this.addAi.disabled = players.length >= MAX_PLAYERS;
    const target = this.removalTarget();
    this.remove.disabled = !target;
    this.remove.textContent = target ? `Remove ${target.isAi ? 'AI ' : ''}P${target.id + 1}` : 'Remove AI';
    this.remove.title = target ? `Remove P${target.id + 1} and restart` : 'Keep at least one human player';
    const lastHuman = !p.isAi && target !== p;
    this.controlDevices = this.devices();
    this.control.replaceChildren();
    for (const [i, device] of this.controlDevices.entries()) {
      const owner = this.input.getDeviceOwner(device);
      const name = device.kind === 'gamepad' ? device.preferredName :
        device.kind === 'keyboard' && device.preset === 'wasd' ? 'Keyboard · WASD' : 'Keyboard · Arrows';
      const used = owner !== null && owner !== p.id && players[owner] && !players[owner].isAi;
      this.control.add(new Option(used ? `${name} · swap with P${owner + 1}` : name, String(i)));
    }
    if (!lastHuman) {
      for (const tier of AI_DIFFICULTIES) this.control.add(new Option(`AI · ${AI_DIFFICULTY_LABELS[tier]}`, tier));
    }
    const current = this.controlDevices.findIndex(d => this.input.getDeviceOwner(d) === p.id);
    if (!p.isAi && current < 0) {
      this.control.add(new Option('No device · choose one to take control', '-1'));
    }
    this.control.value = p.aiDifficulty ?? String(current);
  }

  private buildCatGrid(): void {
    const base =
      (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
    this.catGrid.innerHTML = '';
    this.catBtns.clear();
    this.catOwnerBadges.clear();

    for (const breed of BREED_ORDER) {
      const look = BREEDS[breed];
      const skill = BREED_SKILLS[breed];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'test-cat-btn';
      btn.dataset.breed = breed;
      btn.title = skill
        ? `${look.name} — ✦ ${SKILL_NAMES[skill]}`
        : look.name;
      btn.setAttribute('aria-pressed', 'false');

      const img = document.createElement('img');
      img.className = 'test-cat-avatar';
      img.src = `${base}models/${breed}-portrait.webp`;
      img.alt = '';
      img.draggable = false;

      const name = document.createElement('span');
      name.className = 'test-cat-name';
      name.textContent = look.name;

      const ownerBadge = document.createElement('span');
      ownerBadge.className = 'test-cat-owner hidden';

      btn.append(img, name, ownerBadge);
      btn.addEventListener('click', () => {
        if (this.engine.swapPlayerBreed(this.selectedPid, breed)) {
          this.sync(true);
        }
        btn.blur();
      });
      this.catGrid.appendChild(btn);
      this.catBtns.set(breed, btn);
      this.catOwnerBadges.set(breed, ownerBadge);
    }
  }

  private rebuildTabs(): void {
    const count = this.engine.players.length;
    if (!this.rosterDirty && this.tabs.length === count &&
        this.lastMap === this.engine.arena) return;
    this.rosterDirty = false;
    this.lastSyncedPid = -1;
    if (this.selectedPid >= count) this.selectedPid = 0;
    this.tabsHost.innerHTML = '';
    this.tabs = [];
    for (let id = 0; id < count; id++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'test-tab' + (id === this.selectedPid ? ' active' : '');
      btn.dataset.pid = String(id);
      btn.setAttribute('aria-pressed', String(id === this.selectedPid));
      btn.style.setProperty('--pc', getSideColor(this.engine.players[id]));
      btn.textContent = `P${id + 1} · ${this.ai.isAi(id) ? 'AI' : 'Human'}`;
      btn.addEventListener('click', () => {
        this.selectPlayer(id);
        btn.blur();
      });
      this.tabsHost.appendChild(btn);
      this.tabs.push(btn);
    }
  }

  /** Called every frame: mirrors live cat breed & HP/energy into the controls unless a slider is being dragged. */
  update(): void {
    if (!this.enabled) return;
    this.rebuildTabs();
    this.sync(false);
  }

  private setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.engine.roundIntroEnabled = !enabled;
    if (enabled) this.engine.cancelRoundIntro();
    this.syncGamepadRouter();
    writeStorage(TEST_MODE_STORAGE_KEY, enabled ? '1' : '0');
    this.applyVisibility();
  }

  private applyVisibility(): void {
    setSwitch(this.menuSwitch, this.enabled);
    this.rebuildTabs();
    this.panel.classList.toggle('hidden', !this.enabled);
    this.panel.classList.toggle('collapsed', this.collapsed);
    this.btnCollapse.textContent = this.collapsed ? '▴' : '▾';
    this.sync(true);
  }

  private selectPlayer(pid: PlayerId): void {
    this.selectedPid = pid;
    this.tabs.forEach((tab, id) => {
      tab.classList.toggle('active', id === pid);
      tab.setAttribute('aria-pressed', String(id === pid));
    });
    this.sync(true);
  }

  private bindSliders(): void {
    this.bindDragSlider(
      this.hpSlider,
      (dragging) => (this.draggingHp = dragging),
      () => this.draggingHp,
      (val) => {
        this.engine.setPlayerHp(this.selectedPid, val);
        this.hpVal.textContent = `${Math.round(val)}`;
      }
    );
    this.bindDragSlider(
      this.energySlider,
      (dragging) => (this.draggingEnergy = dragging),
      () => this.draggingEnergy,
      (val) => {
        this.engine.setPlayerEnergy(this.selectedPid, val);
        this.energyVal.textContent = `${Math.round(val)}`;
      }
    );
  }

  /** While dragging, live engine values must not overwrite the slider position. */
  private bindDragSlider(
    slider: HTMLInputElement,
    setDragging: (dragging: boolean) => void,
    isDragging: () => boolean,
    onInput: (val: number) => void
  ): void {
    slider.addEventListener('pointerdown', () => setDragging(true));
    slider.addEventListener('input', () => onInput(Number(slider.value)));
    const endDrag = () => {
      if (!isDragging()) return;
      setDragging(false);
      slider.blur();
    };
    slider.addEventListener('change', endDrag);
    window.addEventListener('pointerup', endDrag);
    window.addEventListener('pointercancel', endDrag);
  }

  private bindQuickActions(): void {
    const onClick = (selector: string, action: (btn: HTMLButtonElement) => void) => {
      this.panel.querySelectorAll<HTMLButtonElement>(selector).forEach((btn) => {
        btn.addEventListener('click', () => {
          action(btn);
          btn.blur();
        });
      });
    };

    // HP presets and decrement
    onClick('[data-test-hp]', (btn) => {
      const raw = btn.dataset.testHp;
      const p = this.engine.players[this.selectedPid];
      const nextHp = raw === 'max' ? (p?.maxHp ?? this.engine.config.maxHp) : Number(raw ?? 100);
      this.engine.setPlayerHp(this.selectedPid, nextHp);
      this.sync(true);
    });
    onClick('[data-test-hp-delta]', (btn) => {
      const delta = Number(btn.dataset.testHpDelta ?? 0);
      const cur = this.engine.players[this.selectedPid].hp;
      this.engine.setPlayerHp(this.selectedPid, Math.max(1, cur + delta));
      this.sync(true);
    });

    // Energy presets
    onClick('[data-test-energy]', (btn) => {
      const raw = btn.dataset.testEnergy;
      const p = this.engine.players[this.selectedPid];
      const nextEnergy = raw === 'max' ? (p?.maxEnergy ?? MAX_ENERGY) : Number(raw ?? MAX_ENERGY);
      this.engine.setPlayerEnergy(this.selectedPid, nextEnergy);
      this.sync(true);
    });

    // Grant a Meowgic Tome buff directly
    onClick('[data-test-tome]', (btn) => {
      const buff = btn.dataset.testTome as CatBuffKind | undefined;
      if (buff) this.engine.grantTomeBuff(this.selectedPid, buff);
    });

    // Drop a physical tome in front of the player / clear buffs & Healing Pack / skill / feeder
    onClick('#btn-test-spawn-tome', () => this.engine.spawnTomeNearPlayer(this.selectedPid));
    onClick('#btn-test-clear-buffs', () => this.engine.clearPlayerBuffs(this.selectedPid));
    onClick('#btn-test-fill-skill', () => this.engine.fillSkillMeter(this.selectedPid));
    onClick('#btn-test-trigger-feeder', () => this.engine.triggerFeederDispense());

    // Quick-test helpers for pre-round Intro spotlight/countdown & 5-round Victory Results preview
    onClick('#btn-test-intro', () => {
      this.matchFinishPreview = false;
      this.engine.paused = false;
      this.engine.resetRound(false, true);
      this.engine.startRoundIntro();
      this.sync(true);
    });
    onClick('#btn-test-match-point', () => {
      this.ensureOpponentForFinishTest();
      this.matchFinishPreview = true;
      this.engine.setupMatchPointTest(this.selectedPid, 5);
      this.sync(true);
    });
    onClick('#btn-test-instant-finish', () => {
      this.ensureOpponentForFinishTest();
      this.matchFinishPreview = true;
      this.engine.triggerMatchFinishTest(this.selectedPid, 5);
      this.sync(true);
    });
  }

  /** If currently solo in Test Mode, automatically add an Easy AI opponent so match finish can play immediately. */
  private ensureOpponentForFinishTest(): void {
    const keepSelected = this.selectedPid;
    const champ = this.engine.players[keepSelected];
    const hasEnemy =
      champ && this.engine.players.some((p) => p.id !== champ.id && this.engine.areEnemies(champ, p));
    if (hasEnemy) return;
    const slots = this.roster();
    const breed = BREED_ORDER.find((b) => !slots.some((slot) => slot.breed === b)) ?? BREED_ORDER[1];
    if (slots.length < MAX_PLAYERS) {
      slots.push({ breed, ai: 'easy', device: { kind: 'unassigned' } });
      this.applyRoster(slots, keepSelected);
    }
  }

  private sync(force: boolean): void {
    const p = this.engine.players[this.selectedPid];
    if (!p) return;

    const breedsSig = this.engine.players.map((pl) => pl.breed).join(',');
    if (force || breedsSig !== this.lastSyncedBreedsSig || this.selectedPid !== this.lastSyncedPid) {
      this.refreshControls();
      this.lastSyncedBreedsSig = breedsSig;
      this.lastSyncedPid = this.selectedPid;
      this.catGrid.style.setProperty('--pc', getSideColor(p));

      const takenBy = new Map<CatBreed, PlayerId>();
      for (const pl of this.engine.players) {
        if (pl.id !== this.selectedPid) takenBy.set(pl.breed, pl.id);
      }

      this.catBtns.forEach((btn, breed) => {
        const active = breed === p.breed;
        const owner = takenBy.get(breed) ?? null;
        const taken = owner !== null;
        const look = BREEDS[breed];
        const skill = BREED_SKILLS[breed];

        btn.classList.toggle('active', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        btn.title = taken
          ? `${look.name} — Swap with P${owner + 1}`
          : skill
            ? `${look.name} — ✦ ${SKILL_NAMES[skill]}`
            : look.name;

        const badge = this.catOwnerBadges.get(breed);
        if (badge) {
          badge.classList.toggle('hidden', !taken);
          if (taken) {
            badge.textContent = `P${owner + 1}`;
            badge.style.setProperty('--owner-pc', getSideColor(this.engine.players[owner]));
          }
        }
      });
    }

    const maxHp = String(Math.max(1, Math.round(p.maxHp)));
    if (this.hpSlider.max !== maxHp) this.hpSlider.max = maxHp;
    const maxEnergy = String(Math.max(1, Math.round(p.maxEnergy)));
    if (this.energySlider.max !== maxEnergy) this.energySlider.max = maxEnergy;
    if (force || !this.draggingHp) {
      const hp = Math.round(p.hp);
      this.hpSlider.value = String(hp);
      this.hpVal.textContent = `${hp}`;
    }
    if (force || !this.draggingEnergy) {
      const energy = Math.round(p.energy);
      this.energySlider.value = String(energy);
      this.energyVal.textContent = `${energy}`;
    }
  }
}
