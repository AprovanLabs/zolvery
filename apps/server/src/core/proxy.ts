// Finds the address of the client behind trusted reverse proxies.
import type { IncomingMessage } from 'node:http';
import { BlockList, isIP } from 'node:net';

/** Loopback and private ranges, where a proxy on the same host or container network sits. */
const PRIVATE = [
  '127.0.0.0/8',
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '::1/128',
  'fc00::/7',
];
/** Longest chain of proxies followed. */
const MAX_HOPS = 16;

/** An address in canonical form, or null. IPv4 mapped into IPv6 becomes IPv4. */
function normalize(raw: string | undefined): string | null {
  const ip = (raw ?? '').trim().replace(/^::ffff:(?=\d+\.)/i, '');
  const kind = isIP(ip);
  if (kind === 4) return ip;
  if (kind !== 6 || ip.includes('%')) return null;
  return new URL(`http://[${ip}]`).hostname.slice(1, -1);
}
const family = (ip: string) => (isIP(ip) === 6 ? 'ipv6' : 'ipv4');

export type Trusted = (ip: string) => boolean;

/** Reads `TRUSTED_PROXIES`: addresses and CIDR ranges, or `private`. Empty trusts no one. */
export function trustedProxies(raw = ''): Trusted {
  const list = new BlockList();
  const entries = raw
    .split(/[,\s]+/)
    .filter(Boolean)
    .flatMap((e) => (e === 'private' ? PRIVATE : [e]));
  for (const entry of entries) {
    const [addr, bits, extra] = entry.split('/');
    const ip = normalize(addr);
    const max = ip && isIP(ip) === 6 ? 128 : 32;
    const prefix = bits === undefined ? max : /^\d{1,3}$/.test(bits) ? Number(bits) : -1;
    if (!ip || extra !== undefined || prefix < 0 || prefix > max)
      throw new Error(`TRUSTED_PROXIES has a malformed address: ${entry}`);
    list.addSubnet(ip, prefix, family(ip));
  }
  return entries.length ? (ip) => list.check(ip, family(ip)) : () => false;
}

/**
 * The client's address. `X-Forwarded-For` counts only when the peer is a trusted
 * proxy, and is read from the right until the first address that isn't one.
 */
export function clientIp(req: IncomingMessage, trusted: Trusted): string {
  const peer = req.socket.remoteAddress ?? '';
  let ip = normalize(peer);
  if (!ip) return peer;
  const header = req.headers['x-forwarded-for'];
  if (!header || !trusted(ip)) return ip;
  const hops = String(header).split(',').slice(-MAX_HOPS);
  for (let i = hops.length - 1; i >= 0 && trusted(ip); i--) {
    const hop = normalize(hops[i]);
    if (!hop) break;
    ip = hop;
  }
  return ip;
}
