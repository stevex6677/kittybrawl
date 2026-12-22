import './style.css';
import {
  formatButtonForKind,
  getGamepadProfile,
  getMenuNavButtons,
  renderDeviceSvg,
} from '../input/gamepadProfiles';
import {
  InputManager,
  SPLIT_JOYCON_INDEX_BASE,
} from '../input/inputManager';
import { PHONE_VIRTUAL_INDEX_BASE } from '../input/phoneProtocol';
import { GamepadBindings, Vec2 } from '../types';

const input = new InputManager({ enablePhoneBridge: false });

const btnSplit = document.getElementById('btn-split') as HTMLButtonElement;
const btnWebHid = document.getElementById('btn-webhid') as HTMLButtonElement;
const btnCopy = document.getElementById('btn-copy') as HTMLButtonElement;
const btnClearLog = document.getElementById('btn-clear-log') as HTMLButtonElement;

const bannerEl = document.getElementById('last-banner') as HTMLElement;
const bannerMainEl = document.getElementById('last-banner-main') as HTMLElement;
const bannerDetailEl = document.getElementById('last-banner-detail') as HTMLElement;

const gamePadCountEl = document.getElementById('game-pad-count') as HTMLElement;
const gamePadsEl = document.getElementById('game-pads') as HTMLElement;
const rawPadCountEl = document.getElementById('raw-pad-count') as HTMLElement;
const rawPadsEl = document.getElementById('raw-pads') as HTMLElement;
const eventLogEl = document.getElementById('event-log') as HTMLUListElement;

function syncSplitButton(): void {
  const on = input.getSplitDualJoyCon();
  btnSplit.textContent = `Split Joy-Con (L+R): ${on ? 'ON' : 'OFF'}`;
  btnSplit.classList.toggle('off', !on);
}
syncSplitButton();
btnSplit.addEventListener('click', () => {
  input.setSplitDualJoyCon(!input.getSplitDualJoyCon());
  syncSplitButton();
});

if (input.isWebHidSupported()) {
  btnWebHid.hidden = false;
  btnWebHid.addEventListener('click', () => {
    void input.pairSwitchController();
  });
}

btnClearLog.addEventListener('click', () => {
  eventLogEl.innerHTML = '';
});

function compassLabel(dir: Vec2): string {
  const mag = Math.hypot(dir.x, dir.y);
  if (mag < 0.15) return 'Center (0.00, 0.00)';
  const deg = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
  const dirs = [
    { name: '→ Right', a: 0 },
    { name: '↘ Down-Right', a: 45 },
    { name: '↓ Down', a: 90 },
    { name: '↙ Down-Left', a: 135 },
    { name: '← Left', a: 180 },
    { name: '← Left', a: -180 },
    { name: '↖ Up-Left', a: -135 },
    { name: '↑ Up', a: -90 },
    { name: '↗ Up-Right', a: -45 },
  ];
  let best = dirs[0];
  let bestDiff = Infinity;
  for (const d of dirs) {
    const diff = Math.abs(deg - d.a);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = d;
    }
  }
  return `${best.name} (${dir.x.toFixed(2)}, ${dir.y.toFixed(2)})`;
}

function sourceTag(index: number): string {
  if (index >= PHONE_VIRTUAL_INDEX_BASE) return 'Phone Controller';
  if (index >= 100) return 'WebHID';
  if (index >= SPLIT_JOYCON_INDEX_BASE) return 'Auto-Split';
  return `Native Slot ${index + 1}`;
}

interface ActionSpec {
  id: string;
  name: string;
  buttonIndex: number;
}

function getActionsForPad(pad: Gamepad, bind: GamepadBindings): ActionSpec[] {
  const profile = getGamepadProfile(pad);
  const nav = getMenuNavButtons(profile.kind);
  return [
    { id: 'melee', name: 'Game: Swipe / Lick', buttonIndex: bind.melee },
    { id: 'dash', name: 'Game: Dash', buttonIndex: bind.dash },
    { id: 'dart', name: 'Game: Spring / Aim', buttonIndex: bind.dart },
    { id: 'jump', name: 'Game: Jump / Ult', buttonIndex: bind.jump },
    { id: 'confirm', name: 'Menu: Confirm', buttonIndex: nav.confirm },
    { id: 'back', name: 'Menu: Back', buttonIndex: nav.back },
    { id: 'pause', name: 'System: Pause Menu', buttonIndex: profile.menuButtons[0] ?? 9 },
    { id: 'l', name: 'Shoulder: L / SL', buttonIndex: 4 },
    { id: 'r', name: 'Shoulder: R / SR', buttonIndex: 5 },
  ];
}

