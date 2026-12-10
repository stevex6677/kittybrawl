import os from 'node:os';

/**
 * Dev-only helper: list this machine's LAN IPv4 addresses (best first) so the
 * phone-controller QR code can point at a reachable host when the game is
 * opened via localhost. Evaluated by vite.config.js at dev-server start; never
 * shipped in the static build.
 */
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
