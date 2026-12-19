/**
 * Direct WebHID driver for Nintendo Switch & third-party Switch-compatible controllers
 * (such as "Lic Pro Controller", Pro Controller clones, Joy-Con L/R, 8BitDo, etc.)
 * that macOS GameController / browser Gamepad API fail to expose over Bluetooth.
 *
 * Parses both:
 *  - Report 0x30: Standard 60Hz Nintendo Switch Full Input Report (buttons + 12-bit packed sticks)
 *  - Report 0x3F: Simple Nintendo Switch HID Input Report (16 buttons + 4-bit hat + 16-bit sticks)
 *
 * Exposes connected HID devices as standard-mapped virtual Gamepad objects so they plug
 * straight into InputManager, Controllers Studio, Fighters picker, and Pause Menu.
 */

interface WebHidCollectionInfo {
  usagePage?: number;
  usage?: number;
  inputReports?: { reportId?: number }[];
  outputReports?: { reportId?: number }[];
}

interface WebHidInputReportEvent extends Event {
  readonly device: WebHidDevice;
  readonly reportId: number;
  readonly data: DataView;
}

interface WebHidConnectionEvent extends Event {
  readonly device: WebHidDevice;
}

interface WebHidDevice {
  readonly opened: boolean;
  readonly vendorId: number;
  readonly productId: number;
  readonly productName: string;
  readonly collections: readonly WebHidCollectionInfo[];
  open(): Promise<void>;
  close(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
  addEventListener(
    type: 'inputreport',
    listener: (ev: WebHidInputReportEvent) => void
  ): void;
  removeEventListener(
    type: 'inputreport',
    listener: (ev: WebHidInputReportEvent) => void
  ): void;
}

interface WebHidManager {
  getDevices(): Promise<WebHidDevice[]>;
  requestDevice(options: {
    filters: { vendorId?: number; productId?: number; usagePage?: number; usage?: number }[];
  }): Promise<WebHidDevice[]>;
  addEventListener(
    type: 'connect' | 'disconnect',
    listener: (ev: WebHidConnectionEvent) => void
  ): void;
}

type NavigatorWithHid = Navigator & { hid?: WebHidManager };

/** Virtual slot indices start at 100 so they never collide with native navigator.getGamepads() [0..3]. */
const VIRTUAL_INDEX_BASE = 100;

/** Neutral Switch HD rumble payload (8 bytes: 4 left + 4 right). */
const NEUTRAL_RUMBLE = [0x00, 0x01, 0x40, 0x40, 0x00, 0x01, 0x40, 0x40];
/** Gentle confirmation buzz payload for Switch HD Rumble / motor clones. */
const BUZZ_RUMBLE = [0x90, 0x80, 0x42, 0x4a, 0x90, 0x80, 0x42, 0x4a];

type SwitchHidFlavor = 'pro' | 'joycon-l' | 'joycon-r';

export interface SwitchBatteryInfo {
  /** 0 (Empty) .. 4 (Full), from Switch 0x30 report byte 2 high nibble */
  level: 0 | 1 | 2 | 3 | 4;
  /** Approximate percentage for display (10 / 25 / 50 / 75 / 100) */
  percent: number;
  /** True when charging or externally powered */
  charging: boolean;
  /** Human-readable tier label */
  label: 'Empty' | 'Critical' | 'Low' | 'Medium' | 'Full';
}

const BATTERY_PERCENTS = [10, 25, 50, 75, 100] as const;
const BATTERY_LABELS = ['Empty', 'Critical', 'Low', 'Medium', 'Full'] as const;

interface VirtualSwitchPad {
  index: number;
  device: WebHidDevice;
  flavor: SwitchHidFlavor;
  id: string;
  buttons: boolean[];
  axes: number[];
  battery: SwitchBatteryInfo | null;
  packetCounter: number;
  /** Auto-learned neutral stick centers for 12-bit 0x30 reports (handles clone & single Joy-Con offsets). */
  leftCenterSamples: number;
  rightCenterSamples: number;
  lxCenter: number;
  lyCenter: number;
  rxCenter: number;
  ryCenter: number;
  timestamp: number;
  onReport: (ev: WebHidInputReportEvent) => void;
}

function getHid(): WebHidManager | null {
  if (typeof navigator === 'undefined') return null;
  return (navigator as NavigatorWithHid).hid ?? null;
}

export function isWebHidSupported(): boolean {
  return getHid() !== null;
}

function detectFlavor(device: WebHidDevice): SwitchHidFlavor {
  const name = (device.productName || '').toLowerCase();
  if (device.vendorId === 0x057e && device.productId === 0x2006) return 'joycon-l';
  if (device.vendorId === 0x057e && device.productId === 0x2007) return 'joycon-r';
  if (/joy-?con\s*\(?l\)?(?!\s*[+\/&]\s*r)/i.test(name)) return 'joycon-l';
  if (/joy-?con\s*\(?r\)?/i.test(name)) return 'joycon-r';
  return 'pro';
}

function hasSwitchProtocolReports(device: WebHidDevice): boolean {
  for (const col of device.collections ?? []) {
    const ins = col.inputReports ?? [];
    if (ins.some((r) => r.reportId === 0x30 || r.reportId === 0x3f)) return true;
  }
  return false;
}

function makeVirtualId(device: WebHidDevice, flavor: SwitchHidFlavor): string {
  const rawName = (device.productName || '').trim();
  const baseName =
    rawName ||
    (flavor === 'joycon-l'
      ? 'Joy-Con (L)'
      : flavor === 'joycon-r'
        ? 'Joy-Con (R)'
        : 'Switch Pro Controller');
  const vid = device.vendorId.toString(16).padStart(4, '0');
  const pid = device.productId.toString(16).padStart(4, '0');
  // Ensure third-party Switch HID controllers without "Pro" in their name are recognized as Switch Pro
  const tag =
    flavor === 'pro' && !/pro|joy-?con|switch/i.test(baseName)
      ? `${baseName} Switch Pro`
      : baseName;
  return `${tag} (WebHID Vendor: ${vid} Product: ${pid})`;
}

/** Pure parser for Switch Report 0x30 (Full 60Hz) — exported for unit tests. */
export function parseSwitchReport30(
  data: DataView,
  flavor: SwitchHidFlavor,
  centers: { lx: number; ly: number; rx: number; ry: number }
): {
  buttons: boolean[];
  axes: [number, number, number, number];
  rawSticks: [number, number, number, number];
  battery: SwitchBatteryInfo;
} | null {
  if (data.byteLength < 11) return null;

  // Report 0x30 byte 2 (ev.data[1]): high nibble = (level << 1) | charging, low nibble bit 0 = USB powered
  const bBattery = data.getUint8(1);
  const highNibble = (bBattery >> 4) & 0x0f;
  const level = Math.min(4, highNibble >> 1) as 0 | 1 | 2 | 3 | 4;
  const charging = Boolean((highNibble & 0x01) || (bBattery & 0x01));
  const battery: SwitchBatteryInfo = {
    level,
    percent: BATTERY_PERCENTS[level],
    charging,
    label: BATTERY_LABELS[level],
  };

  const bRight = data.getUint8(2);
  const bShared = data.getUint8(3);
  const bLeft = data.getUint8(4);

  const b5 = data.getUint8(5);
  const b6 = data.getUint8(6);
  const b7 = data.getUint8(7);
  const lxRaw = b5 | ((b6 & 0x0f) << 8);
  const lyRaw = (b6 >> 4) | (b7 << 4);

  const b8 = data.getUint8(8);
  const b9 = data.getUint8(9);
  const b10 = data.getUint8(10);
  const rxRaw = b8 | ((b9 & 0x0f) << 8);
  const ryRaw = (b9 >> 4) | (b10 << 4);

  const clampAxis = (raw: number, center: number, invert = false): number => {
    // Typical Switch / clone stick range is ~1350..1700 counts from center
    const norm = (raw - center) / 1450;
    const val = invert ? -norm : norm;
    return Math.max(-1, Math.min(1, val));
  };

  // In Switch 0x30 reports, +Y is physically UP; screen/Gamepad API convention has -Y = UP.
  const lx = clampAxis(lxRaw, centers.lx, false);
  const ly = clampAxis(lyRaw, centers.ly, true);
  const rx = clampAxis(rxRaw, centers.rx, false);
  const ry = clampAxis(ryRaw, centers.ry, true);

  const buttons = new Array<boolean>(18).fill(false);

  if (flavor === 'joycon-l') {
    // Sideways Joy-Con (L): D-Pad sits under right thumb, SL/SR on top, Left Stick rotated -90°
    buttons[0] = Boolean(bLeft & 0x08); // D-Left -> Bottom (South)
    buttons[1] = Boolean(bLeft & 0x01); // D-Down -> Right (East)
    buttons[2] = Boolean(bLeft & 0x02); // D-Up -> Left (West)
    buttons[3] = Boolean(bLeft & 0x04); // D-Right -> Top (North)
    buttons[4] = Boolean(bLeft & 0x20); // SL
    buttons[5] = Boolean(bLeft & 0x10); // SR
    buttons[6] = Boolean(bLeft & 0x80); // ZL
    buttons[7] = Boolean(bLeft & 0x40); // L
    buttons[8] = Boolean(bShared & 0x01); // Minus
    buttons[10] = Boolean(bShared & 0x08); // Stick click
    buttons[17] = Boolean(bShared & 0x20); // Capture
    // Rotate vertical Left Stick 90° CCW so sideways UP is (0, -1): (x', y') = (y, -x)
    return {
      buttons,
      axes: [ly, -lx, 0, 0],
      rawSticks: [lxRaw, lyRaw, rxRaw, ryRaw],
      battery,
    };
  }

  if (flavor === 'joycon-r') {
    // Sideways Joy-Con (R): A=Bottom, X=Right, B=Left, Y=Top, SL/SR on top, Right Stick rotated +90°
    buttons[0] = Boolean(bRight & 0x08); // A -> Bottom (South)
    buttons[1] = Boolean(bRight & 0x02); // X -> Right (East)
    buttons[2] = Boolean(bRight & 0x04); // B -> Left (West)
    buttons[3] = Boolean(bRight & 0x01); // Y -> Top (North)
    buttons[4] = Boolean(bRight & 0x20); // SL
    buttons[5] = Boolean(bRight & 0x10); // SR
    buttons[6] = Boolean(bRight & 0x40); // R
    buttons[7] = Boolean(bRight & 0x80); // ZR
    buttons[9] = Boolean(bShared & 0x02); // Plus
    buttons[11] = Boolean(bShared & 0x04); // Stick click
    buttons[16] = Boolean(bShared & 0x10); // Home
    // Rotate vertical Right Stick 90° CW so sideways UP is (0, -1): (x', y') = (-y, x)
    return {
      buttons,
      axes: [-ry, rx, 0, 0],
      rawSticks: [lxRaw, lyRaw, rxRaw, ryRaw],
      battery,
    };
  }

  // Standard Switch Pro Controller / Lic Pro Controller / Dual Joy-Con
  buttons[0] = Boolean(bRight & 0x04); // B (South)
  buttons[1] = Boolean(bRight & 0x08); // A (East)
  buttons[2] = Boolean(bRight & 0x01); // Y (West)
  buttons[3] = Boolean(bRight & 0x02); // X (North)
  buttons[4] = Boolean(bLeft & 0x40); // L
  buttons[5] = Boolean(bRight & 0x40); // R
  buttons[6] = Boolean(bLeft & 0x80); // ZL
  buttons[7] = Boolean(bRight & 0x80); // ZR
  buttons[8] = Boolean(bShared & 0x01); // Minus
  buttons[9] = Boolean(bShared & 0x02); // Plus
  buttons[10] = Boolean(bShared & 0x08); // L-Stick
  buttons[11] = Boolean(bShared & 0x04); // R-Stick
  buttons[12] = Boolean(bLeft & 0x02); // D-Up
  buttons[13] = Boolean(bLeft & 0x01); // D-Down
  buttons[14] = Boolean(bLeft & 0x08); // D-Left
  buttons[15] = Boolean(bLeft & 0x04); // D-Right
  buttons[16] = Boolean(bShared & 0x10); // Home
  buttons[17] = Boolean(bShared & 0x20); // Capture

  return {
    buttons,
    axes: [lx, ly, rx, ry],
    rawSticks: [lxRaw, lyRaw, rxRaw, ryRaw],
    battery,
  };
}

/** Pure parser for Switch Report 0x3F (Simple HID mode, matches Lic Pro Controller & single Joy-Con). */
export function parseSwitchReport3F(
  data: DataView,
  flavor: SwitchHidFlavor = 'pro'
): { buttons: boolean[]; axes: [number, number, number, number] } | null {
  if (data.byteLength < 11) return null;

  const b0 = data.getUint8(0);
  const b1 = data.getUint8(1);
  const hat = data.getUint8(2) & 0x0f;

  const buttons = new Array<boolean>(18).fill(false);
  buttons[0] = Boolean(b0 & 0x01); // B (South)
  buttons[1] = Boolean(b0 & 0x02); // A (East)
  buttons[2] = Boolean(b0 & 0x04); // Y (West)
  buttons[3] = Boolean(b0 & 0x08); // X (North)
  buttons[4] = Boolean(b0 & 0x10); // L / SL
  buttons[5] = Boolean(b0 & 0x20); // R / SR
  buttons[6] = Boolean(b0 & 0x40); // ZL
  buttons[7] = Boolean(b0 & 0x80); // ZR

  buttons[8] = Boolean(b1 & 0x01); // Minus
  buttons[9] = Boolean(b1 & 0x02); // Plus
  buttons[10] = Boolean(b1 & 0x04); // L-Stick
  buttons[11] = Boolean(b1 & 0x08); // R-Stick
  buttons[16] = Boolean(b1 & 0x10); // Home
  buttons[17] = Boolean(b1 & 0x20); // Capture

  if (flavor === 'joycon-l' || flavor === 'joycon-r') {
    // In 0x3F Simple HID mode, single Joy-Con firmware reports its stick as the 4-bit hat switch
    // already rotated into sideways orientation (0=N, 2=E, 4=S, 6=W, >=8=Neutral).
    if (hat <= 7) {
      const angle = (hat * Math.PI) / 4;
      return { buttons, axes: [Math.sin(angle), -Math.cos(angle), 0, 0] };
    }
    return { buttons, axes: [0, 0, 0, 0] };
  }

  // 4-bit Hat Switch on Pro Controller: 0=N, 1=NE, 2=E, 3=SE, 4=S, 5=SW, 6=W, 7=NW, >=8=Neutral
  if (hat <= 7) {
    if (hat === 0 || hat === 1 || hat === 7) buttons[12] = true; // Up
    if (hat === 3 || hat === 4 || hat === 5) buttons[13] = true; // Down
    if (hat === 5 || hat === 6 || hat === 7) buttons[14] = true; // Left
    if (hat === 1 || hat === 2 || hat === 3) buttons[15] = true; // Right
  }

  const u16ToAxis = (v: number) => Math.max(-1, Math.min(1, (v - 32768) / 32768));
  const lx = u16ToAxis(data.getUint16(3, true));
  const ly = u16ToAxis(data.getUint16(5, true));
  const rx = u16ToAxis(data.getUint16(7, true));
  const ry = u16ToAxis(data.getUint16(9, true));

  return { buttons, axes: [lx, ly, rx, ry] };
}

export class SwitchWebHidBridge {
  private pads = new Map<WebHidDevice, VirtualSwitchPad>();
  private nextSlotOffset = 0;
  private listeners = new Set<() => void>();

