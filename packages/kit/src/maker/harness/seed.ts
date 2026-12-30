// Replaces runtime/seed inside sandboxed tests, which have no Web Crypto.
import { chachaBlock, type Seed } from '../../runtime/chance';

export function deriveSeed(secret: string, ...parts: string[]): Seed {
  const text = JSON.stringify([secret, ...parts]);
  const key = new Uint32Array(8);
  for (let i = 0; i < text.length; i++) {
    const k = i % 8;
    key[k] = Math.imul(key[k] ^ text.charCodeAt(i), 0x01000193) + i;
  }
  const out = chachaBlock(key, 0, new Uint32Array(3));
  let hex = '';
  for (let i = 0; i < 8; i++) hex += out[i].toString(16).padStart(8, '0');
  return hex;
}

export const newSeed = (): Seed => deriveSeed('zolvery-test');
