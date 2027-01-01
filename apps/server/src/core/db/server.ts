// Plays through the busiest requests with every feature loaded and counts their statements.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage } from 'node:http';
import { expect } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { directRules } from 'zolvery/runtime';
import { arena } from '../../matches/testing';
import { LISTINGS } from '../../publish/service';
import { seedGame } from '../../publish/testing';
import type { Store, StoreOptions } from './store';
import { allFeatures } from './testing';

const scoring = (daily = false) =>
  defineGame({
    name: 'Score',
    ...(daily ? { daily: {} } : {}),
    setup: () => ({ n: 0, done: false }),
    moves: {
      add(s, n: number) {
        s.n += n;
      },
      stop(s) {
        s.done = true;
      },
    },
    end: (s) => (s.done ? { winners: [0] } : null),
    boards: { best: { title: 'Best', period: 'day', score: (s) => s.n } },
  });
const score = scoring();

const creative = (board: object) =>
  defineGame({
    name: 'Creative',
    daily: {},
    setup: ({ dealt }) => ({ n: dealt.length, done: false }),
    moves: {
      add(s) {
        s.n += 0;
      },
      stop(s) {
        s.done = true;
      },
    },
    end: (s) => (s.done ? { winners: [0] } : null),
    boards: {
      today: {
        title: 'Today',
        period: 'day',
        prompt: () => 'Prompt',
        entry: () => 'Mine',
        ...(board as any),
      },
    },
  });
const picks = creative({ examples: () => ['One', 'Two'], votes: { style: 'pick' } });
const plays = creative({
  votes: { style: 'play' },
  deal: { count: 3, secret: () => 'hidden', judge: (s: any) => Array(s.n).fill(1) },
});

const COUNT = 'x-count-statements';

export async function wholeServer(open: (o: StoreOptions) => Store | Promise<Store>) {
  // Only statements of the request being counted, apart from the server's own chores.
  const request = new AsyncLocalStorage<string[]>();
  let sent: string[] = [];
  const store = await open({
    conflicts: false,
    onQuery: (sql) => void request.getStore()?.push(sql),
  });
  const more = allFeatures().filter((f) => !['auth', 'matches', 'boards'].includes(f.name));
  const a = await arena(
    { score, picks, plays },
    ['ann', 'bo'],
    more,
    undefined,
    false,
    undefined,
    store,
  );
  try {
    const [handle] = a.server.listeners('request') as ((q: IncomingMessage, r: unknown) => void)[];
    a.server.removeAllListeners('request');
    a.server.on('request', (q, r) =>
      request.run(q.headers[COUNT] ? sent : [], () => handle.call(a.server, q, r)),
    );

    const call = async (who: string | null, path: string, body?: unknown, count = false) => {
      const r = await a.call(`/api${path}`, body, {
        ...(who ? { cookie: a.cookies[who] } : {}),
        ...(count ? { [COUNT]: '1' } : {}),
      });
      expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
      return r.body;
    };
    /** The statements of one request, including the usage a finish leaves to record. */
    const counted = async (who: string | null, path: string, body?: unknown) => {
      const mine: string[] = [];
      sent = mine;
      const out = await call(who, path, body, true);
      if (body) {
        expect(out.ok).toBe(true);
        // Reading a rating waits for that recording.
        await call('ann', '/games/score/rating');
      }
      return mine;
    };
    const within = (sql: string[], most: number) => {
      expect(sql.length).toBeGreaterThan(0);
      expect(sql.length, sql.join('\n')).toBeLessThanOrEqual(most);
    };

    // The first finish of the day and a later one.
    for (let i = 0; i < 2; i++) {
      const m = await a.play('ann', 'score');
      const send = (move: unknown, seq: number) =>
        counted('ann', `/matches/${m.id}/moves`, { move, seq });
      within(await send(['add', 3], 0), 5);
      within(await send(['stop'], 1), 12);
    }
    expect(await store.all('SELECT game FROM usage_days')).toEqual([{ game: 'score' }]);

    // Finishing with an entry for others to judge, and with judgments of theirs.
    await a.play('bo', 'plays', ['stop']);
    for (const game of ['picks', 'plays']) {
      const m = await a.play('ann', game);
      const send = (move: unknown, seq: number) =>
        counted('ann', `/matches/${m.id}/moves`, { move, seq });
      within(await send(['add'], 0), 5);
      within(await send(['stop'], 1), 12);
    }
    await call('ann', '/games/plays/boards/today/entries');
    expect(await store.all('SELECT value FROM board_votes')).toEqual([{ value: 1 }]);

    const manifest = await directRules(score).call('describe', {});
    const listings = a.app.services.get(LISTINGS);
    const add = async (i: number) => {
      await seedGame(store, a.ids.maker, `made${i}`, manifest);
      await listings.approve(`made${i}`, 1);
      await a.publish(`more${i}`, score);
      await a.play('ann', `more${i}`, ['stop']);
    };
    /** Counts a repeated request, once the first has filled the caches. */
    const warm = async (who: string | null, path: string) => {
      await call(who, path);
      return counted(who, path);
    };
    const paths = [
      [null, '/games'],
      ['ann', '/games'],
      ['ann', '/today'],
    ] as const;
    await add(0);
    const few: number[] = [];
    for (const [who, path] of paths) few.push((await warm(who, path)).length);
    const before = (await call('ann', '/games')).length;
    for (let i = 1; i < 6; i++) await add(i);
    expect(await call('ann', '/games')).toHaveLength(before + 10);
    expect((await call('ann', '/today')).more5).toEqual({ status: 'finished', rank: 1 });
    for (const [i, [who, path]] of paths.entries()) {
      const many = await warm(who, path);
      expect(many.length, many.join('\n')).toBe(few[i]);
      within(many, 10);
    }

    // The same limits hold for a daily match played without an account.
    await a.publish('daily', scoring(true));
    const m = await a.visitor('visitor', 'daily');
    expect((await call('visitor', '/today')).daily).toEqual({ status: 'open', rank: null });
    const send = (move: unknown, seq: number) =>
      counted('visitor', `/matches/${m.id}/moves`, { move, seq });
    within(await send(['add', 3], 0), 5);
    within(await send(['stop'], 1), 12);
    within(await warm('visitor', '/today'), 10);
  } finally {
    await a.close();
  }
}