function describeButtonActions(pad: Gamepad, bind: GamepadBindings, btnIdx: number): string {
  const profile = getGamepadProfile(pad);
  const nav = getMenuNavButtons(profile.kind);
  const roles: string[] = [];
  if (bind.melee === btnIdx) roles.push('Game: Swipe/Lick');
  if (bind.dash === btnIdx) roles.push('Game: Dash');
  if (bind.dart === btnIdx) roles.push('Game: Spring/Aim');
  if (bind.jump === btnIdx) roles.push('Game: Jump/Ult');
  if (profile.menuButtons.includes(btnIdx)) roles.push('System: Pause');
  if (nav.confirm === btnIdx) roles.push('Menu: Confirm');
  if (nav.back === btnIdx) roles.push('Menu: Back');
  if (nav.addCpu === btnIdx) roles.push('Menu: +AI');
  if (nav.removeCpu === btnIdx) roles.push('Menu: -AI');
  if (btnIdx === 4) roles.push('Left Shoulder (L/SL)');
  if (btnIdx === 5) roles.push('Right Shoulder (R/SR)');
  return roles.length > 0 ? roles.join(' · ') : 'Unbound';
}

function pushLog(padName: string, headline: string, detail: string): void {
  bannerEl.classList.remove('idle');
  bannerMainEl.textContent = `${padName} · ${headline}`;
  bannerDetailEl.textContent = detail;

  const now = new Date();
  const ts = `${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}.${String(now.getMilliseconds()).padStart(3, '0')}`;
  const li = document.createElement('li');
  li.innerHTML = `<span class="t">${ts}</span><span class="pad">${padName}</span><span>${headline}</span><span class="act">${detail}</span>`;
  eventLogEl.prepend(li);
  while (eventLogEl.children.length > 40) {
    eventLogEl.lastElementChild?.remove();
  }
}

interface GameCardRefs {
  card: HTMLElement;
  dot: HTMLElement;
  dirLabel: HTMLElement;
  batteryEl: HTMLElement;
  actionEls: { spec: ActionSpec; el: HTMLElement }[];
  btnChips: HTMLElement[];
}

interface RawCardRefs {
  axisEls: { el: HTMLElement; val: HTMLElement; fill: HTMLElement }[];
  btnChips: HTMLElement[];
}

let lastGameSig = '';
let lastRawSig = '';
const gameCards = new Map<number, GameCardRefs>();
const rawCards = new Map<number, RawCardRefs>();
const prevPressed = new Map<number, boolean[]>();
const prevDirBucket = new Map<number, string>();

