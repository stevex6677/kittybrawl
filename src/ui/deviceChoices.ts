import { AiManager } from '../ai';
import { renderDeviceSvg } from '../input/gamepadProfiles';
import { InputManager } from '../input/inputManager';
import { InputDeviceSelection, PlayerId } from '../types';
import { NavActivation } from './menuNav';
import { createCycle, onNavActivate } from './menuWidgets';

interface DeviceChoice {
  device: InputDeviceSelection;
}

/** Keyboard layouts first, then every connected controller. */
function deviceChoices(input: InputManager): DeviceChoice[] {
  const out: DeviceChoice[] = [
    { device: { kind: 'keyboard', preset: 'wasd' } },
    { device: { kind: 'keyboard', preset: 'arrows' } },
  ];
  for (const pad of input.getConnectedGamepads()) {
    out.push({
      device: {
        kind: 'gamepad',
        gamepadIndex: pad.index,
        preferredId: pad.id,
        preferredName: pad.displayName,
      },
    });
  }
  out.push({ device: { kind: 'unassigned' } });
  return out;
}

/**
 * `◀ device ▶` selector for one player.
 * - Left / right (or the arrows) cycle keyboard layouts and connected controllers; taking a
 *   device another player holds swaps them.
 * - Pressing A / ✕ on a controller while this is focused assigns *that* controller.
 */
export function createDeviceCycle(opts: {
  input: InputManager;
  ai: AiManager;
  pid: PlayerId;
  navId: string;
  compact?: boolean;
}): HTMLElement {
  const { input, ai, pid } = opts;
  const summary = input.getPlayerDeviceSummary(pid);

  const assign = (device: InputDeviceSelection) => {
    if (ai.getDifficulty(pid) !== null) ai.setAi(pid, null);
    input.assignDevice(pid, device);
  };

  const step = (dir: 1 | -1) => {
    const choices = deviceChoices(input);
    // Unassigned has no owner, but is still a real stop in either direction.
    const current = input.getPlayerDevice(pid);
    const cur = choices.findIndex(({ device }) =>
      device.kind === 'unassigned' ? current.kind === 'unassigned' : input.getDeviceOwner(device) === pid
    );
    const next = cur < 0 ? (dir > 0 ? 0 : choices.length - 1) : (cur + dir + choices.length) % choices.length;
    assign(choices[next].device);
  };

  const label = opts.compact ? summary.shortLabel : summary.label;
  const el = createCycle({
    navId: opts.navId,
    className:
      'device-cycle' +
      (summary.kind === 'gamepad' ? ' is-pad' : '') +
      (!summary.connected ? ' is-offline' : ''),
    valueHtml: `<span class="device-cycle-icon">${renderDeviceSvg(summary.svgKind, 18)}</span><span class="device-cycle-label"></span>`,
    title: `P${pid + 1} input: ${summary.label}. ◀ ▶ to change, or press A / ✕ on the controller you want.`,
    onStep: step,
  });
  el.style.setProperty('--dev-accent', summary.accentColor);
  el.querySelector('.device-cycle-label')!.textContent = label;

  onNavActivate(el, (a: NavActivation) => {
    if (a.source.kind !== 'gamepad') return false;
    assign({ kind: 'gamepad', gamepadIndex: a.source.index });
    return true;
  });
  return el;
}
