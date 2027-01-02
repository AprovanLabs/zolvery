import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

const IV = 12;
const TAG = 16;

/** Encrypts values for a device to keep. Only this server can read or make them. */
export function vault<T>(hexKey: string, most: number) {
  const key = Buffer.from(hexKey, 'hex');
  return {
    seal(value: T): string {
      const iv = randomBytes(IV);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(deflateRawSync(JSON.stringify(value))), c.final()]);
      return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
    },
    /** Null for anything this vault didn't seal. */
    open(token: string): T | null {
      try {
        const raw = Buffer.from(token, 'base64url');
        const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV), { authTagLength: TAG });
        d.setAuthTag(raw.subarray(IV, IV + TAG));
        const body = Buffer.concat([d.update(raw.subarray(IV + TAG)), d.final()]);
        return JSON.parse(inflateRawSync(body, { maxOutputLength: most }).toString());
      } catch {
        return null;
      }
    },
  };
}
