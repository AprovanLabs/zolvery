import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type ManifestBoard, periodKey, platformDay } from 'zolvery/runtime';
import { BUDGET } from '../core/config';
import { testStore } from '../core/db/teststore';
import type { BoardRef } from '../core/ranking';
import { inBatches, insertRows, type Param } from '../core/store';
import { arena } from '../matches/testing';
import boardsFeature from '.';
import { points } from './points';
import { BOARDS } from './service';
import { votes } from './votes';

const game = defineGame({
  name: 'Slam',
  setup: () => ({ n: 0 }),
  moves: { go() {} },
  end: () => null,
  boards: {
    best: { title: 'Best', score: (s) => s.n },
    few: { title: 'Few', order: 'asc', period: 'day', score: (s) => s.n },
    sum: { title: 'Sum', keep: 'sum', score: (s) => s.n },
    crowd: {
      title: 'Crowd',
      period: 'day',
      entry: () => 'x',
      votes: { range: [1, 5], perPlayer: 2, perEntry: 3, tally: 'average', minimum: 1 },
    },
    club: {
      title: 'Club',
      period: 'day',
      entry: () => 'x',
      votes: { range: [1, 5], perPlayer: 9, tally: 'sum', minimum: 2 },
    },
  },
});

let a: Awaited<ReturnType<typeof arena>>;
const boards = () => a.app.services.get(BOARDS);
const db = () => a.app.store;
const manifest = async () => (await a.app.catalog.get('slam'))!.manifest;
const def = async (id: string) => (await manifest()).boards.find((b) => b.id === id)!;
const ref = async (id: string, g = 'slam'): Promise<BoardRef> => {
  const board = await def(id);
  return { game: g, board, period: periodKey(board.period, platformDay())! };
};
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const count = async (from: string, ...p: Param[]) =>
  (await db().get<{ n: number }>(`SELECT count(*) AS n FROM ${from}`, ...p))!.n;

async function enter(player: string, value: number, g = 'slam') {
  await boards().record({
    game: g,
    match: 'm',
    manifest: await manifest(),
    day: platformDay(),
    durationMs: 0,
    entries: [
      ...['best', 'few', 'sum'].map((board) => ({
        board,
        seat: 0,
        kind: 'score' as const,
        value,
        tiebreak: 0,
        player,
      })),
      ...['crowd', 'club'].map((board) => ({
        board,
        seat: 0,
        kind: 'votes' as const,
        entry: player,
        player,
      })),
    ],
  });
}
const entryOf = async (id: string, player: string, g = 'slam') =>
  (await db().get<{ id: string }>(
    'SELECT id FROM board_entries WHERE game = ? AND board = ? AND player = ?',
    g,
    id,
    player,
  ))!.id;

beforeEach(async () => {
  a = await arena({ slam: game }, ['ann'], [], undefined, false, {
    queue: false,
    conflicts: false,
  });
});
afterEach(() => a.close());

