import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { CALENDAR, dayRef } from 'zolvery/platform';
import { addDays, type Game, platformDay } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import type { StoreOptions } from '../core/db/store';
import { insertRows, type Param, type Value } from '../core/store';
import { MATCH_LIMITS, MATCHES } from './service';
import { arena } from './testing';

const score = defineGame({
  name: 'Score',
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
const daily: Game = defineGame({
  ...score,
  daily: { content: () => ({ word: 'hidden-word' }), attempts: 2 },
} as any);
const authored: Game = defineGame({ ...score, daily: { content: 'authored' } } as any);
const duel = defineGame({
  name: 'Duel',
  seats: 2,
  setup: () => ({ turn: 0 }),
  turn: (s) => s.turn,
  moves: {
    hit(s, _, { seat }) {
      s.turn = 1 - seat;
    },
  },
  end: () => null,
  bot: () => ['hit'],
});

let a: Awaited<ReturnType<typeof arena>>;
let sent: string[] = [];
const open = (db: StoreOptions = {}) =>
  arena({ score, daily, authored, duel }, ['ann', 'bob'], [], undefined, false, {
    onQuery: (sql) => sent.push(sql),
    ...db,
  });
const matches = () => a.app.services.get(MATCHES);
const db = () => a.app.store;
const game = async (slug: string) => (await a.app.catalog.get(slug))!;
const seat = (who: string) => ({ player: a.ids[who], name: who });
const start = async (slug: string, who = 'ann', more = {}) =>
  matches().create({ game: await game(slug), seats: [seat(who)], solo: true, ...more });
const count = async (from: string, ...p: Param[]) =>
  (await db().get<{ n: number }>(`SELECT count(*) AS n FROM ${from}`, ...p))!.n;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const past = addDays(platformDay(), -5);

/** Copies a stored match `n` times, older than the original. */
async function copies(id: string, n: number, set: Record<string, Value> = {}) {
  const row = (await db().get<Record<string, Value>>('SELECT * FROM matches WHERE id = ?', id))!;
  const seats = await db().all<Record<string, Value>>(
    'SELECT * FROM match_seats WHERE match = ?',
    id,
  );
  const ids = range(n).map((i) => `${id}-${i}`);
  await insertRows(
    db(),
    'matches',
    ids.map((c) => ({ ...row, ...set, id: c, arrival: 0 })),
  );
  await insertRows(
    db(),
    'match_seats',
    ids.flatMap((c) => seats.map((s) => ({ ...s, match: c }))),
  );
  return ids;
}
const logMoves = (id: string, n: number) =>
  insertRows(
    db(),
    'match_moves',
    range(n).map((i) => ({ match: id, seq: 100 + i, seat: 0, move: '["add",1]', at: 0 })),
  );

beforeEach(async () => {
  a = await open();
});
afterEach(() => a.close());

describe('statements', () => {
  const counted = async (work: () => Promise<unknown>) => {
    sent = [];
    await work();
    return sent.length;
  };
  const reopen = async () => {
    await a.close();
    a = await open({ conflicts: false });
  };

  it('stay few for a move and a finish', async () => {
    await reopen();
    await a.play('ann', 'score', ['stop']);
    const m = await a.play('ann', 'score');
    const send = (move: unknown, seq: number) =>
      a.as('ann')(`/matches/${m.id}/moves`, { move, seq });
    expect(await counted(() => send(['add', 3], 0))).toBeLessThanOrEqual(5);
    expect(await counted(() => send(['stop'], 1))).toBeLessThanOrEqual(12);
    expect((await matches().get(m.id))!.status).toBe('finished');
  });

  it('insert the moves of a turn together and skip known versions', async () => {
    await reopen();
    const m = await a.play('ann', 'duel');
    await counted(() => a.as('ann')(`/matches/${m.id}/moves`, { move: ['hit'], seq: 0 }));
    expect(sent.filter((s) => s.includes('INSERT INTO match_moves'))).toHaveLength(1);
    expect(await matches().log(m.id)).toHaveLength(2);
    await counted(() => start('duel', 'bob', { seats: [seat('bob'), seat('ann')], solo: false }));
    expect(sent.filter((s) => s.includes('match_versions'))).toEqual([]);
  });

  it('stay constant for /api/today', async () => {
    await reopen();
    await a.play('ann', 'score', ['stop']);
    await a.as('ann')('/today');
    const few = await counted(() => a.as('ann')('/today'));
    for (const i of range(6)) {
      await a.publish(`more${i}`, score);
      await a.play('ann', `more${i}`, ['stop']);
    }
    expect(await counted(() => a.as('ann')('/today'))).toBe(few);
    const { body } = await a.as('ann')('/today');
    expect(Object.keys(body)).toHaveLength(7);
    expect(body.more3).toEqual({ status: 'finished', rank: 1 });
  });
});

describe('loaded matches', () => {
  it('returns what was written', async () => {
    const r = await start('daily');
    expect(r).toEqual(await matches().get(r.id));
    const moved = await matches().submit(r, a.ids.ann, ['add', 2], 0);
    expect(moved.record).toEqual(await matches().get(r.id));
    const done = await matches().move(r.id, a.ids.ann, ['stop'], 1);
    expect(done.record).toEqual(await matches().get(r.id));
  });

  it('reloads a record that went stale', async () => {
    const r = await start('score');
    await matches().move(r.id, a.ids.ann, ['add', 2], 0);
    const again = await matches().submit(r, a.ids.ann, ['add', 2], 0);
    expect(again).toMatchObject({ ok: true, record: { match: { seq: 1 } } });
    const now = (await matches().get(r.id))!;
    await db().run('UPDATE matches SET seq = 7 WHERE id = ?', r.id);
    await expect(matches().submit(now, a.ids.ann, ['add', 1], 1)).rejects.toThrow(/moved on/);
  });

  it('keeps content apart from the state', async () => {
    const r = await start('daily');
    const { record } = await matches().move(r.id, a.ids.ann, ['add', 1], 0);
    expect(record.match!.content).toEqual({ word: 'hidden-word' });
    const row = await db().get<{ state: string }>('SELECT state FROM matches WHERE id = ?', r.id);
    expect(row!.state).not.toContain('hidden-word');
    expect(await count('match_content WHERE match = ?', r.id)).toBe(1);

    // Matches stored before content moved out still load.
    await db().run('DELETE FROM match_content WHERE match = ?', r.id);
    await db().run(
      'UPDATE matches SET state = ?, apart = 0 WHERE id = ?',
      JSON.stringify(record.match),
      r.id,
    );
    await matches().move(r.id, a.ids.ann, ['add', 1], 1);
    expect((await matches().get(r.id))!.match!.content).toEqual({ word: 'hidden-word' });
  });
});

describe('bulk changes', () => {
  const many = BUDGET.db.batchRows + 100;

  it('unranks in batches and honors what is left', async () => {
    const r = await start('score');
    const [old] = await copies(r.id, many);
    await db().tx(async () => {
      await matches().unrank('score');
      expect(await count('match_jobs')).toBe(1);
      expect(await count('matches WHERE ranked = 1')).toBeGreaterThan(0);
      expect((await matches().get(old))!.ranked).toBe(false);
      expect((await matches().get(r.id))!.ranked).toBe(false);
    });
    expect(await count('match_jobs')).toBe(0);
    expect(await count('matches WHERE ranked = 1')).toBe(0);
  });

  it('keeps a match off the boards while its unranking waits', async () => {
    const r = await start('score');
    await db().run(
      "INSERT INTO match_jobs (id, kind, game, upto, at) VALUES ('j', 'unrank', 'score', 1000, 0)",
    );
    const { record } = await matches().move(r.id, a.ids.ann, ['stop'], 0);
    expect(record.ranked).toBe(false);
    expect(await count('board_points')).toBe(0);
    await matches().sweep();
    expect(await count('match_jobs')).toBe(0);
  });

  it('drops a game in batches and resumes after a restart', async () => {
    const r = await start('daily');
    await copies(r.id, many);
    const days = range(many).map((i) => addDays('2020-01-01', i));
    await insertRows(
      db(),
      'daily_content',
      days.map((key) => ({ game: 'daily', series: CALENDAR, key, content: '1' })),
    );
    await insertRows(
      db(),
      'played_entries',
      days.map((key) => ({ game: 'daily', series: CALENDAR, key })),
    );
    await db().tx(async () => {
      await matches().drop('daily');
      expect(await count("matches WHERE status = 'open'")).toBeGreaterThan(0);
      expect((await matches().get(r.id))!.status).toBe('closed');
      expect(await matches().current('daily', a.ids.ann)).toBeNull();
      expect((await matches().playedToday(a.ids.ann)).get('daily')).toBe('closed');
    });
    expect(await count("matches WHERE status = 'open'")).toBe(0);
    expect(await count('daily_content')).toBe(0);
    expect(await count('played_entries')).toBe(0);

    const left = await start('score');
    await db().run(
      "INSERT INTO match_jobs (id, kind, game, upto, at) VALUES ('j', 'drop', 'score', 1000, 5)",
    );
    expect(await matches().get(left.id)).toMatchObject({ status: 'closed', endedAt: 5 });
    await matches().sweep();
    expect(await count("matches WHERE status = 'closed' AND ended = 5")).toBe(1);
    expect(await count('match_jobs')).toBe(0);
  });

  it('discards replays in batches and spares later ones', async () => {
    const entry = dayRef('daily', past);
    const r = await start('daily', 'ann', { entry });
    await copies(r.id, 60);
    await logMoves(r.id, many * 2);
    let later = '';
    await db().tx(async () => {
      await matches().discardArchived(entry);
      expect(await count('matches')).toBeGreaterThan(0);
      expect(await matches().get(r.id)).toBeNull();
      expect(await matches().archived('daily', CALENDAR, a.ids.ann, past)).toBeNull();
      expect(await matches().progress('daily', CALENDAR, a.ids.ann, [past])).toEqual([]);
      later = (await start('daily', 'ann', { entry })).id;
    });
    expect(await db().all('SELECT id FROM matches')).toEqual([{ id: later }]);
    expect(await count('match_moves')).toBe(0);
  });

  it('replaces a long replay', async () => {
    const entry = dayRef('daily', past);
    const r = await start('daily', 'ann', { entry });
    await logMoves(r.id, 3500);
    const next = await start('daily', 'ann', { entry });
    expect(await db().all('SELECT id FROM matches')).toEqual([{ id: next.id }]);
  });

  it('carries matches over in batches', async () => {
    const r = await start('score');
    await copies(r.id, many);
    const next = await a.publish('score', score);
    const rules = a.app.catalog.rules;
    a.app.catalog.rules = async (v) =>
      v === r.version ? null : v === next.version ? r.version : rules(v);
    await matches().carryOver();
    expect(await count('matches WHERE version = ?', next.version)).toBe(many + 1);
  });

  it('sweeps in batches', async () => {
    const r = await start('daily');
    const long = Date.now() - MATCH_LIMITS.keepMs - 1000;
    const ids = await copies(r.id, many, { expires: 1 });
    const old = ids[0];
    await db().run(
      "UPDATE matches SET status = 'finished', ended = ? WHERE id IN (?)",
      long,
      ids.slice(0, 100),
    );
    await logMoves(old, many * 2);
    await insertRows(
      db(),
      'daily_attempts',
      range(many).map((i) => ({
        game: 'daily',
        player: `p${i}`,
        day: '2020-01-01',
        used: 1,
        match: 'x',
      })),
    );
    await matches().sweep();
    expect(await count("matches WHERE status = 'open'")).toBe(1);
    expect(await count('matches WHERE ended = ? AND state IS NULL', long)).toBe(100);
    expect(await count('match_moves')).toBe(0);
    expect(await count('daily_attempts')).toBe(1);
  });

  it('trims in batches after a finish', async () => {
    const r = await start('score');
    const ids = await copies(r.id, 80, { status: 'finished', ended: 1, logged: 200_000 });
    // The oldest goes, with all its moves.
    await db().run('UPDATE matches SET ended = 0 WHERE id = ?', ids[0]);
    await logMoves(ids[0], many * 2);
    const { record } = await matches().move(r.id, a.ids.ann, ['stop'], 0);
    expect(record.match).not.toBeNull();
    const left = await count('matches WHERE state IS NOT NULL');
    expect(left).toBeLessThan(50);
    expect(left).toBeGreaterThan(30);
    expect(await count('match_moves WHERE match = ?', ids[0])).toBe(0);
  });

  it('deletes a player with thousands of logged moves', async () => {
    const r = await start('daily');
    await logMoves(r.id, 3200);
    await copies(r.id, 60);
    const shared = await start('duel', 'ann', { seats: [seat('ann'), seat('bob')], solo: false });
    await logMoves(shared.id, many);
    await insertRows(
      db(),
      'daily_attempts',
      range(many).map((i) => ({
        game: 'daily',
        player: a.ids.ann,
        day: addDays('2020-01-01', i),
        used: 1,
        match: 'x',
      })),
    );
    const seen: string[] = [];
    matches().subscribe(shared.id, async (m) => void seen.push(m.status));
    await a.remove('ann');
    expect(await db().all('SELECT id, status, state FROM matches')).toEqual([
      { id: shared.id, status: 'closed', state: null },
    ]);
    expect(await count('match_moves')).toBe(0);
    expect(await count('match_content')).toBe(0);
    expect(await count('daily_attempts')).toBe(0);
    expect(await count('match_seats WHERE player = ?', a.ids.ann)).toBe(0);
    expect(seen).toEqual(['closed']);
    await matches().drain(a.ids.ann);
  });
});

describe('limits under concurrent calls', () => {
  beforeEach(async () => {
    await a.close();
    a = await open({ queue: false, conflicts: false });
  });
  const won = (all: PromiseSettledResult<unknown>[]) =>
    all.filter((x) => x.status === 'fulfilled').length;

  it('holds daily attempts', async () => {
    const all = await Promise.allSettled(range(5).map(() => start('daily')));
    expect(won(all)).toBe(2);
    expect(await count('matches')).toBe(2);
  });

  it('keeps one replay per entry', async () => {
    const entry = dayRef('daily', past);
    await Promise.allSettled(range(4).map(() => start('daily', 'ann', { entry })));
    expect(await count('matches')).toBe(1);
  });

  it('gives a backfilled day to one writer', async () => {
    matches().fill.setPast({
      accepts: async () => true,
      filled: async () => {},
      cleared: async () => {},
      describe: async () => ({}),
    });
    const all = await Promise.all(
      range(4).map((i) => matches().content.put('authored', past, i, { backfill: true })),
    );
    expect(all.filter(Boolean)).toHaveLength(1);
  });

  it('seats one player in a vacant seat', async () => {
    const r = await matches().create({
      game: await game('duel'),
      casual: true,
      seats: [seat('ann'), { player: null, name: 'Open', vacant: true }],
    });
    const all = await Promise.allSettled(
      ['bob', 'maker'].map((w) => matches().take(r.id, a.ids[w], w)),
    );
    expect(won(all)).toBe(1);
  });
});