  constructor() {
    const hid = getHid();
    if (!hid) return;

    hid.addEventListener('connect', (e) => {
      void this.attachDevice(e.device);
    });
    hid.addEventListener('disconnect', (e) => {
      this.detachDevice(e.device);
    });

    // Silently reconnect any Switch / third-party controllers previously authorized by the user
    void hid.getDevices().then((devices) => {
      for (const d of devices) {
        if (d.vendorId === 0x057e || hasSwitchProtocolReports(d) || this.isGamepadCollection(d)) {
          void this.attachDevice(d);
        }
      }
    });
  }

  public onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emitChange(): void {
    for (const fn of this.listeners) fn();
  }

  private isGamepadCollection(device: WebHidDevice): boolean {
    return (device.collections ?? []).some(
      (c) => c.usagePage === 0x01 && (c.usage === 0x05 || c.usage === 0x04)
    );
  }

  /**
   * Prompts the browser's WebHID picker so the user can connect any Bluetooth/USB
   * Nintendo Switch or third-party Switch controller (e.g. Lic Pro Controller).
   * Returns the virtual gamepad indices of newly connected devices.
   */
  public async requestPairController(): Promise<number[]> {
    const hid = getHid();
    if (!hid) return [];
    try {
      const chosen = await hid.requestDevice({
        filters: [
          { vendorId: 0x057e }, // Official Nintendo Switch Pro & Joy-Con
          { usagePage: 0x01, usage: 0x05 }, // Generic Desktop Game Pad (Lic Pro Controller, clones, etc.)
          { usagePage: 0x01, usage: 0x04 }, // Generic Desktop Joystick
        ],
      });
      const indices: number[] = [];
      for (const dev of chosen) {
        const pad = await this.attachDevice(dev);
        if (pad) indices.push(pad.index);
      }
      return indices;
    } catch {
      return [];
    }
  }