function buildGameCards(): void {
  const pads = input.getAllLiveGamepads();
  const infos = input.getConnectedGamepads();
  const infoByIdx = new Map(infos.map((i) => [i.index, i]));
  const bindings = input.getBindings();

  gamePadCountEl.textContent = `${pads.length} ${pads.length === 1 ? 'controller' : 'controllers'}`;
  gamePadsEl.innerHTML = '';
  gameCards.clear();

  if (pads.length === 0) {
    gamePadsEl.innerHTML =
      '<div class="gt-empty">No controllers detected yet. Connect a controller via Bluetooth or USB, then <b>press any button</b> to wake browser detection.</div>';
    return;
  }

  for (const pad of pads) {
    const profile = getGamepadProfile(pad);
    const info = infoByIdx.get(pad.index);
    const displayName = info?.displayName ?? profile.name;
    const owner = input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: pad.index });
    const bind = owner !== null ? bindings[owner].gamepad : bindings[0].gamepad;
    const effectiveDeg =
      owner !== null
        ? Math.round((input.getEffectiveStickRotationRad(owner, profile) * 180) / Math.PI)
        : Math.round((profile.autoStickRotationRad * 180) / Math.PI);

    const card = document.createElement('article');
    card.className = 'gt-card';
    card.style.setProperty('--pc', profile.accentColor);

    const head = document.createElement('div');
    head.className = 'gt-card-head';

    const who = document.createElement('div');
    who.className = 'gt-card-who';
    who.innerHTML = `
      <div>${renderDeviceSvg(profile.kind, 34)}</div>
      <div>
        <div class="gt-card-title">${displayName}</div>
        <div class="gt-card-meta">${sourceTag(pad.index)} · kind=${profile.kind} · mapping=${pad.mapping || '(raw)'} · rotation ${effectiveDeg}°</div>
      </div>
    `;

    const badges = document.createElement('div');
    badges.className = 'gt-card-badges';
    const batteryEl = document.createElement('span');
    batteryEl.className = 'gt-battery';
    if (info?.battery) {
      batteryEl.textContent = `${info.battery.charging ? '⚡' : '🔋'} ${info.battery.percent}%`;
      if (info.battery.charging) batteryEl.classList.add('charging');
      else if (info.battery.level <= 1) batteryEl.classList.add('low');
      else if (info.battery.level === 2) batteryEl.classList.add('mid');
    } else if (profile.isSwitch) {
      batteryEl.textContent = 'Battery requires WebHID';
      batteryEl.classList.add('na');
      batteryEl.title = 'The standard browser Gamepad API does not expose battery level. Click "+ Pair Switch Controller via WebHID" above to read live battery status.';
    } else {
      batteryEl.hidden = true;
    }
    badges.appendChild(batteryEl);
    if (info?.canRumble) {
      const buzz = document.createElement('button');
      buzz.type = 'button';
      buzz.className = 'gt-mini-btn';
      buzz.textContent = '〰 Rumble';
      buzz.addEventListener('click', () => input.buzzGamepad(pad.index));
      badges.appendChild(buzz);
    }
    const ownerEl = document.createElement('span');
    ownerEl.className = 'gt-owner' + (owner === null ? ' idle' : '');
    ownerEl.textContent = owner !== null ? `P${owner + 1}` : 'Unassigned';
    badges.appendChild(ownerEl);

    head.append(who, badges);

    const body = document.createElement('div');
    body.className = 'gt-body';

    const stickWrap = document.createElement('div');
    stickWrap.className = 'gt-stick-wrap';
    const radar = document.createElement('div');
    radar.className = 'gt-radar';
    const dot = document.createElement('div');
    dot.className = 'gt-radar-dot';
    radar.appendChild(dot);
    const dirLabel = document.createElement('div');
    dirLabel.className = 'gt-dir-label';
    dirLabel.textContent = 'Center (0.00, 0.00)';
    stickWrap.append(radar, dirLabel);

    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'gt-actions';
    const actions = getActionsForPad(pad, bind);
    const actionEls: { spec: ActionSpec; el: HTMLElement }[] = [];
    for (const spec of actions) {
      const fmt = formatButtonForKind(spec.buttonIndex, profile.kind);
      const el = document.createElement('div');
      el.className = 'gt-act';
      el.innerHTML = `<span class="gt-act-name">${spec.name}</span><span class="gt-act-key">B${spec.buttonIndex} ${fmt.short}</span>`;
      actionsWrap.appendChild(el);
      actionEls.push({ spec, el });
    }

    body.append(stickWrap, actionsWrap);

    const btnGrid = document.createElement('div');
    btnGrid.className = 'gt-btn-grid';
    const btnChips: HTMLElement[] = [];
    for (let b = 0; b < pad.buttons.length; b++) {
      const fmt = formatButtonForKind(b, profile.kind);
      const chip = document.createElement('div');
      chip.className = 'gt-bchip';
      chip.textContent = `B${b} ${fmt.short}`;
      btnGrid.appendChild(chip);
      btnChips.push(chip);
    }

    card.append(head, body, btnGrid);
    gamePadsEl.appendChild(card);
    gameCards.set(pad.index, { card, dot, dirLabel, batteryEl, actionEls, btnChips });
  }
}

