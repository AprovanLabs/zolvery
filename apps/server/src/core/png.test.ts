import { deflateSync } from 'node:zlib';
import { expect, it } from 'vitest';
import {
  decodeSquare,
  encodePng,
  encodeSquare,
  packPixels,
  pngChunk,
  resizeSquare,
  unpackPixels,
} from './png';

const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const head = (w: number, h = w, type = 6, depth = 8, lace = 0) => {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0);
  b.writeUInt32BE(h, 4);
  b.set([depth, type, 0, 0, lace], 8);
  return pngChunk('IHDR', b);
};
const end = pngChunk('IEND', Buffer.alloc(0));
const idat = (raw: Buffer) => pngChunk('IDAT', deflateSync(raw));
const png = (...parts: Buffer[]) => Buffer.concat([SIG, ...parts]);

const noise = (n: number) => {
  let x = 7;
  return Buffer.from(
    Array.from({ length: n }, (_, i) => {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      return i % 97 < 50 ? (i * 3) & 255 : (x >> 16) & 255;
    }),
  );
};

it('reads back what it writes', () => {
  const px = noise(32 * 32 * 3);
  expect(decodeSquare(encodeSquare(px, 32), 32)).toEqual(px);
});

it('undoes every filter', () => {
  // Two rows of two RGB pixels, each encoding the same values.
  const want = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120];
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const d = [a, b, c].map((v) => Math.abs(p - v));
    return [a, b, c][d.indexOf(Math.min(...d))];
  };
  for (let f = 0; f < 5; f++) {
    const raw: number[] = [];
    for (let y = 0; y < 2; y++) {
      raw.push(f);
      for (let i = 0; i < 6; i++) {
        const at = y * 6 + i;
        const a = i >= 3 ? want[at - 3] : 0;
        const b = y ? want[at - 6] : 0;
        const c = y && i >= 3 ? want[at - 9] : 0;
        raw.push((want[at] - [0, a, b, (a + b) >> 1, paeth(a, b, c)][f]) & 255);
      }
    }
    expect([...decodeSquare(encodePng(2, 2, Buffer.from(raw)), 2)!]).toEqual(want);
  }
});

it('lays transparency over white and joins split data', () => {
  const z = deflateSync(Buffer.from([0, 0, 0, 0, 0]));
  const file = png(
    head(1),
    pngChunk('IDAT', z.subarray(0, 4)),
    pngChunk('IDAT', z.subarray(4)),
    end,
  );
  expect([...decodeSquare(file, 1)!]).toEqual([255, 255, 255]);
});

it('refuses anything else', () => {
  const good = Buffer.from([0, 1, 2, 3, 255]);
  const ok = png(head(1), idat(good), end);
  expect(decodeSquare(ok, 1)).not.toBeNull();
  const flipped = Buffer.from(ok);
  flipped[20] ^= 1;
  for (const bad of [
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    ok.subarray(0, ok.length - 5),
    flipped,
    png(head(2), idat(good), end),
    png(head(1, 2), idat(good), end),
    png(head(100_000), idat(good), end),
    png(head(1, 1, 3), idat(good), end),
    png(head(1, 1, 6, 16), idat(good), end),
    png(head(1, 1, 6, 8, 1), idat(good), end),
    png(idat(good), head(1), end),
    png(head(1), head(1), idat(good), end),
    png(head(1), pngChunk('WHAT', good), idat(good), end),
    png(head(1), end),
    png(head(1), idat(Buffer.alloc(1_000_000)), end),
    png(head(1), idat(good.subarray(1)), end),
    png(head(1), idat(Buffer.from([5, 1, 2, 3, 4])), end),
    png(head(1), pngChunk('IDAT', good), end),
  ])
    expect(decodeSquare(bad, 1)).toBeNull();
});

it('averages pixels when shrinking', () => {
  const px = Buffer.from([0, 0, 0, 100, 100, 100, 100, 100, 100, 200, 200, 200]);
  expect([...resizeSquare(px, 2, 1)]).toEqual([100, 100, 100]);
  expect(resizeSquare(px, 2, 3)).toHaveLength(27);
  const row = [0, 90, 180].flatMap((v) => [v, v, v]);
  const uneven = resizeSquare(Buffer.from([...row, ...row, ...row]), 3, 2);
  expect([uneven[0], uneven[3]]).toEqual([30, 150]);
  expect(resizeSquare(Buffer.alloc(240 * 240 * 3, 255), 240, 192).every((v) => v === 255)).toBe(
    true,
  );
  const into = Buffer.alloc(27, 9);
  expect(resizeSquare(px, 2, 3, 3, into)).toBe(into);
  expect(into).toEqual(resizeSquare(px, 2, 3));
  expect(resizeSquare(px, 2, 2, 3, into.subarray(0, 12))).toEqual(px);
});

it('packs pixels for drawing', () => {
  const px = Buffer.alloc(12, 7);
  expect(unpackPixels(packPixels(px), 2)).toEqual(px);
  expect(() => unpackPixels(packPixels(px), 1)).toThrow();
  expect(() => unpackPixels(packPixels(px), 3)).toThrow();
});