  private allocateSlotIndex(): number {
    const used = new Set([...this.pads.values()].map((p) => p.index));
    for (let i = 0; i < 16; i++) {
      const idx = VIRTUAL_INDEX_BASE + i;
      if (!used.has(idx)) return idx;
    }
    return VIRTUAL_INDEX_BASE + this.nextSlotOffset++;
  }

  private async attachDevice(device: WebHidDevice): Promise<VirtualSwitchPad | null> {
    const existing = this.pads.get(device);
    if (existing) return existing;

    try {
      if (!device.opened) {
        await device.open();
      }
    } catch {
      return null;
    }

    const index = this.allocateSlotIndex();
    const flavor = detectFlavor(device);
    const pad: VirtualSwitchPad = {
      index,
      device,
      flavor,
      id: makeVirtualId(device, flavor),
      buttons: new Array<boolean>(18).fill(false),
      axes: [0, 0, 0, 0],
      battery: null,
      packetCounter: 0,
      leftCenterSamples: 0,
      rightCenterSamples: 0,
      lxCenter: 2048,
      lyCenter: 2048,
      rxCenter: 2048,
      ryCenter: 2048,
      timestamp: performance.now(),
      onReport: () => {},
    };

    pad.onReport = (ev: WebHidInputReportEvent) => {
      pad.timestamp = performance.now();
      if (ev.reportId === 0x30 || ev.reportId === 0x21) {
        // Auto-calibrate stick center from first few neutral packets (eliminates third-party clone offset)
        const parsed = parseSwitchReport30(ev.data, pad.flavor, {
          lx: pad.lxCenter,
          ly: pad.lyCenter,
          rx: pad.rxCenter,
          ry: pad.ryCenter,
        });
        if (!parsed) return;
        const [lxRaw, lyRaw, rxRaw, ryRaw] = parsed.rawSticks;
        // Calibrate left and right sticks independently so single Joy-Con (R) (where lxRaw === 0) still calibrates!
        if (pad.leftCenterSamples < 6 && lxRaw > 1400 && lxRaw < 2700 && lyRaw > 1400 && lyRaw < 2700) {
          const n = pad.leftCenterSamples;
          pad.lxCenter = (pad.lxCenter * n + lxRaw) / (n + 1);
          pad.lyCenter = (pad.lyCenter * n + lyRaw) / (n + 1);
          pad.leftCenterSamples += 1;
        }
        if (pad.rightCenterSamples < 6 && rxRaw > 1400 && rxRaw < 2700 && ryRaw > 1400 && ryRaw < 2700) {
          const n = pad.rightCenterSamples;
          pad.rxCenter = (pad.rxCenter * n + rxRaw) / (n + 1);
          pad.ryCenter = (pad.ryCenter * n + ryRaw) / (n + 1);
          pad.rightCenterSamples += 1;
        }
        pad.buttons = parsed.buttons;
        pad.axes = parsed.axes;
        pad.battery = parsed.battery;
      } else if (ev.reportId === 0x3f) {
        const parsed = parseSwitchReport3F(ev.data, pad.flavor);
        if (!parsed) return;
        pad.buttons = parsed.buttons;
        pad.axes = parsed.axes;
      }
    };

    device.addEventListener('inputreport', pad.onReport);
    this.pads.set(device, pad);

    // Initialize Switch controller (set 60Hz 0x30 full report mode, stop LED blink, enable rumble)
    if (device.vendorId === 0x057e || hasSwitchProtocolReports(device)) {
      void this.initSwitchHardware(pad);
    }

    this.emitChange();
    return pad;
  }

