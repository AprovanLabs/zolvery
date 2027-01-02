import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtemp, open, rm, writeFile } from 'node:fs/promises';
import { createServer, get, request, type Server, type ServerResponse } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineFeature } from './app';
import { BUDGET } from './config';
import { fileBody, Reply } from './http';
import { fileSender, type OpenFile } from './sender';
import { testServer } from './testing';

const CHUNK = 16 * 1024;
const limits = { chunkBytes: CHUNK, buffers: 2, waiting: 100 };
let dir = '';
const files = new Map<string, Buffer>();
const servers: Server[] = [];

async function make(name: string, size: number) {
  const data = randomBytes(size);
  files.set(name, data);
  await writeFile(join(dir, name), data);
  return join(dir, name);
}
const bytes = (name: string) => files.get(name)!;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'zolvery-sender-'));
  await make('a', CHUNK * 5 + 123);
  await make('b', CHUNK * 3);
  await make('c', 77);
  await make('empty', 0);
  // Larger than the kernel buffers of one connection.
  await make('big', 24 << 20);
});
afterAll(() => rm(dir, { recursive: true, force: true }));
afterEach(async () => {
  for (const s of servers.splice(0)) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
});

type Send = ReturnType<typeof fileSender>;

/** Serves each file by name. `sizes` overrides the length promised. */
async function serve(send: Send, sizes: Record<string, number> = {}) {
  const done: Promise<void>[] = [];
  const server = createServer((req, res) => {
    const name = req.url!.slice(1);
    // Something else on the machine may probe the port.
    if (req.method !== 'GET' || !(Object.hasOwn(sizes, name) || files.has(name))) {
      res.writeHead(404).end();
      return;
    }
    const size = sizes[name] ?? bytes(name).length;
    res.writeHead(200, { 'content-length': String(size) });
    res.flushHeaders();
    done.push(send(res, join(dir, name), size));
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { port, done };
}

/** Reads a whole body, pausing `pause` ms after each piece. Rejects when cut short. */
function read(port: number, name: string, pause = 0): Promise<Buffer> {
  return new Promise((ok, no) => {
    get({ port, host: '127.0.0.1', path: `/${name}`, agent: false }, (res) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => {
        parts.push(c);
        if (!pause) return;
        res.pause();
        setTimeout(() => res.resume(), pause);
      });
      res.on('end', () => ok(Buffer.concat(parts)));
      res.on('error', no);
      res.on('close', () => no(new Error('cut short')));
    }).on('error', no);
  });
}

/** Asks for a file and reads nothing. */
function stall(port: number, name: string) {
  const c = connect({ port, host: '127.0.0.1' });
  c.on('error', () => {});
  c.pause();
  c.write(`GET /${name} HTTP/1.1\r\nHost: x\r\n\r\n`);
  return c;
}

/** Opens real files, noting the buffers used and the files still open. */
function watched(wrap?: (file: OpenFile, path: string) => Partial<OpenFile>) {
  const seen = { buffers: new Set<ArrayBufferLike>(), open: 0, reads: 0 };
  const openFile = async (path: string): Promise<OpenFile> => {
    const file = await open(path);
    seen.open++;
    const own = wrap?.(file, path) ?? {};
    return {
      read(buffer, offset, length, position) {
        seen.buffers.add(buffer.buffer);
        seen.reads++;
        return (own.read ?? file.read.bind(file))(buffer, offset, length, position);
      },
      async close() {
        seen.open--;
        await file.close();
      },
    };
  };
  return { seen, openFile };
}

/** A response whose writes finish only when told to. */
function held() {
  const writes: { chunk: Buffer; copy: Buffer; finish: (e?: Error) => void }[] = [];
  const res = Object.assign(new EventEmitter(), {
    destroyed: false,
    closed: false,
    ended: false,
    write(chunk: Buffer, finish: (e?: Error) => void) {
      writes.push({ chunk, copy: Buffer.from(chunk), finish });
      return false;
    },
    end() {
      res.ended = true;
    },
    destroy() {
      if (res.destroyed) return;
      res.destroyed = res.closed = true;
      res.emit('close');
    },
  });
  return { res, as: res as unknown as ServerResponse, writes };
}

