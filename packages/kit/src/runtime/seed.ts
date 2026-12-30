import type { Seed } from './chance';

const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** A fresh seed from the platform's secure generator. */
export function newSeed(): Seed {
  return hex(globalThis.crypto.getRandomValues(new Uint8Array(32)));
}

/** Derives a child seed, such as one game's seed for one day. */
export async function deriveSeed(secret: string, ...parts: string[]): Promise<Seed> {
  const enc = new TextEncoder();
  const { subtle } = globalThis.crypto;
  const key = await subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await subtle.sign('HMAC', key, enc.encode(JSON.stringify(parts)));
  return hex(new Uint8Array(mac));
}
