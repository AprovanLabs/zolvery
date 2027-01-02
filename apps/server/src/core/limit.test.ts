import { get } from 'node:http';
import { connect } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineFeature } from './app';
import { BUDGET } from './config';
import { Reply } from './http';
import { allowance, clientKey, gauge, limiter, slots, slotsPerKey } from './limit';
import { acceptSocket } from './socket';
import { testServer } from './testing';

let s: Awaited<ReturnType<typeof testServer>> | undefined;
afterEach(async () => {
  await s?.close();
  s = undefined;
});

const from = (ip: string) => ({ 'x-forwarded-for': ip });
const proxied = { ZOLVERY_DEV: '0', TRUSTED_PROXIES: '127.0.0.1' };

/** Sends raw bytes and keeps the connection half open. */
function raw(url: string, text: string) {
  const c = connect({ port: Number(new URL(url).port), host: '127.0.0.1', allowHalfOpen: true });
  c.on('error', () => {});
  c.write(text);
  let got = '';
  c.on('data', (d) => (got += d));
  return { c, got: () => got };
}
const open = () => new Promise<number>((r) => s!.server.getConnections((_, n) => r(n)));

describe('limits', () => {
  it('counts per key and window', () => {
    let t = 0;
    const hit = limiter(2, 100, () => t);
    hit('a');
    hit('a');
    expect(() => hit('a')).toThrow(/Slow down/);
    hit('b');
    t = 100;
    hit('a');
  });

  it('forgets the oldest key when full', () => {
    let t = 0;
    const hit = limiter(1, 100, () => t);
    hit('old');
    t = 100;
    hit('kept');
    for (let i = 1; i < BUDGET.client.keys; i++) hit(`k${i}`);
    expect(() => hit('kept')).toThrow();
    hit('more');
    hit('kept');
  });

  it('caps what one key holds', () => {
    const hold = gauge(1);
    const release = hold('a')!;
    expect(hold('a')).toBeNull();
    expect(hold('b')).not.toBeNull();
    release();
    release();
    expect(hold('a')).not.toBeNull();
    expect(hold('a')).toBeNull();
  });

  it('lets a caller decide past a limit', () => {
    let over = 0;
    const hit = limiter(
      1,
      100,
      () => 0,
      () => void over++,
    );
    hit('a');
    hit('a');
    expect(over).toBe(1);
  });

  it('allows work a share of the time', () => {
    let t = 0;
    const time = allowance(0.5, 100, () => t);
    expect(time.left()).toBe(1);
    t = 400;
    time.spend(400);
    expect(time.left()).toBe(0);
    t = 700;
    expect(time.left()).toBe(0.5);
    t = 5000;
    expect(time.left()).toBe(1);
  });

  it('drops work that waited too long', async () => {
    const turn = slots(1, 2, () => new Error('full'), 5);
    const first = turn(() => new Promise((r) => setTimeout(r, 30)));
    await expect(turn(async () => 1)).rejects.toThrow('full');
    await first;
    expect(await turn(async () => 2)).toBe(2);
  });

  /** Work that runs until `end` is called. */
  function job(name = '', log: string[] = []) {
    let end = () => {};
    const over = new Promise<void>((r) => (end = r));
    return {
      end,
      work: () => {
        log.push(name);
        return over;
      },
    };
  }
  const full = () => new Error('full');
  const tick = () => new Promise((r) => setImmediate(r));

  it('runs work in turn and refuses past the queue', async () => {
    const run = slots(1, 1, full);
    const log: string[] = [];
    const [a, b] = [job('a', log), job('b', log)];
    const first = run(a.work);
    const second = run(b.work);
    await expect(run(a.work)).rejects.toThrow('full');
    expect(log).toEqual(['a']);
    a.end();
    b.end();
    await Promise.all([first, second]);
    expect(log).toEqual(['a', 'b']);
    await expect(run(() => Promise.reject(new Error('broke')))).rejects.toThrow('broke');
    expect(await run(async () => 'free')).toBe('free');
  });

  it('refuses work that waits too long and forgets work that leaves', async () => {
    const run = slots(1, 1, full, 20);
    const a = job();
    const first = run(a.work);
    await expect(run(a.work)).rejects.toThrow('full');
    let leave = () => {};
    const undo = vi.fn();
    const left = run(a.work, {
      onWait: (l) => {
        leave = l;
        return undo;
      },
    });
    leave();
    await expect(left).rejects.toThrow('full');
    expect(undo).toHaveBeenCalledOnce();
    const next = run(async () => 'next');
    a.end();
    await first;
    expect(await next).toBe('next');
  });

  it('keeps slots for urgent work and lets it go first', async () => {
    const run = slots(2, 2, full, Infinity, { reserve: 1 });
    const log: string[] = [];
    const [a, b, c, u, v] = ['a', 'b', 'c', 'u', 'v'].map((n) => job(n, log));
    const urgent = { urgent: true };
    const all = [run(a.work), run(b.work)];
    all.push(run(u.work, urgent));
    expect(log).toEqual(['a', 'u']);
    const pushed = run(c.work);
    all.push(run(v.work, urgent));
    await expect(pushed).rejects.toThrow('full');
    await expect(run(c.work)).rejects.toThrow('full');
    u.end();
    await tick();
    expect(log).toEqual(['a', 'u', 'v']);
    a.end();
    await tick();
    // The last slot stays free for urgent work.
    expect(log).toEqual(['a', 'u', 'v']);
    v.end();
    await tick();
    expect(log).toEqual(['a', 'u', 'v', 'b']);
    b.end();
    await Promise.all(all);
  });

  it('bounds what waits across keys', async () => {
    const run = slotsPerKey(1, 2, 3, full);
    const a = job();
    const all = [run('x', a.work), run('y', a.work), run('x', a.work), run('x', a.work)];
    await expect(run('x', a.work)).rejects.toThrow('full');
    all.push(run('y', a.work));
    await expect(run('y', a.work)).rejects.toThrow('full');
    expect(await run('z', async () => 'z')).toBe('z');
    a.end();
    await Promise.all(all);
    const b = job();
    const again = [run('x', b.work), run('x', b.work), run('x', b.work)];
    b.end();
    await Promise.all(again);
  });

  it('treats an IPv6 /64 as one client', () => {
    expect(clientKey('192.0.2.1')).toBe('192.0.2.1');
    expect(clientKey('2001:db8:1:2::1')).toBe(clientKey('2001:db8:1:2:ffff::9'));
    expect(clientKey('2001:db8:1:2::1')).not.toBe(clientKey('2001:db8:1:3::1'));
    expect(clientKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(clientKey('1:2:3:4:5:6:7:8')).toBe('1:2:3:4::/64');
  });
});

describe('per-address limits', () => {
  it('refuses a flood from one address only', async () => {
    s = await testServer([], { env: proxied });
    const url = `${s.url}/api/session`;
    const get = async (ip: string) => {
      const r = await fetch(url, { headers: from(ip) });
      await r.arrayBuffer();
      return r.status;
    };
    for (let i = 0; i < BUDGET.client.perMinute; i += 20)
      await Promise.all(Array.from({ length: 20 }, () => get('192.0.2.1')));
    const r = await fetch(url, { headers: from('192.0.2.1') });
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBeTruthy();
    expect(await get('192.0.2.2')).toBe(200);
    expect((await s.call('/health', undefined, from('192.0.2.1'))).status).toBe(200);
  });

  const C = BUDGET.client;
  const usual = { ...C };
  afterEach(() => void Object.assign(C, usual));

  /** A server whose `/slow` and `/api/slow` answer only when let go. */
  async function slowServer(limits: Partial<typeof C> = {}) {
    Object.assign(C, limits);
    const held: (() => void)[] = [];
    let ran = 0;
    s = await testServer(
      [
        defineFeature({
          name: 'slow',
          setup(app) {
            const slow = () =>
              new Promise((r) => {
                ran++;
                held.push(() => r({}));
              });
            app.route('GET /slow', slow);
            app.route('GET /api/slow', slow);
            app.route('GET /quick', () => ({}));
          },
        }),
      ],
      { env: proxied },
    );
    let arrived = 0;
    s.server.on('request', () => arrived++);
    let asked = 0;
    /** Asks on a connection of its own. Resolves to the status, or 0 when cut off. */
    const ask = (path: string, ip = '192.0.2.1') => {
      asked++;
      let stop = () => {};
      const status = new Promise<number>((r) => {
        const req = get(s!.url + path, { headers: from(ip), agent: false }, (res) =>
          res.resume().on('end', () => r(res.statusCode!)),
        );
        req.on('error', () => r(0));
        stop = () => req.destroy();
      });
      return Object.assign(status, { stop });
    };
    const many = (n: number, path: string, ip?: string) =>
      Array.from({ length: n }, () => ask(path, ip));
    return {
      ask,
      many,
      ran: () => ran,
      running: (n: number) => vi.waitFor(() => expect(held).toHaveLength(n)),
      arrived: () => vi.waitFor(() => expect(arrived).toBe(asked)),
      finish(n = held.length) {
        for (const go of held.splice(0, n)) go();
      },
    };
  }

  it('keeps one address from holding every slot', async () => {
    const t = await slowServer({ waitMs: 200 });
    const held = t.many(C.inFlight, '/api/slow');
    await t.running(C.inFlight);
    const began = Date.now();
    const late = await fetch(`${s!.url}/api/session`, { headers: from('192.0.2.1') });
    expect(late.status).toBe(429);
    expect(late.headers.get('retry-after')).toBe('10');
    expect(Date.now() - began).toBeGreaterThanOrEqual(150);
    expect(await t.ask('/api/session', '192.0.2.2')).toBe(200);
    t.finish();
    await Promise.all(held);
    expect(await t.ask('/api/session')).toBe(200);
  });

  it('queues a burst of files and lets API calls past it', async () => {
    const t = await slowServer({ waitMs: 10_000 });
    const files = C.inFlight - C.forApi;
    const burst = t.many(files + C.queue, '/slow');
    await t.running(files);
    await t.arrived();
    expect(await t.ask('/quick')).toBe(429);
    expect(await t.ask('/api/session')).toBe(200);
    expect(await t.ask('/quick', '192.0.2.2')).toBe(200);
    expect(t.ran()).toBe(files);
    for (let done = files; done < burst.length; done += files) {
      t.finish();
      await t.running(Math.min(files, burst.length - done));
    }
    t.finish();
    expect(new Set(await Promise.all(burst))).toEqual(new Set([200]));
  });

  it('drops waiting requests whose client left', async () => {
    const t = await slowServer({ queue: 1, waitMs: 10_000 });
    const held = t.many(C.inFlight, '/api/slow');
    await t.running(C.inFlight);
    const gone = t.ask('/api/slow');
    await t.arrived();
    expect(await t.ask('/api/session')).toBe(429);
    gone.stop();
    await vi.waitFor(async () => expect(await open()).toBe(C.inFlight));
    const next = t.ask('/api/session');
    await t.arrived();
    t.finish(1);
    expect(await next).toBe(200);
    expect(t.ran()).toBe(C.inFlight);
    t.finish();
    await Promise.all(held);
  });

  it('bounds what every address has waiting', async () => {
    const t = await slowServer({ inFlight: 2, forApi: 1, queue: 2, queueInAll: 3 });
    const ips = ['192.0.2.1', '192.0.2.2'];
    const held = ips.flatMap((ip) => t.many(2, '/api/slow', ip));
    await t.running(4);
    const queued = [...t.many(2, '/api/session', ips[0]), t.ask('/api/session', ips[1])];
    await t.arrived();
    expect(await t.ask('/api/session', ips[1])).toBe(429);
    t.finish();
    expect(new Set(await Promise.all([...held, ...queued]))).toEqual(new Set([200]));
  });

  it('keeps the limit on all requests when a waiting one starts', async () => {
    const was = BUDGET.inFlight;
    try {
      const t = await slowServer({ inFlight: 2, forApi: 1, waitMs: 10_000 });
      const held = t.many(2, '/api/slow');
      await t.running(2);
      const queued = t.ask('/api/session');
      await t.arrived();
      // Stands in for another address taking the slot before it is handed on.
      BUDGET.inFlight = 1;
      t.finish(1);
      expect(await queued).toBe(503);
      t.finish();
      await Promise.all(held);
    } finally {
      BUDGET.inFlight = was;
    }
  });

  it('caps sockets per address and drops refused ones', async () => {
    s = await testServer(
      [
        defineFeature({
          name: 'ws',
          setup: (app) =>
            app.upgrade('/ws', async (req, sock, head) => void acceptSocket(req, sock, head)),
        }),
      ],
      { env: proxied },
    );
    const dial = (ip: string) =>
      new Promise<WebSocket | null>((r) => {
        const ws = new WebSocket(`${s!.url.replace('http', 'ws')}/ws`, {
          headers: from(ip),
        } as any);
        ws.onopen = () => r(ws);
        ws.onerror = () => r(null);
      });
    const all = await Promise.all(
      Array.from({ length: BUDGET.client.sockets }, () => dial('192.0.2.1')),
    );
    expect(all.every(Boolean)).toBe(true);
    expect(await dial('192.0.2.1')).toBeNull();
    const other = await dial('192.0.2.2');
    expect(other).not.toBeNull();
    for (const ws of [...all, other]) ws!.close();
    await vi.waitFor(async () => expect(await open()).toBe(0));

    const bad = raw(
      s.url,
      'GET /ws HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: x\r\n\r\n',
    );
    await vi.waitFor(() => expect(bad.got()).toContain('400'));
    await vi.waitFor(async () => expect(await open()).toBe(0), { timeout: 4000 });
    bad.c.destroy();
  });

  it('drops a reader that stalls and refuses malformed addresses', async () => {
    const was = BUDGET.stallMs;
    BUDGET.stallMs = 100;
    try {
      s = await testServer([
        defineFeature({
          name: 'big',
          setup: (app) => app.route('GET /big', () => new Reply(Buffer.alloc(32 << 20), {})),
        }),
      ]);
      const bad = raw(s.url, 'GET http://[ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
      await vi.waitFor(() => expect(bad.got()).toContain('400'));
      bad.c.destroy();
      const slow = connect({ port: Number(new URL(s.url).port), host: '127.0.0.1' });
      slow.on('error', () => {});
      slow.pause();
      slow.write('GET /big HTTP/1.1\r\nHost: x\r\n\r\n');
      await vi.waitFor(async () => expect(await open()).toBe(1));
      await vi.waitFor(async () => expect(await open()).toBe(0), { timeout: 3000 });
      slow.destroy();
    } finally {
      BUDGET.stallMs = was;
    }
  });
});