describe('sending files', () => {
  it('sends each file whole, reusing a few buffers', async () => {
    const { seen, openFile } = watched();
    const { port, done } = await serve(fileSender(limits, openFile));
    const names = Array.from({ length: 24 }, (_, i) => ['a', 'b', 'c', 'empty'][i % 4]);
    const got = await Promise.all(names.map((n) => read(port, n)));
    for (const [i, g] of got.entries()) expect(g.equals(bytes(names[i]))).toBe(true);
    await Promise.all(done);
    expect(seen.buffers.size).toBeGreaterThan(0);
    expect(seen.buffers.size).toBeLessThanOrEqual(limits.buffers);
    expect(seen.open).toBe(0);
  });

  it('turns away requests for unknown paths', async () => {
    const { port, done } = await serve(fileSender(limits));
    for (const [method, path] of [
      ['HEAD', '/'],
      ['GET', '/'],
      ['GET', '/toString'],
    ]) {
      const status = await new Promise((ok, no) =>
        request({ port, host: '127.0.0.1', path, method, agent: false }, (res) =>
          res.resume().on('end', () => ok(res.statusCode)),
        )
          .on('error', no)
          .end(),
      );
      expect(status).toBe(404);
    }
    expect(done).toHaveLength(0);
    expect((await read(port, 'c')).equals(bytes('c'))).toBe(true);
  });

  it('sends only the bytes read when reads come up short', async () => {
    const { openFile } = watched((file) => ({
      read: (b, o, n, p) => file.read(b, o, Math.min(n, 1000 + (p % 7)), p),
    }));
    const { port } = await serve(fileSender({ ...limits, buffers: 1 }, openFile));
    expect((await read(port, 'a')).equals(bytes('a'))).toBe(true);
    expect((await read(port, 'c')).equals(bytes('c'))).toBe(true);
  });

  it('sends no more than the promised length', async () => {
    const { port } = await serve(fileSender(limits), { a: CHUNK + 5 });
    expect((await read(port, 'a')).equals(bytes('a').subarray(0, CHUNK + 5))).toBe(true);
  });

  it('serves slow readers alongside quick ones', async () => {
    const { port } = await serve(fileSender({ ...limits, chunkBytes: 256 * 1024 }));
    const names = ['big', 'a', 'b', 'a', 'c'];
    const got = await Promise.all(names.map((n, i) => read(port, n, i ? 0 : 1)));
    for (const [i, g] of got.entries()) expect(g.equals(bytes(names[i]))).toBe(true);
  });

  it('lets a stalled reader hold one buffer and frees it on disconnect', async () => {
    const { seen, openFile } = watched();
    const { port, done } = await serve(fileSender({ ...limits, buffers: 1 }, openFile));
    const c = stall(port, 'big');
    // Wait until the kernel takes no more and reading stops.
    await vi.waitFor(
      async () => {
        const before = seen.reads;
        await new Promise((r) => setTimeout(r, 150));
        expect(before).toBeGreaterThan(0);
        expect(seen.reads).toBe(before);
      },
      { timeout: 10_000 },
    );
    let finished = false;
    const waiting = read(port, 'a').then((g) => {
      finished = true;
      return g;
    });
    await vi.waitFor(() => expect(seen.open).toBe(2));
    await new Promise((r) => setTimeout(r, 200));
    expect(finished).toBe(false);
    c.destroy();
    expect((await waiting).equals(bytes('a'))).toBe(true);
    await Promise.all(done);
    expect(seen.open).toBe(0);
  });

  it('keeps a buffer untouched until its write is done', async () => {
    const { seen, openFile } = watched();
    const send = fileSender({ ...limits, buffers: 1 }, openFile);
    const one = held();
    const two = held();
    const first = send(one.as, join(dir, 'b'), bytes('b').length);
    await vi.waitFor(() => expect(one.writes).toHaveLength(1));
    const second = send(two.as, join(dir, 'a'), bytes('a').length);
    await vi.waitFor(() => expect(seen.open).toBe(2));
    await new Promise((r) => setTimeout(r, 20));
    expect(seen.reads).toBe(1);
    expect(one.writes[0].chunk.equals(one.writes[0].copy)).toBe(true);

    const out = { one: [] as Buffer[], two: [] as Buffer[] };
    const order: string[] = [];
    while (!one.res.ended || !two.res.ended) {
      await vi.waitFor(() => expect(one.writes.length + two.writes.length).toBe(1));
      for (const [name, r] of [
        ['one', one],
        ['two', two],
      ] as const) {
        const w = r.writes.shift();
        if (!w) continue;
        order.push(name);
        out[name].push(Buffer.from(w.chunk));
        w.finish();
      }
      await new Promise((r) => setImmediate(r));
    }
    await Promise.all([first, second]);
    expect(Buffer.concat(out.one).equals(bytes('b'))).toBe(true);
    expect(Buffer.concat(out.two).equals(bytes('a'))).toBe(true);
    // The two responses took turns.
    expect(order.slice(0, 4)).toEqual(['one', 'two', 'one', 'two']);
    expect(seen.buffers.size).toBe(1);
  });

  for (const how of ['close', 'error'] as const) {
    it(`never reuses a buffer whose write ended in ${how}`, async () => {
      const { seen, openFile } = watched();
      const send = fileSender({ ...limits, buffers: 1 }, openFile);
      const one = held();
      const first = send(one.as, join(dir, 'a'), bytes('a').length);
      await vi.waitFor(() => expect(one.writes).toHaveLength(1));
      const [left] = one.writes;
      if (how === 'close') one.res.destroy();
      else left.finish(new Error('broken'));
      await first;
      expect(one.res.destroyed).toBe(true);
      expect(one.res.listenerCount('close')).toBe(0);
      left.finish();

      const two = held();
      const second = send(two.as, join(dir, 'c'), bytes('c').length);
      await vi.waitFor(() => expect(two.writes).toHaveLength(1));
      expect(left.chunk.equals(left.copy)).toBe(true);
      two.writes[0].finish();
      await second;
      expect(seen.open).toBe(0);
    });
  }

  it('skips responses that closed before or while waiting', async () => {
    const { seen, openFile } = watched();
    const send = fileSender({ ...limits, buffers: 1 }, openFile);
    const early = held();
    early.res.destroy();
    await send(early.as, join(dir, 'a'), 10);
    expect(seen.open).toBe(0);

    const one = held();
    const two = held();
    const first = send(one.as, join(dir, 'c'), bytes('c').length);
    await vi.waitFor(() => expect(one.writes).toHaveLength(1));
    const second = send(two.as, join(dir, 'a'), bytes('a').length);
    await vi.waitFor(() => expect(seen.open).toBe(2));
    two.res.destroy();
    one.writes[0].finish();
    await Promise.all([first, second]);
    expect(two.writes).toHaveLength(0);
    expect(seen.reads).toBe(1);
    expect(seen.open).toBe(0);
  });

  it('drops responses past the waiting limit', async () => {
    const { seen, openFile } = watched();
    const send = fileSender({ ...limits, buffers: 1, waiting: 1 }, openFile);
    const [one, two, three] = [held(), held(), held()];
    const go = (r: ReturnType<typeof held>) => send(r.as, join(dir, 'c'), bytes('c').length);
    const first = go(one);
    await vi.waitFor(() => expect(one.writes).toHaveLength(1));
    const second = go(two);
    await vi.waitFor(() => expect(seen.open).toBe(2));
    await go(three);
    expect(three.res.destroyed).toBe(true);
    one.writes[0].finish();
    await vi.waitFor(() => expect(two.writes).toHaveLength(1));
    two.writes[0].finish();
    await Promise.all([first, second]);
    expect(two.res.ended).toBe(true);
    expect(seen.open).toBe(0);
  });

  it('drops the response when a file is missing, unreadable, or short', async () => {
    const { seen, openFile } = watched((file, path) =>
      path.endsWith('/b')
        ? {
            read: (b, o, n, p) =>
              p > 0 ? Promise.reject(new Error('EIO')) : file.read(b, o, n, p),
          }
        : {},
    );
    const { port, done } = await serve(fileSender({ ...limits, buffers: 1 }, openFile), {
      missing: 10,
      '': 10,
      a: bytes('a').length + 1,
    });
    // '' opens the folder, which fails on the first read.
    for (const name of ['missing', '', 'a', 'b']) await expect(read(port, name)).rejects.toThrow();
    await Promise.all(done);
    expect(seen.open).toBe(0);
    expect((await read(port, 'c')).equals(bytes('c'))).toBe(true);
    expect(seen.buffers.size).toBe(1);
  });

  it('carries large files through the server and frees stalled readers', async () => {
    const was = BUDGET.stallMs;
    const large = (await fileBody(join(dir, 'big')))!;
    const small = (await fileBody(join(dir, 'a'), false))!;
    const s = await testServer([
      defineFeature({
        name: 'files',
        setup(app) {
          app.route('GET /big', () => new Reply(large, {}));
          app.route('GET /a', () => new Reply(small, {}));
        },
      }),
    ]);
    try {
      const port = Number(new URL(s.url).port);
      const got = await Promise.all(Array.from({ length: 20 }, () => read(port, 'a')));
      for (const g of got) expect(g.equals(bytes('a'))).toBe(true);
      const head = await new Promise((ok, no) =>
        request({ port, host: '127.0.0.1', path: '/big', method: 'HEAD', agent: false }, (res) =>
          res.resume().on('end', () => ok(res.headers['content-length'])),
        )
          .on('error', no)
          .end(),
      );
      expect(head).toBe(String(large.size));
      expect((await read(port, 'big')).equals(bytes('big'))).toBe(true);

      BUDGET.stallMs = 300;
      const open = () => new Promise<number>((r) => s.server.getConnections((_, n) => r(n)));
      await vi.waitFor(async () => expect(await open()).toBe(0));
      const c = stall(port, 'big');
      await vi.waitFor(async () => expect(await open()).toBe(1));
      await vi.waitFor(async () => expect(await open()).toBe(0), { timeout: 4000 });
      c.destroy();
    } finally {
      BUDGET.stallMs = was;
      await s.close();
    }
  });
});