  private detachDevice(device: WebHidDevice): void {
    const pad = this.pads.get(device);
    if (!pad) return;
    device.removeEventListener('inputreport', pad.onReport);
    this.pads.delete(device);
    this.emitChange();
  }

  private async sendSubcommand(
    pad: VirtualSwitchPad,
    subcommand: number,
    args: number[]
  ): Promise<void> {
    const payload = new Uint8Array(48);
    payload[0] = pad.packetCounter & 0x0f;
    pad.packetCounter = (pad.packetCounter + 1) & 0x0f;
    payload.set(NEUTRAL_RUMBLE, 1);
    payload[9] = subcommand;
    for (let i = 0; i < args.length && 10 + i < payload.length; i++) {
      payload[10 + i] = args[i];
    }
    try {
      await pad.device.sendReport(0x01, payload);
    } catch {
      // Some clones reject optional subcommands; input reports still stream cleanly
    }
  }

  private async initSwitchHardware(pad: VirtualSwitchPad): Promise<void> {
    const ledSlot = (pad.index - VIRTUAL_INDEX_BASE) % 4;
    const ledMask = 1 << ledSlot; // Solid LED 1..4 stops Bluetooth pairing blink!
    await this.sendSubcommand(pad, 0x03, [0x30]); // Standard full 60Hz input report mode
    await this.sendSubcommand(pad, 0x30, [ledMask]); // Set player LED
    await this.sendSubcommand(pad, 0x48, [0x01]); // Enable vibration
  }

