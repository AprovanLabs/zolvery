import type { Random } from '../api';

/** A 256-bit seed as 64 lowercase hex characters. */
export type Seed = string;

const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));

export function isSeed(value: unknown): value is Seed {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

function seedWords(seed: Seed): Uint32Array {
  if (!isSeed(seed)) throw new Error('A seed must be 64 hex characters');
  const words = new Uint32Array(8);
  for (let i = 0; i < 32; i++) {
    words[i >> 2] |= Number.parseInt(seed.slice(i * 2, i * 2 + 2), 16) << ((i & 3) * 8);
  }
  return words;
}

/** One ChaCha20 block (RFC 8439). */
export function chachaBlock(key: Uint32Array, counter: number, nonce: Uint32Array): Uint32Array {
  const s = new Uint32Array(16);
  s.set([0x61707865, 0x3320646e, 0x79622d32, 0x6b206574]);
  s.set(key, 4);
  s[12] = counter;
  s.set(nonce, 13);
  const x = s.slice();
  const q = (a: number, b: number, c: number, d: number) => {
    x[a] += x[b];
    x[d] = rotl(x[d] ^ x[a], 16);
    x[c] += x[d];
    x[b] = rotl(x[b] ^ x[c], 12);
    x[a] += x[b];
    x[d] = rotl(x[d] ^ x[a], 8);
    x[c] += x[d];
    x[b] = rotl(x[b] ^ x[c], 7);
  };
  for (let i = 0; i < 10; i++) {
    q(0, 4, 8, 12);
    q(1, 5, 9, 13);
    q(2, 6, 10, 14);
    q(3, 7, 11, 15);
    q(0, 5, 10, 15);
    q(1, 6, 11, 12);
    q(2, 7, 8, 13);
    q(3, 4, 9, 14);
  }
  for (let i = 0; i < 16; i++) x[i] += s[i];
  return x;
}

/** Independent streams from one seed. */
export const Stream = { play: 0, bot: 1, content: 2, personal: 3 } as const;
export type StreamId = (typeof Stream)[keyof typeof Stream];

export interface ChanceStream extends Random {
  /** How many 32-bit words have been drawn. Store it to resume. */
  readonly cursor: number;
}

const TWO_32 = 4294967296;

/** A resumable ChaCha20 stream. `salt` separates streams of the same kind. */
export function chance(
  seed: Seed,
  cursor = 0,
  stream: StreamId = Stream.play,
  salt = 0,
): ChanceStream {
  const key = seedWords(seed);
  const nonce = new Uint32Array([stream, salt % TWO_32, Math.floor(salt / TWO_32)]);
  let at = cursor;
  let block: Uint32Array | null = null;
  let blockAt = -1;

  const word = (): number => {
    const b = Math.floor(at / 16);
    if (b !== blockAt) {
      if (b >= TWO_32) throw new Error('Chance stream exhausted');
      block = chachaBlock(key, b, nonce);
      blockAt = b;
    }
    return block![at++ % 16];
  };
  const below = (n: number): number => {
    if (!Number.isInteger(n) || n < 1 || n > TWO_32) throw new Error(`Invalid range of ${n}`);
    const limit = TWO_32 - (TWO_32 % n);
    for (;;) {
      const w = word();
      if (w < limit) return w % n;
    }
  };

  return {
    get cursor() {
      return at;
    },
    next: () =>
      (word() >>> 5) * 67108864 * (1 / 9007199254740992) + (word() >>> 6) / 9007199254740992,
    int(min, max) {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max < min) {
        throw new Error(`Invalid range ${min}..${max}`);
      }
      return min + below(max - min + 1);
    },
    die: (sides = 6) => 1 + below(sides),
    pick(items) {
      if (!items.length) throw new Error('Cannot pick from an empty list');
      return items[below(items.length)];
    },
    shuffle(items) {
      const out = items.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = below(i + 1);
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
  };
}
