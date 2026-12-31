import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { defineGame } from 'zolvery/guest';
import { type ManifestBoard, platformDay } from 'zolvery/runtime';
import { isVoteRanking } from '../core/ranking';
import { arena } from '../matches/testing';
import { combine } from './points';
import { BOARDS } from './service';

const game = defineGame({
  name: 'Slam',
  setup: () => ({ text: '', n: 0 }),
  moves: {
    enter(s, [text, n]: [string, number]) {
      s.text = text;
      s.n = n;
    },
  },
  end: (s) => (s.text ? { winners: [0] } : null),
  boards: {
    best: { title: 'Best', score: (s) => s.n },
    few: { title: 'Few', order: 'asc', score: (s) => s.n, tiebreak: 'time' },
    fast: { title: 'Fast', score: 'time' },
    past: { title: 'Past', period: { from: '2000-01-01', to: '2000-01-31' }, score: () => 1 },
    crowd: {
      title: 'Crowd',
      period: 'day',
      entry: (s) => s.text,
      votes: { range: [1, 5], perPlayer: 2, perEntry: 2, tally: 'average', minimum: 1 },
    },
    club: {
      title: 'Club',
      period: 'day',
      entry: (s) => s.text,
      examples: () => ['sample one', 'sample two'],
      votes: { range: [1, 5], perPlayer: 5, tally: 'average', minimum: 2, entrantsOnly: true },
    },
  },
});

let a: Awaited<ReturnType<typeof arena>>;
beforeEach(async () => {
  a = await arena({ slam: game }, ['ann', 'bob', 'cyd', 'val', 'wes', 'xia']);
});
afterEach(() => a.close());

const boards = () => a.app.services.get(BOARDS);
const def = async (id: string) =>
  (await a.app.catalog.get('slam'))!.manifest.boards.find((b) => b.id === id)!;
async function record(player: string, value: number, durationMs = 1000, day = platformDay()) {
  const { manifest } = (await a.app.catalog.get('slam'))!;
  await boards().record({
    game: 'slam',
    match: 'm',
    manifest,
    day,
    durationMs,
    entries: [
      { board: 'best', seat: 0, kind: 'score', value, tiebreak: 0, player, name: player },
      { board: 'few', seat: 0, kind: 'score', value, tiebreak: 0, player, name: player },
      { board: 'fast', seat: 0, kind: 'time', tiebreak: 0, player, name: player },
    ],
  });
}
const ranks = async (id: string) =>
  (await boards().list('slam', await def(id))).rows.map((r) => [r.player, r.rank]);

describe('points', () => {
  it('combines results', () => {
    const b = (keep: string, order = 'desc') => ({ keep, order }) as any;
    const [lo, hi] = [1, 2].map((value) => ({ value, tiebreak: 1 }));
    expect(combine(b('best'), lo, hi)).toBe(hi);
    expect(combine(b('best'), hi, lo)).toBeNull();
    expect(combine(b('best', 'asc'), hi, lo)).toBe(lo);
    expect(combine(b('first'), lo, hi)).toBeNull();
    expect(combine(b('latest'), hi, lo)).toBe(lo);
    expect(combine(b('sum'), lo, hi)).toEqual({ value: 3, tiebreak: 2 });
    expect(combine(b('best'), lo, { value: 1, tiebreak: 2 })?.tiebreak).toBe(2);
  });

  it('shares ranks on ties and uses server time', async () => {
    await record('a', 5, 900);
    await record('b', 5, 300);
    await record('c', 1, 500);
    expect(await ranks('best')).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 3],
    ]);
    expect(await ranks('few')).toEqual([
      ['c', 1],
      ['b', 2],
      ['a', 3],
    ]);
    expect((await boards().standing('slam', await def('few'), 'a'))?.time).toBe(900);
    expect((await boards().standing('slam', await def('best'), 'a'))?.time).toBeUndefined();
    expect((await ranks('fast'))[0]).toEqual(['b', 1]);
  });

  it('adds the neighborhood of a player below the top', async () => {
    for (let i = 0; i < 20; i++)
      await record(`p${String(i).padStart(2, '0')}`, i < 12 ? 100 - i : 50);
    const l = await boards().list('slam', await def('best'), { limit: 5, viewer: 'p15' });
    expect(l.total).toBe(20);
    expect(l.rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 13, 13, 13, 13, 13]);
    expect(l.me).toMatchObject({ rank: 13, player: 'p15' });
  });

  it('handles seasons, moderation, and resets', async () => {
    expect((await boards().list('slam', await def('past'))).period).toBeNull();
    await record('a', 5);
    await record('b', 3);
    const path = '/games/slam/boards/best';
    expect((await a.as('ann')(`${path}/hide`, { player: 'a' })).status).toBe(403);
    expect((await a.as('mod')(`${path}/hide`, { player: 'a' })).status).toBe(200);
    expect(await ranks('best')).toEqual([['b', 1]]);
    await a.as('mod')(`${path}/hide`, { player: 'a', hidden: false });
    expect(await ranks('best')).toHaveLength(2);
    expect((await a.as('ann')(`${path}/reset`, {})).status).toBe(403);
    expect((await a.as('maker')(`${path}/reset`, {})).status).toBe(200);
    expect(await ranks('best')).toEqual([]);
    await record('a', 7);
    expect(await ranks('best')).toEqual([['a', 1]]);
    await boards().reset('slam', 'best');
    expect(await ranks('best')).toEqual([]);
    expect((await a.as(null)(`${path}?day=nope`)).status).toBe(400);
    expect((await a.as(null)('/games/slam/boards/none')).status).toBe(404);
    const { manifest } = (await a.app.catalog.get('slam'))!;
    const odd = { ...manifest.boards[0], ranking: 'elo' } as ManifestBoard;
    expect(boards().unknown({ ...manifest, boards: [odd] })).toEqual(['elo']);
  });
});