describe('board storage', () => {
  it('reads many standings as it reads each', async () => {
    for (const g of ['slam', 'other'])
      for (const [p, v] of [
        ['a', 3],
        ['b', 5],
        ['c', 3],
        ['d', -2],
      ] as const)
        await enter(p, v, g);
    const vote = async (id: string, who: string, voter: string, v: number, g = 'slam') =>
      boards().vote(g, await def(id), voter, await entryOf(id, who, g), v);
    await vote('crowd', 'a', 'x', 4);
    await vote('crowd', 'b', 'x', 5);
    await vote('club', 'a', 'x', 4);
    await vote('club', 'a', 'y', 4);
    await vote('club', 'b', 'x', 5);
    await vote('club', 'b', 'y', 5);
    await vote('club', 'c', 'y', 5);
    await vote('crowd', 'a', 'x', 2, 'other');
    await boards().reset('other', 'best');
    const all = (await manifest()).boards;
    const asked = ['slam', 'other', 'none'].flatMap((g) =>
      all.map((board) => ({ game: g, board })),
    );
    for (const p of ['a', 'b', 'c', 'd', 'nobody']) {
      const each = [];
      for (const q of asked) each.push(await boards().standing(q.game, q.board, p));
      expect(await boards().standings(asked, p)).toEqual(each);
    }
    const mine = await boards().standings(asked, 'a');
    expect(mine.map((s) => s?.rank ?? null).slice(0, 6)).toEqual([2, 2, 2, 2, 2, null]);
    await boards().hidePlayer('b', true);
    expect((await boards().standings(asked, 'a'))[0]!.rank).toBe(1);
    expect((await boards().overview('slam', await manifest(), 'a')).map((o) => o.me?.rank)).toEqual(
      [1, 2, 1, 1, 1],
    );
  });

  it('asks rankings without a batched read one by one', async () => {
    const { apply, list } = a.app.rankings.get('points')!;
    a.app.rankings.set('plain', { apply, list });
    await enter('a', 1);
    const board = { ...(await def('best')), ranking: 'plain' } as ManifestBoard;
    expect((await boards().standings([{ game: 'slam', board }], 'a'))[0]!.rank).toBe(1);
  });

  it('combines several results of one player in one match', async () => {
    const r = await ref('sum');
    const one = (value: number) => ({
      board: 'sum',
      seat: 0,
      kind: 'score' as const,
      value,
      tiebreak: 0,
      player: 'a',
    });
    await points(db()).apply({
      ...r,
      match: 'm',
      durationMs: 0,
      entries: [one(2), one(3), { ...one(1), player: 'b' }],
    });
    expect((await boards().list('slam', r.board)).rows.map((x) => x.value)).toEqual([5, 1]);
  });

  it('sees a reset inside its transaction and forgets one rolled back', async () => {
    await enter('a', 1);
    const best = await def('best');
    expect(await boards().standing('slam', best, 'a')).not.toBeNull();
    await expect(
      db().tx(async () => {
        await boards().reset('slam', 'best');
        expect(await boards().standing('slam', best, 'a')).toBeNull();
        throw new Error('undo');
      }),
    ).rejects.toThrow('undo');
    expect(await boards().standing('slam', best, 'a')).not.toBeNull();
    await db().tx(() => boards().reset('slam', 'best'));
    expect(await boards().standing('slam', best, 'a')).toBeNull();
  });

  it('carries stored results over to the one-way index', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'boards-'));
    let store = await testStore(join(dir, 'db'));
    const steps = boardsFeature.migrations!;
    await store.migrate('boards', steps.slice(0, 2));
    for (const [p, s] of [
      ['a', 1.5],
      ['b', 7],
      ['c', 0],
    ] as const) {
      await store.run(
        `INSERT INTO board_points (game, board, period, player, name, value, tiebreak, score, tie, at)
         VALUES ('slam', 'best', ?, ?, 'n', ?, 0, ?, 0, 0)`,
        (await ref('best')).period,
        p,
        s,
        s,
      );
      await store.run(
        `INSERT INTO board_entries (id, game, board, period, player, name, entry, average, votes, total, score, tie, mix, at)
         VALUES (?, 'slam', 'crowd', ?, ?, 'n', '1', 1, 2, ?, ?, 2, 0, 0)`,
        p,
        platformDay(),
        p,
        s * 2,
        s,
      );
    }
    await store.close();
    store = await testStore(join(dir, 'db'));
    await store.migrate('boards', steps);
    const order = async (rows: Promise<{ player: string }[]>) => (await rows).map((r) => r.player);
    expect(await order(points(store).list({ ...(await ref('best')), limit: 5 }))).toEqual([
      'b',
      'a',
      'c',
    ]);
    expect(await order(votes(store).list({ ...(await ref('crowd')), limit: 5 }))).toEqual([
      'b',
      'a',
      'c',
    ]);
    await store.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('deletes a player with thousands of results and votes', async () => {
    const me = a.ids.ann;
    const many = BUDGET.db.batchRows * 2 + 50;
    const entry = (id: string, player: string) => ({
      id,
      game: id,
      board: 'crowd',
      period: 'p',
      player,
      name: 'n',
      entry: '1',
      average: 1,
      votes: 2,
      total: 6,
      score: 3,
      tie: 2,
      rank_score: -3,
      rank_tie: -2,
      mix: 0,
      at: 0,
    });
    await insertRows(
      db(),
      'board_points',
      range(many).map((i) => ({
        game: `g${i}`,
        board: 'b',
        period: 'p',
        player: me,
        name: 'n',
        value: 1,
        tiebreak: 0,
        score: 1,
        tie: 0,
        at: 0,
      })),
    );
    await insertRows(db(), 'board_entries', [
      entry('mine', me),
      ...range(many).map((i) => entry(`e${i}`, 'other')),
    ]);
    await insertRows(db(), 'board_votes', [
      ...range(many).map((i) => ({ entry: 'mine', voter: `v${i}`, value: 1 })),
      ...range(many).flatMap((i) => [
        { entry: `e${i}`, voter: me, value: 2 },
        { entry: `e${i}`, voter: 'v', value: 4 },
      ]),
    ]);
    await boards().hidePlayer(me, true);
    await a.remove('ann');
    expect(await count('board_points')).toBe(0);
    expect(await count('board_hidden')).toBe(0);
    expect(await count('board_votes')).toBe(many);
    expect(
      await count(
        'board_entries WHERE votes = 1 AND score = 4 AND rank_score = -4 AND rank_tie = -1',
      ),
    ).toBe(many);
    await boards().drain(me);
  });

  it('drains a custom ranking that holds thousands of rows', async () => {
    await db().run('CREATE TABLE custom_scores (id INTEGER PRIMARY KEY, player TEXT NOT NULL)');
    await insertRows(
      db(),
      'custom_scores',
      range(BUDGET.db.txRows + 100).map((id) => ({ id, player: a.ids.ann })),
    );
    a.app.rankings.set('custom', {
      apply: async () => {},
      list: async () => [],
      forget: async (p) => void (await db().run('DELETE FROM custom_scores WHERE player = ?', p)),
      drain: async (p) =>
        void (await inBatches(
          db(),
          async (limit) =>
            (
              await db().run(
                'DELETE FROM custom_scores WHERE id IN (SELECT id FROM custom_scores WHERE player = ? LIMIT ?)',
                p,
                limit,
              )
            ).changes,
        )),
    });
    await a.remove('ann');
    expect(await count('custom_scores')).toBe(0);
  });

  it('holds vote limits under concurrent votes', async () => {
    for (const p of ['a', 'b', 'c', 'd', 'e']) await enter(p, 1);
    const crowd = await def('crowd');
    const ids = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((p) => entryOf('crowd', p)));
    const ok = (all: PromiseSettledResult<void>[]) =>
      all.filter((x) => x.status === 'fulfilled').length;
    expect(
      ok(await Promise.allSettled(ids.map((id) => boards().vote('slam', crowd, 'x', id, 3)))),
    ).toBe(2);
    const last = ids[4];
    await db().run('DELETE FROM board_votes WHERE entry = ?', last);
    await db().run('UPDATE board_entries SET votes = 0, total = 0 WHERE id = ?', last);
    expect(
      ok(
        await Promise.allSettled(
          range(6).map((i) => boards().vote('slam', crowd, `v${i}`, last, 3)),
        ),
      ),
    ).toBe(3);
  });
});