  public buzz(pad: VirtualSwitchPad, durationMs = 120): boolean {
    if (!pad.device.opened) return false;
    const sendRumblePacket = async (rumbleBytes: number[]) => {
      const payload = new Uint8Array(48);
      payload[0] = pad.packetCounter & 0x0f;
      pad.packetCounter = (pad.packetCounter + 1) & 0x0f;
      payload.set(rumbleBytes, 1);
      try {
        await pad.device.sendReport(0x10, payload);
      } catch {
        // Ignore if clone does not support rumble report 0x10
      }
    };
    void sendRumblePacket(BUZZ_RUMBLE);
    window.setTimeout(() => {
      void sendRumblePacket(NEUTRAL_RUMBLE);
    }, durationMs);
    return true;
  }

  public getBatteryForIndex(index: number): SwitchBatteryInfo | null {
    for (const pad of this.pads.values()) {
      if (pad.index === index && pad.device.opened) return pad.battery;
    }
    return null;
  }

  /**
   * Returns virtual Gamepad-compatible objects for all opened WebHID controllers.
   */
  public getVirtualGamepads(): Gamepad[] {
    const out: Gamepad[] = [];
    for (const pad of this.pads.values()) {
      if (!pad.device.opened) continue;
      const buttons: GamepadButton[] = pad.buttons.map((pressed) => ({
        pressed,
        touched: pressed,
        value: pressed ? 1 : 0,
      }));
      const virtualPad = {
        id: pad.id,
        index: pad.index,
        connected: true,
        timestamp: pad.timestamp,
        mapping: 'standard' as GamepadMappingType,
        axes: pad.axes.slice(),
        buttons,
        hapticActuators: [],
        vibrationActuator: {
          playEffect: async () => {
            this.buzz(pad, 120);
            return 'complete';
          },
        },
      } as unknown as Gamepad;
      out.push(virtualPad);
    }
    return out;
  }
}