describe('votes', () => {
  it('leaves skipped players out of a ballot', async () => {
    for (const p of ['ann', 'bob', 'cyd']) await a.play(p, 'slam', ['enter', [p, 1]]);
    const r = a.app.rankings.get('votes')!;
    if (!isVoteRanking(r)) throw new Error('No votes');
    const ref = { game: 'slam', board: await def('crowd'), period: platformDay() };
    const seen = async (skip?: string[]) =>
      (
        await r.ballot(ref, a.ids.val, 10, false, skip && new Set(skip.map((p) => a.ids[p])))
      ).entries
        .map((e) => e.entry)
        .sort();
    expect(await seen()).toEqual(['ann', 'bob', 'cyd']);
    expect(await seen([])).toEqual(['ann', 'bob', 'cyd']);
    expect(await seen(['ann', 'cyd'])).toEqual(['bob']);
  });

  const path = '/games/slam/boards/crowd';
  const sheet = async (who: string | null) => (await a.as(who)(`${path}/entries`)).body;
  const vote = (who: string | null, id: string, value: unknown) =>
    a.as(who)(`${path}/entries/${id}`, { value });

  it('tallies capped votes', async () => {
    for (const p of ['ann', 'bob', 'cyd']) await a.play(p, 'slam', ['enter', [`poem ${p}`, 1]]);
    await a.play('ann', 'slam', ['enter', ['second', 1]]);
    const s = await sheet('ann');
    expect(s).toMatchObject({ own: 'poem ann', left: 2, open: true });
    expect(s.entries).toHaveLength(2);
    expect(JSON.stringify(s.entries)).not.toContain('player');
    expect((await a.as(null)(path)).body.total).toBe(0);

    const all = (await sheet('val')).entries;
    const id = (t: string) => all.find((e: any) => e.entry === t).id;
    expect((await vote(null, id('poem ann'), 3)).status).toBe(401);
    expect((await vote('ann', id('poem ann'), 3)).status).toBe(403);
    expect((await vote('val', id('poem ann'), 9)).status).toBe(400);
    await vote('val', id('poem ann'), 2);
    expect((await vote('val', id('poem ann'), 4)).body.left).toBe(1);
    await vote('wes', id('poem ann'), 5);
    expect((await vote('xia', id('poem ann'), 5)).status).toBe(409);
    await vote('val', id('poem bob'), 3);
    expect((await vote('val', id('poem cyd'), 3)).status).toBe(409);

    const rows = (await a.as(null)(path)).body.rows;
    expect(rows.map((r: any) => [r.player, r.value, r.votes, r.entry])).toEqual([
      [a.ids.ann, 4.5, 2, 'poem ann'],
      [a.ids.bob, 3, 1, 'poem bob'],
    ]);
    await a.remove('wes');
    expect((await a.as(null)(path)).body.rows[0]).toMatchObject({ value: 4, votes: 1 });
  });

  it('offers examples after entries, to entrants only', async () => {
    const club = '/games/slam/boards/club';
    const see = async (who: string) => (await a.as(who)(`${club}/entries`)).body;
    const rate = (who: string, id: string) => a.as(who)(`${club}/entries/${id}`, { value: 4 });
    for (const p of ['ann', 'bob', 'cyd', 'val']) await a.play(p, 'slam', ['enter', [p, 1]]);

    expect(await see('wes')).toMatchObject({ locked: true, left: 0, entries: [] });
    const s = await see('ann');
    expect(s).toMatchObject({ own: 'ann', ownVotes: 0, left: 5 });
    expect(s.entries.map((e: any) => !!e.example)).toEqual([false, false, false, true, true]);
    expect((await rate('wes', s.entries[0].id)).status).toBe(403);

    const target = s.entries[0];
    await rate('ann', target.id);
    const other = ['bob', 'cyd', 'val'].find((p) => p !== target.entry)!;
    await rate(other, target.id);
    expect((await see(target.entry)).ownVotes).toBe(2);
    // Rated entries go last, and entries short of the minimum go first.
    expect((await see('ann')).entries.at(-1)).toMatchObject({ id: target.id, mine: 4 });
    const third = ['bob', 'cyd', 'val'].find((p) => p !== target.entry && p !== other)!;
    expect((await see(third)).entries[2].id).toBe(target.id);

    const sample = s.entries[3].id;
    await rate('ann', sample);
    await rate('bob', sample);
    const rows = (await a.as(null)(club)).body.rows;
    expect(rows.find((r: any) => r.example)).toMatchObject({ name: 'Example', votes: 2 });

    expect((await a.as('ann')(`${club}/hide`, { entry: sample })).status).toBe(403);
    expect((await see('mod')).entries).toHaveLength(6);
    expect((await a.as('mod')(`${club}/hide`, { entry: sample })).status).toBe(200);
    expect((await see('ann')).entries).toHaveLength(4);
    await a.as('mod')(`${club}/hide`, { entry: sample, hidden: false });
    expect((await see('ann')).entries).toHaveLength(5);
    expect((await a.as('mod')(`${club}/hide`, { entry: 'none' })).status).toBe(404);
  });
});
