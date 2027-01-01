import { connect } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineFeature } from './app';
import { BUDGET } from './config';
import { Reply } from './http';
import { allowance, clientKey, gauge, limiter, slots } from './limit';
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

  it('keeps one address from holding every slot', async () => {
    const waiting: (() => void)[] = [];
    s = await testServer(
      [
        defineFeature({
          name: 'slow',
          setup: (app) =>
            app.route('GET /api/slow', () => new Promise((r) => waiting.push(() => r({})))),
        }),
      ],
      { env: proxied },
    );
    const held = Array.from({ length: BUDGET.client.inFlight }, () =>
      s!.call('/api/slow', undefined, from('192.0.2.1')),
    );
    await vi.waitFor(() => expect(waiting).toHaveLength(BUDGET.client.inFlight));
    expect((await s.call('/api/session', undefined, from('192.0.2.1'))).status).toBe(429);
    expect((await s.call('/api/session', undefined, from('192.0.2.2'))).status).toBe(200);
    for (const go of waiting) go();
    await Promise.all(held);
    expect((await s.call('/api/session', undefined, from('192.0.2.1'))).status).toBe(200);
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