function buildRawCards(nativePads: Gamepad[]): void {
  rawPadCountEl.textContent = `${nativePads.length} ${nativePads.length === 1 ? 'native device' : 'native devices'}`;
  rawPadsEl.innerHTML = '';
  rawCards.clear();

  if (nativePads.length === 0) {
    rawPadsEl.innerHTML = '<div class="gt-empty">navigator.getGamepads() is currently empty</div>';
    return;
  }

  for (const gp of nativePads) {
    const card = document.createElement('article');
    card.className = 'gt-raw-card';

    const title = document.createElement('div');
    title.className = 'gt-raw-title';
    title.textContent = `[Slot ${gp.index}] ${gp.id}`;

    const sub = document.createElement('div');
    sub.className = 'gt-raw-sub';
    sub.textContent = `mapping: "${gp.mapping || ''}" · axes: ${gp.axes.length} · buttons: ${gp.buttons.length}`;

    const axesList = document.createElement('div');
    axesList.className = 'gt-axes-list';
    const axisEls: { el: HTMLElement; val: HTMLElement; fill: HTMLElement }[] = [];
    for (let a = 0; a < gp.axes.length; a++) {
      const el = document.createElement('div');
      el.className = 'gt-axis';
      el.innerHTML = `<div class="gt-axis-top"><span>axis[${a}]</span><span class="v">0.00</span></div><div class="gt-axis-bar"><div class="gt-axis-fill"></div></div>`;
      const val = el.querySelector('.v') as HTMLElement;
      const fill = el.querySelector('.gt-axis-fill') as HTMLElement;
      axesList.appendChild(el);
      axisEls.push({ el, val, fill });
    }

    const btnGrid = document.createElement('div');
    btnGrid.className = 'gt-btn-grid';
    const btnChips: HTMLElement[] = [];
    for (let b = 0; b < gp.buttons.length; b++) {
      const chip = document.createElement('div');
      chip.className = 'gt-bchip';
      chip.textContent = `B${b}`;
      btnGrid.appendChild(chip);
      btnChips.push(chip);
    }

    card.append(title, sub, axesList, btnGrid);
    rawPadsEl.appendChild(card);
    rawCards.set(gp.index, { axisEls, btnChips });
  }
}

btnCopy.addEventListener('click', () => {
  const nativePads = (navigator.getGamepads ? Array.from(navigator.getGamepads()) : []).filter(
    (g): g is Gamepad => Boolean(g && g.connected)
  );
  const menuPads = input.readMenuPads();
  const payload = {
    splitDualJoyCon: input.getSplitDualJoyCon(),
    native: nativePads.map((g) => ({
      index: g.index,
      id: g.id,
      mapping: g.mapping,
      axes: g.axes.map((a) => Number(a.toFixed(3))),
      pressedButtons: g.buttons
        .map((b, i) => (b.pressed || b.value > 0.2 ? { i, v: Number(b.value.toFixed(2)) } : null))
        .filter(Boolean),
    })),
    gameSeen: input.getAllLiveGamepads().map((g) => {
      const mp = menuPads.find((m) => m.index === g.index);
      const info = input.getConnectedGamepads().find((c) => c.index === g.index);
      const owner = input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: g.index });
      return {
        index: g.index,
        id: g.id,
        kind: getGamepadProfile(g).kind,
        owner: owner !== null ? `P${owner + 1}` : null,
        battery: info?.battery ?? null,
        dir: mp ? { x: Number(mp.dir.x.toFixed(2)), y: Number(mp.dir.y.toFixed(2)) } : null,
        axes: g.axes.map((a) => Number(a.toFixed(3))),
        pressedButtons: g.buttons
          .map((b, i) => (b.pressed || b.value > 0.2 ? i : -1))
          .filter((i) => i >= 0),
      };
    }),
  };
  const text = JSON.stringify(payload, null, 2);
  void navigator.clipboard
    .writeText(text)
    .then(() => {
      btnCopy.textContent = '✅ Copied to Clipboard';
      window.setTimeout(() => {
        btnCopy.textContent = '📋 Copy Diagnostics';
      }, 1500);
    })
    .catch(() => {
      window.prompt('Copy diagnostic info below:', text);
    });
});

