import type { IncomingMessage } from 'node:http';
import { expect, it } from 'vitest';
import { BUDGET, type Config } from '../core/config';
import { gauge, limiter } from '../core/limit';
import { admission } from './admit';

const L = BUDGET.widgets;

function setup() {
  let t = 0;
  const ip = (req: IncomingMessage) => req.url!;
  const admit = admission(
    {
      config: { dev: false } as Config,
      clientIp: ip,
      clientLimit: (max, ms) => {
        const hit = limiter(max, ms, () => t);
        return (req) => hit(ip(req));
      },
      clientGauge: (max) => {
        const hold = gauge(max);
        return (req) => hold(ip(req));
      },
    },
    () => t,
  );
  const tap = (from: string, seed: string | null, ms = 0) =>
    admit({ url: from } as IncomingMessage, seed, async () => {
      t += ms;
      return 'ok';
    });
  return { admit, tap, wait: (ms: number) => (t += ms) };
}

it('limits each game apart behind one shared address', async () => {
  const { tap } = setup();
  for (let i = 0; i < L.perGameMinute; i++) await tap('192.0.2.1', 'a');
  await expect(tap('192.0.2.1', 'a')).rejects.toMatchObject({ status: 429 });
  for (let i = 0; i < L.perGameMinute; i++) await expect(tap('192.0.2.1', 'b')).resolves.toBe('ok');
});

it('limits new games from one address', async () => {
  const { tap } = setup();
  for (let i = 0; i < L.startsPerClientMinute; i++) await tap('192.0.2.1', null);
  await expect(tap('192.0.2.1', null)).rejects.toMatchObject({ status: 429 });
  await expect(tap('192.0.2.2', null)).resolves.toBe('ok');
});

it('caps taps of one game under way', async () => {
  const { admit } = setup();
  let go = () => {};
  const gate = new Promise<void>((r) => (go = r));
  const req = { url: '192.0.2.1' } as IncomingMessage;
  const held = Array.from({ length: L.perGame }, () => admit(req, 'a', () => gate));
  await expect(admit(req, 'a', () => gate)).rejects.toMatchObject({ status: 429 });
  const other = admit(req, 'b', () => gate);
  go();
  await Promise.all([...held, other]);
});

it('makes a busy address yield first and everyone rest once time is spent', async () => {
  const { tap, wait } = setup();
  for (let i = 0; i < L.fairMinute; i++) await tap('192.0.2.1', `g${i}`);
  await tap('192.0.2.2', 'x', (L.burstMs * 0.6) / (1 - L.share));
  await expect(tap('192.0.2.1', 'y')).rejects.toMatchObject({ status: 429 });
  await tap('192.0.2.2', 'x', L.burstMs * 2);
  await expect(tap('192.0.2.3', 'z')).rejects.toMatchObject({ status: 503 });
  wait(L.burstMs * 3);
  await expect(tap('192.0.2.3', 'z')).resolves.toBe('ok');
});

it('makes refreshes give way to taps', async () => {
  const { admit, tap } = setup();
  const refresh = () => admit({ url: '192.0.2.9' } as IncomingMessage, 'r', async () => 'ok', true);
  await expect(refresh()).resolves.toBe('ok');
  await tap('192.0.2.1', 'a', L.burstMs * 1.8);
  await expect(refresh()).rejects.toMatchObject({ status: 503 });
  await expect(tap('192.0.2.2', 'b')).resolves.toBe('ok');
});
