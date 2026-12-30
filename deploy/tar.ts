// A minimal tar stream of regular files, readable by ordinary tar tools.
import { Buffer } from 'node:buffer';

const BLOCK = 512;
const padding = (size: number) => (BLOCK - (size % BLOCK)) % BLOCK;

function checksum(h: Buffer) {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : h[i];
  return sum;
}

function header(name: string, size: number, type: string, mtime: number): Buffer {
  const h = Buffer.alloc(BLOCK);
  const octal = (n: number, at: number, len: number) =>
    h.write(
      `${Math.floor(n)
        .toString(8)
        .padStart(len - 1, '0')}\0`,
      at,
      len,
      'ascii',
    );
  h.write(name.slice(0, 99), 0, 100);
  octal(0o600, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(mtime / 1000, 136, 12);
  h.write(type, 156);
  h.write('ustar  \0', 257, 'ascii');
  h.write(`${checksum(h).toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
  return h;
}

const pad = (size: number) => Buffer.alloc(padding(size));

/** The bytes of one file entry. `body` must yield exactly `size` bytes. */
export async function* entry(
  name: string,
  size: number,
  body: AsyncIterable<Buffer> | Iterable<Buffer>,
  mtime = Date.now(),
): AsyncGenerator<Buffer> {
  if (size >= 8 ** 11) throw new Error(`${name} is too large to archive`);
  if (Buffer.byteLength(name) > 99) {
    const long = Buffer.from(`${name}\0`);
    yield header('././@LongLink', long.length, 'L', mtime);
    yield long;
    yield pad(long.length);
  }
  yield header(name, size, '0', mtime);
  let sent = 0;
  for await (const chunk of body) {
    sent += chunk.length;
    if (sent > size) break;
    yield chunk;
  }
  if (sent !== size) throw new Error(`${name} changed while it was being archived`);
  yield pad(size);
}

export const end = () => Buffer.alloc(BLOCK * 2);

/** Reads exact lengths from a stream of chunks. */
class Reader {
  private chunks: Buffer[] = [];
  private held = 0;
  private it: AsyncIterator<Buffer>;
  constructor(source: AsyncIterable<Buffer>) {
    this.it = source[Symbol.asyncIterator]();
  }
  private async fill() {
    const r = await this.it.next();
    if (r.done) throw new Error('The archive is cut short');
    this.chunks.push(r.value);
    this.held += r.value.length;
  }
  /** Up to `max` bytes, at least one. */
  async some(max: number): Promise<Buffer> {
    if (!this.held) await this.fill();
    const c = this.chunks[0];
    const out = c.subarray(0, max);
    if (out.length === c.length) this.chunks.shift();
    else this.chunks[0] = c.subarray(out.length);
    this.held -= out.length;
    return out;
  }
  async take(n: number): Promise<Buffer> {
    while (this.held < n) await this.fill();
    const parts: Buffer[] = [];
    for (let left = n; left > 0; ) {
      const c = await this.some(left);
      parts.push(c);
      left -= c.length;
    }
    return Buffer.concat(parts);
  }
  /** Reads to the end, so that a damaged compressed stream is noticed. */
  async drain() {
    while (!(await this.it.next()).done);
  }
}

const text = (h: Buffer, at: number, len: number) => {
  const f = h.subarray(at, at + len);
  const z = f.indexOf(0);
  return f.subarray(0, z < 0 ? len : z).toString();
};

/** Calls `each` for every file. Refuses links, folders, and anything else. */
export async function readTar(
  source: AsyncIterable<Buffer>,
  each: (name: string, size: number, body: AsyncIterable<Buffer>) => Promise<void>,
) {
  const r = new Reader(source);
  let long: string | null = null;
  for (;;) {
    const h = await r.take(BLOCK);
    if (h.every((b) => b === 0)) break;
    const size = Number.parseInt(text(h, 124, 12), 8);
    if (Number.parseInt(text(h, 148, 8), 8) !== checksum(h) || !(size >= 0))
      throw new Error('This is not a valid backup archive');
    const type = String.fromCharCode(h[156] || 48);
    if (type === 'L' && size <= 4096) {
      long = text(await r.take(size), 0, size);
    } else if (type === '0') {
      let left = size;
      const body = (async function* () {
        while (left > 0) {
          const c = await r.some(left);
          left -= c.length;
          yield c;
        }
      })();
      await each(long ?? text(h, 0, 100), size, body);
      if (left) throw new Error('An archive entry was not read');
      long = null;
    } else throw new Error('The archive holds something other than plain files');
    await r.take(padding(size));
  }
  await r.drain();
}
