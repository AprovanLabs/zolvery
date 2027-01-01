import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { OFFLINE_HEADER } from 'zolvery/platform';
import { api, apiOrStored, askEarly, settleEarly } from './api';

let asked: string[];
let away: Set<string>;
beforeEach(() => {
  asked = [];
  away = new Set();
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    return Response.json(
      { n: asked.length },
      { headers: away.has(url) ? { [OFFLINE_HEADER]: '1' } : {} },
    );
  });
});
afterEach(() => {
  settleEarly(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('hands an early answer to the next read once', async () => {
  askEarly('/games/a');
  expect(asked).toEqual(['/api/games/a']);
  await api('/session');
  settleEarly(false);
  expect(await api('/games/a')).toEqual({ n: 1 });
  expect(await api('/games/a')).toEqual({ n: 3 });
});

it('asks again when the early answer is stale', async () => {
  askEarly('/games/a');
  await api('/other', {});
  expect(await api('/games/a')).toEqual({ n: 3 });

  askEarly('/games/a');
  settleEarly(null);
  expect(await api('/games/a')).toEqual({ n: 5 });

  vi.useFakeTimers({ toFake: ['Date'] });
  askEarly('/games/a');
  vi.advanceTimersByTime(11_000);
  expect(await api('/games/a')).toEqual({ n: 7 });
});

it('asks again when the early answer disagrees about being offline', async () => {
  away.add('/api/games/a');
  askEarly('/games/a');
  away.clear();
  settleEarly(false);
  expect(await apiOrStored('/games/a')).toEqual({ data: { n: 2 }, offline: false });

  away.add('/api/games/a');
  askEarly('/games/a');
  settleEarly(true);
  expect(await apiOrStored('/games/a')).toEqual({ data: { n: 3 }, offline: true });
});

it('asks again when a moderator in a phone app reads another catalog', async () => {
  vi.resetModules();
  vi.doMock('./shell', async (real) => ({ ...(await real<object>()), PLATFORM: 'android' }));
  const app = await import('./api');
  app.askEarly('/games/a');
  app.staffedBy(() => 'viewer');
  expect(await app.api('/games/a')).toEqual({ n: 2 });
  expect(asked).toEqual(['/api/games/a?app=android', '/api/games/a']);
  vi.doUnmock('./shell');
});
