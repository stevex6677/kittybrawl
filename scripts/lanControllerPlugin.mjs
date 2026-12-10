import os from 'node:os';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';

const WS_PATH = '/__ws/controller';
const API_PATH = '/__api/lan-info';
const MAX_PHONE_SLOTS = 16;
const MAX_PLAYERS = 10;

const IGNORED_IFACE_RE = /^(lo|utun|awdl|llw|bridge|anpi|ap|docker|veth|br-|vmnet|vboxnet|tailscale|zt)/i;

function scoreInterface(ifaceName, addr) {
  let score = 0;
  if (/^(en0|en1|wlan0|wlp|wi-fi)/i.test(ifaceName)) score += 100;
  else if (/^(en|eth|eno|enp)/i.test(ifaceName)) score += 60;
  if (addr.startsWith('192.168.')) score += 40;
  else if (addr.startsWith('10.')) score += 30;
  else if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(addr)) score += 20;
  if (IGNORED_IFACE_RE.test(ifaceName)) score -= 200;
  if (addr.startsWith('169.254.')) score -= 300;
  return score;
}

export function getLanAddresses() {
  const ifaces = os.networkInterfaces();
  const candidates = [];
  for (const [name, entries] of Object.entries(ifaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue;
      candidates.push({
        name,
        address: info.address,
        score: scoreInterface(name, info.address),
      });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  const unique = [];
  const seen = new Set();
  for (const c of candidates) {
    if (seen.has(c.address)) continue;
    seen.add(c.address);
    unique.push(c.address);
  }
  return unique;
}

function attachLanController(httpServer, middlewares) {
  const wss = new WebSocketServer({ noServer: true });
  /** @type {Set<import('ws').WebSocket>} */
  const hosts = new Set();
  /**
   * Active connected phones keyed by clientId
   * @type {Map<string, { ws: import('ws').WebSocket, clientId: string, slot: number, name: string, state: { stickX: number, stickY: number, buttons: number, seq: number }, alive: boolean }>}
   */
  const phones = new Map();
  /** Remembers slot preference per clientId across quick reconnects */
  const slotMemory = new Map();

  function allocateSlot(clientId) {
    const used = new Set();
    for (const entry of phones.values()) {
      used.add(entry.slot);
    }
    const remembered = slotMemory.get(clientId);
    if (
      typeof remembered === 'number' &&
      remembered >= 0 &&
      remembered < MAX_PHONE_SLOTS &&
      !used.has(remembered)
    ) {
      return remembered;
    }
    for (let s = 0; s < MAX_PHONE_SLOTS; s++) {
      if (!used.has(s)) {
        slotMemory.set(clientId, s);
        return s;
      }
    }
    return -1;
  }

  function safeSend(ws, payload) {
    if (ws.readyState === 1 /* OPEN */) {
      ws.send(JSON.stringify(payload));
    }
  }

  function broadcastToHosts(payload) {
    const serialized = JSON.stringify(payload);
    for (const host of hosts) {
      if (host.readyState === 1) {
        host.send(serialized);
      }
    }
  }

  function broadcastToPhones(payload) {
    const serialized = JSON.stringify(payload);
    for (const entry of phones.values()) {
      if (entry.ws.readyState === 1) {
        entry.ws.send(serialized);
      }
    }
  }

  function snapshotPhones() {
    return Array.from(phones.values())
      .sort((a, b) => a.slot - b.slot)
      .map((p) => ({
        clientId: p.clientId,
        slot: p.slot,
        name: p.name,
        state: p.state,
      }));
  }

  // Upgrade handler scoped strictly to WS_PATH so Vite HMR WS is unaffected
  httpServer.on('upgrade', (req, socket, head) => {
    const rawUrl = req.url || '';
    if (!rawUrl.startsWith(WS_PATH)) return;
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (ws, req) => {
    const url = new URL(req.url || WS_PATH, 'http://localhost');
    const role = url.searchParams.get('role') || 'phone';

    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    if (role === 'host') {
      hosts.add(ws);
      safeSend(ws, {
        type: 'snapshot',
        phones: snapshotPhones(),
      });
      broadcastToPhones({ type: 'host_status', hostConnected: true });

      ws.on('message', (raw) => {
        let msg;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'feedback' && typeof msg.clientId === 'string') {
          const target = phones.get(msg.clientId);
          if (target) safeSend(target.ws, msg);
        } else if (msg.type === 'rumble' && typeof msg.clientId === 'string') {
          const target = phones.get(msg.clientId);
          if (target) safeSend(target.ws, msg);
        } else if (msg.type === 'kick' && typeof msg.clientId === 'string') {
          const target = phones.get(msg.clientId);
          if (target) {
            try {
              target.ws.close(4001, 'Disconnected by host');
            } catch {
              // ignore
            }
          }
        }
      });

      ws.on('close', () => {
        hosts.delete(ws);
        if (hosts.size === 0) {
          broadcastToPhones({ type: 'host_status', hostConnected: false });
        }
      });
      return;
    }

    // Phone client
    const rawClientId = (url.searchParams.get('clientId') || '').trim();
    const clientId =
      rawClientId && rawClientId.length <= 64
        ? rawClientId
        : `p-${Math.random().toString(36).slice(2, 10)}`;
    const rawName = (url.searchParams.get('name') || '').trim().slice(0, 24);

    // Replace existing socket for the same clientId seamlessly
    const existing = phones.get(clientId);
    if (existing) {
      phones.delete(clientId);
      try {
        existing.ws.terminate();
      } catch {
        // ignore
      }
    }

    const slot = allocateSlot(clientId);
    if (slot < 0) {
      safeSend(ws, { type: 'error', code: 'ROOM_FULL', message: 'Controller slots are full.' });
      ws.close(4002, 'Room full');
      return;
    }

    const entry = {
      ws,
      clientId,
      slot,
      name: rawName || `Phone ${slot + 1}`,
      state: { stickX: 0, stickY: 0, buttons: 0, seq: 0 },
      alive: true,
    };
    phones.set(clientId, entry);

    safeSend(ws, {
      type: 'welcome',
      clientId,
      slot,
      name: entry.name,
      hostConnected: hosts.size > 0,
    });

    broadcastToHosts({
      type: 'phone_joined',
      clientId: entry.clientId,
      slot: entry.slot,
      name: entry.name,
      state: entry.state,
    });

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'state') {
        const stickX =
          typeof msg.stickX === 'number' && Number.isFinite(msg.stickX)
            ? Math.max(-1, Math.min(1, msg.stickX))
            : 0;
        const stickY =
          typeof msg.stickY === 'number' && Number.isFinite(msg.stickY)
            ? Math.max(-1, Math.min(1, msg.stickY))
            : 0;
        const buttons = typeof msg.buttons === 'number' ? msg.buttons | 0 : 0;
        const seq = typeof msg.seq === 'number' ? msg.seq : entry.state.seq + 1;
        entry.state = { stickX, stickY, buttons, seq };
        broadcastToHosts({
          type: 'phone_state',
          clientId: entry.clientId,
          slot: entry.slot,
          stickX,
          stickY,
          buttons,
          seq,
        });
      } else if (msg.type === 'rename' && typeof msg.name === 'string') {
        const trimmed = msg.name.trim().slice(0, 24);
        if (trimmed) {
          entry.name = trimmed;
          broadcastToHosts({
            type: 'phone_renamed',
            clientId: entry.clientId,
            slot: entry.slot,
            name: entry.name,
          });
        }
      } else if (msg.type === 'ping') {
        safeSend(ws, { type: 'pong', t: msg.t });
      }
    });

    ws.on('close', () => {
      // Only remove if this socket is still the active one for clientId
      if (phones.get(clientId)?.ws === ws) {
        phones.delete(clientId);
        broadcastToHosts({
          type: 'phone_left',
          clientId,
          slot: entry.slot,
        });
      }
    });
  });

  // Periodic keepalive ping so dropped phones disconnect promptly
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.isAlive === false) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      try {
        ws.ping();
      } catch {
        // ignore
      }
    }
  }, 5000);

  httpServer.on('close', () => {
    clearInterval(heartbeat);
    wss.close();
  });

  // HTTP endpoint returning LAN IP candidates + QR SVG for /controller.html
  middlewares.use(API_PATH, async (req, res) => {
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.end('Method Not Allowed');
      return;
    }
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const requestedIp = (reqUrl.searchParams.get('ip') || '').trim();
      const addresses = getLanAddresses();
      const addrInfo = httpServer.address();
      const port =
        (addrInfo && typeof addrInfo === 'object' ? addrInfo.port : null) ||
        Number((req.headers.host || '').split(':')[1]) ||
        5173;
      const preferredAddress =
        (requestedIp && addresses.includes(requestedIp) ? requestedIp : addresses[0]) ||
        'localhost';
      const controllerUrl = `http://${preferredAddress}:${port}/controller.html`;
      const qrSvg = await QRCode.toString(controllerUrl, {
        type: 'svg',
        margin: 1,
        width: 220,
        color: {
          dark: '#14111d',
          light: '#ffffff',
        },
      });
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store');
      res.end(
        JSON.stringify({
          addresses,
          preferredAddress,
          port,
          controllerUrl,
          qrSvg,
          connectedPhones: phones.size,
          maxPlayers: MAX_PLAYERS,
        })
      );
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Failed to read LAN info',
        })
      );
    }
  });
}

export function lanControllerPlugin() {
  return {
    name: 'kitty-brawl-lan-controller',
    configureServer(server) {
      if (server.httpServer) {
        attachLanController(server.httpServer, server.middlewares);
      }
    },
    configurePreviewServer(server) {
      if (server.httpServer) {
        attachLanController(server.httpServer, server.middlewares);
      }
    },
  };
}