function tick(): void {
  const gamePads = input.getAllLiveGamepads();
  const gameSig = gamePads
    .map((p) => `${p.index}:${p.id}:${p.buttons.length}:${input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: p.index })}`)
    .join('|');
  if (gameSig !== lastGameSig) {
    lastGameSig = gameSig;
    buildGameCards();
  }

  const nativePads = (navigator.getGamepads ? Array.from(navigator.getGamepads()) : []).filter(
    (g): g is Gamepad => Boolean(g && g.connected)
  );
  const rawSig = nativePads.map((g) => `${g.index}:${g.id}:${g.axes.length}:${g.buttons.length}`).join('|');
  if (rawSig !== lastRawSig) {
    lastRawSig = rawSig;
    buildRawCards(nativePads);
  }

  const menuPads = input.readMenuPads();
  const menuByIdx = new Map(menuPads.map((m) => [m.index, m]));
  const infos = input.getConnectedGamepads();
  const infoByIdx = new Map(infos.map((i) => [i.index, i]));
  const bindings = input.getBindings();

  for (const pad of gamePads) {
    const refs = gameCards.get(pad.index);
    if (!refs) continue;
    const profile = getGamepadProfile(pad);
    const displayName = infoByIdx.get(pad.index)?.displayName ?? profile.name;
    const owner = input.getDeviceOwner({ kind: 'gamepad', gamepadIndex: pad.index });
    const bind = owner !== null ? bindings[owner].gamepad : bindings[0].gamepad;
    const mp = menuByIdx.get(pad.index);
    const dir = mp?.dir ?? { x: 0, y: 0 };
    const mag = Math.hypot(dir.x, dir.y);
    const moving = mag >= 0.15;

    const cx = mag > 1 ? dir.x / mag : dir.x;
    const cy = mag > 1 ? dir.y / mag : dir.y;
    refs.dot.style.transform = `translate(${(cx * 42).toFixed(1)}px, ${(cy * 42).toFixed(1)}px)`;
    refs.dot.classList.toggle('moving', moving);
    refs.dirLabel.textContent = compassLabel(dir);
    refs.dirLabel.classList.toggle('moving', moving);

    const prev = prevPressed.get(pad.index) ?? [];
    const next: boolean[] = new Array(pad.buttons.length);
    let anyBtn = false;

    for (let b = 0; b < pad.buttons.length; b++) {
      const btn = pad.buttons[b];
      const down = Boolean(btn && (btn.pressed || btn.value >= 0.45));
      next[b] = down;
      if (down) anyBtn = true;
      const chip = refs.btnChips[b];
      if (chip) chip.classList.toggle('pressed', down);

      if (down && !prev[b]) {
        const fmt = formatButtonForKind(b, profile.kind);
        pushLog(
          displayName,
          `Pressed B${b} (${fmt.label})`,
          describeButtonActions(pad, bind, b)
        );
      }
    }
    prevPressed.set(pad.index, next);

    for (const item of refs.actionEls) {
      const idx = item.spec.buttonIndex;
      item.el.classList.toggle('pressed', idx >= 0 && Boolean(next[idx]));
    }

    const dirKey = moving ? compassLabel(dir).split(' ')[0] : '';
    const lastDirKey = prevDirBucket.get(pad.index) ?? '';
    if (dirKey && dirKey !== lastDirKey) {
      pushLog(displayName, `Stick ${compassLabel(dir)}`, `Raw axes (${(pad.axes[0] ?? 0).toFixed(2)}, ${(pad.axes[1] ?? 0).toFixed(2)})`);
    }
    prevDirBucket.set(pad.index, dirKey);

    const info = infoByIdx.get(pad.index);
    if (info?.battery) {
      refs.batteryEl.hidden = false;
      refs.batteryEl.textContent = `${info.battery.charging ? '⚡' : '🔋'} ${info.battery.percent}%`;
      refs.batteryEl.className =
        'gt-battery' +
        (info.battery.charging
          ? ' charging'
          : info.battery.level <= 1
            ? ' low'
            : info.battery.level === 2
              ? ' mid'
              : '');
    }

    refs.card.classList.toggle('active', anyBtn || moving);
  }

  for (const gp of nativePads) {
    const refs = rawCards.get(gp.index);
    if (!refs) continue;
    for (let a = 0; a < gp.axes.length; a++) {
      const val = gp.axes[a] ?? 0;
      const row = refs.axisEls[a];
      if (!row) continue;
      row.val.textContent = val.toFixed(2);
      row.el.classList.toggle('active', Math.abs(val) >= 0.2 && Math.abs(val) <= 1.05);
      const clamped = Math.max(-1, Math.min(1, val));
      const leftPct = clamped >= 0 ? 50 : 50 + clamped * 50;
      const widthPct = Math.abs(clamped) * 50;
      row.fill.style.left = `${leftPct.toFixed(1)}%`;
      row.fill.style.width = `${widthPct.toFixed(1)}%`;
    }
    for (let b = 0; b < gp.buttons.length; b++) {
      const btn = gp.buttons[b];
      const chip = refs.btnChips[b];
      if (!chip || !btn) continue;
      const down = btn.pressed || btn.value >= 0.45;
      chip.classList.toggle('pressed', down);
      chip.textContent = btn.value > 0.05 && btn.value < 0.99 ? `B${b}:${btn.value.toFixed(1)}` : `B${b}`;
    }
  }

  window.requestAnimationFrame(tick);
}

input.onChange(() => {
  lastGameSig = '';
  syncSplitButton();
});
window.requestAnimationFrame(tick);
