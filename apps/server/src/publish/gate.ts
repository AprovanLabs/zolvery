import { createHmac, timingSafeEqual } from 'node:crypto';
import type { FileGate, FileUrls } from '../core/catalog';
import { BUDGET } from '../core/config';
import { iconUrl, type MakerDb } from './db';

const TOKEN = /^([0-9a-f]{32})([0-9a-f]{8})([0-9a-f]{32})$/;

/**
 * Signed, expiring addresses for versions that aren't public. The frame host
 * gets no session cookie, so the address itself is the permission. Addresses
 * stay the same within one period, so open frames don't reload. `built` gives
 * the icon of a first-party version that is unlisted, or undefined for any other.
 */
export async function fileGate(
  db: MakerDb,
  frameOrigin: string | null,
  built: (version: string) => { icon: string | null } | undefined = () => undefined,
  now = () => Date.now(),
): Promise<FileGate & { sign(version: string, icon: string | null): FileUrls }> {
  const key = await db.key();
  const period = BUDGET.review.fileMs;
  const mac = (body: string) => createHmac('sha256', key).update(body).digest('hex').slice(0, 32);
  const sign = (version: string, icon: string | null): FileUrls => {
    const until = Math.ceil(((Math.floor(now() / period) + 2) * period) / 1000);
    const body = version + until.toString(16).padStart(8, '0');
    const t = body + mac(body);
    return {
      frame: `${frameOrigin ?? ''}/f/${t}`,
      rules: `/g/${t}/rules.js`,
      icon: iconUrl(t, icon),
    };
  };
  return {
    sign,
    async urls(version) {
      const b = built(version);
      if (b) return sign(version, b.icon);
      const v = await db.exposure(version);
      return v && (v.unlisted || !(v.approved && v.listed !== null)) ? sign(version, v.icon) : null;
    },
    open(token) {
      const m = TOKEN.exec(token);
      if (!m || Number.parseInt(m[2], 16) * 1000 <= now()) return null;
      const want = Buffer.from(mac(m[1] + m[2]));
      return timingSafeEqual(want, Buffer.from(m[3])) ? m[1] : null;
    },
  };
}
