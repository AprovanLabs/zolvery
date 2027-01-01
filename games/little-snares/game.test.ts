import { describe, expect, it } from 'vitest';
import { turnBoard } from 'zolvery';
import { play } from 'zolvery/test';
import { sceneOf } from './art';
import { game } from './rules';
import { glide, packWay, readField, shapeProblem, solve, targets } from './snare';
import {
  entryOf,
  examplesOf,
  kitFor,
  namesOf,
  solves,
  spareOf,
  titleOf,
  WEEK_COUNT,
  weekAt,
  weekOf,
} from './week';

const DAY = '2026-12-31';
const board = (...rows: string[]) => rows.join('').padEnd(36, '.');
/** Where the imps stand after the wisp glides to `to`. */
const after = (b: string, to: number) => {
  const f = readField(b);
  return glide(f, f.start, to);
};

// A three-move puzzle to enter.
const MINE = board('......', '......', '......', '......', '.WI..#', '#o....');
const WAY = 'jpv';

describe('little snares rules', () => {
  it('lets the wisp pass over imps and stops it at rocks and arches', () => {
    const f = readField(board('W.I.#.', '......', 'a.....'));
    expect(targets(f, f.start)).toEqual([1, 3, 6]);
  });

  it('runs imps to the wisp and shy imps away', () => {
    expect(after(board('I....o', '....W.'), 4).imps).toEqual([4]);
    expect(after(board('..S..o', 'W.....'), 0).imps).toEqual([5]);
    expect(after(board('I.#..o', '....W.'), 4).imps).toEqual([0]);
  });

  it('moves the closest imp first', () => {
    expect(after(board('I...I.', '..W..o'), 3).imps).toEqual([2, 3]);
  });

  it('applies mud, ponds, burrows, berries, and arches', () => {
    expect(after(board('I.m..o', '....W.'), 4).imps).toEqual([2]);
    expect(after(board('I..~.o', '....W.'), 4).imps).toEqual([2]);
    expect(after(board('I.a..o', '......', '....W.'), 16).imps).toEqual([0]);
    expect(after(board('Iu....', '......', '.u..o.', 'W.....'), 5).imps).toEqual([16]);
    const f = readField(board('I.b..o', '....W.'));
    const p = glide(f, f.start, 4);
    expect(p.imps).toEqual([2]);
    expect(glide(f, glide(f, p, 10), 4).imps).toEqual([4]);
  });

  it('finds the shortest solution', () => {
    expect(packWay(solve(readField(MINE)).way!)).toBe(WAY);
    expect(solve(readField(board('o#I.W.', '##....'))).way).toBe(null);
  });

  it('explains what a board is missing', () => {
    expect(shapeProblem('nope')).toMatch(/read/);
    expect(shapeProblem(board('I.o'))).toMatch(/wisp/);
    expect(shapeProblem(board('W.o'))).toMatch(/imp/);
    expect(shapeProblem(board('WII.o'))).toMatch(/each imp/);
    expect(shapeProblem(board('WI.o.u'))).toMatch(/burrow/);
    expect(shapeProblem(board('WI.o.m'), kitFor('ub'))).toMatch(/this week/);
    expect(shapeProblem(MINE, kitFor(''))).toBe('');
  });
});

describe('little snares weeks', () => {
  it('keeps one set all week', () => {
    expect(weekOf('2026-12-28')).toEqual(weekOf('2027-01-03'));
    expect(weekOf('2027-01-04')).not.toEqual(weekOf('2027-01-03'));
  });

  it('has solved puzzles that fit their set', () => {
    for (let i = 0; i < WEEK_COUNT; i++) {
      const w = weekAt(i);
      const all = examplesOf(w);
      expect(all.length).toBeGreaterThanOrEqual(4);
      const names = namesOf(w);
      const titles = [...all, spareOf(w)].map(([b], k) => titleOf(b, names[k]));
      expect(new Set(titles).size).toBe(titles.length);
      for (const [b, way] of [...all, spareOf(w)]) {
        expect(shapeProblem(b, kitFor(w.extras))).toBe('');
        expect(solves(b, way)).toBe(true);
      }
    }
  });

  it('draws a small picture even of a crowded board', () => {
    const b = board('WISoo#', '######', '#~~~~a', 'aa....');
    expect(sceneOf(b, 'x').shapes.length).toBeLessThan(100);
    expect(JSON.stringify(entryOf({ board: b, way: 'abc', name: 3 })).length).toBeLessThan(4500);
    expect(titleOf(b, 1)).not.toBe(titleOf(b, 0));
  });
});

describe('little snares match', () => {
  it('plays, rates, and enters', async () => {
    const m = await play(game, { day: DAY });
    const v = await m.view(0);
    expect(v.rounds).toHaveLength(3);
    expect(v.rounds[0].way).toBe('');
    expect(v.rounds[1].board).toBe('');
    expect(v.rounds[0].limit).toBeLessThanOrEqual(v.rounds[2].limit);
    const first = m.state.rounds[0];
    expect(await m.refused(['solve', first.way.slice(0, 1)])).toMatch(/Catch/);
    expect(await m.refused(['rate', 2])).toMatch(/Finish/);
    await m.move(['solve', first.way]);
    expect(await m.refused(['rate', 4])).toMatch(/rating/);
    await m.move(['rate', 3]);
    await m.move(['quit']);
    expect((await m.view(0)).rounds[1].way).toBe(m.state.rounds[1].way);
    await m.move(['rate', 1]);
    await m.autoplay();
    expect(m.result?.label).toBe('Solved 2 of 3 and entered a puzzle');
    const [e] = (await m.entries()) as any[];
    expect(e.judged[first.dealt]).toBe(3);
    expect(e.entry.title).toBeTruthy();
    expect(e.secret.board).toBe(spareOf(weekOf(DAY))[0]);
  });

  it('refuses easy, unsolved, and copied puzzles', async () => {
    const m = await play(game, { day: DAY });
    await m.move(['build']);
    const enter = (b: string, way: string) => m.refused(['enter', { board: b, way, name: 0 }]);
    expect(await enter(board('I.o.W.'), '0')).toMatch(/Solve/);
    expect(await enter(board('I.o...', '...W..'), '3')).toMatch(/Too easy/);
    // A detour doesn't make an easy puzzle harder.
    expect(await enter(board('I.o...', '...W..'), 'f93')).toMatch(/Too easy/);
    const [b, way] = examplesOf(weekOf(DAY))[0];
    expect(await enter(b, way)).toMatch(/already here/);
    expect(await enter(turnBoard(b.split(''), 6, 6, 5).join(''), way)).toMatch(/already here/);
    expect(await m.refused(['enter', { board: MINE, way: WAY, name: 999 }])).toMatch(/name/);
  });

  it('deals one player’s puzzle to another', async () => {
    const a = await play(game, { day: DAY });
    await a.move(['build']);
    await a.move(['enter', { board: MINE, way: WAY, name: 2 }]);
    const [e] = (await a.entries()) as any[];
    expect(e.judged).toEqual([null, null, null]);

    const sample = { entry: e.entry, secret: e.secret, group: e.group };
    const b = await play(game, { day: DAY, player: 'b', dealt: [sample] });
    const at = b.state.rounds.findIndex((r) => r.board === MINE);
    expect(b.state.rounds[at].example).toBe(false);
    for (let i = 0; i < at; i++) {
      await b.move(['quit']);
      await b.move(['rate', 2]);
    }
    expect((await b.view(0)).rounds[at].title).toBe(e.entry.title);
    await b.move(['solve', WAY]);
    await b.move(['rate', 3]);
    if (b.state.phase === 'play') await b.move(['build']);
    expect(await b.refused(['enter', { board: MINE, way: WAY, name: 0 }])).toMatch(/already/);
    await b.move(['finish']);
    const [f] = (await b.entries()) as any[];
    expect(f.entry).toBe(null);
    expect(f.judged[0]).toBe(3);

    const c = await play(game, { day: '2027-02-10', dealt: [sample], challenge: true });
    expect(c.state.rounds).toHaveLength(1);
    expect(await c.refused(['build'])).toMatch(/build/);
    await c.move(['solve', WAY]);
    expect(await c.refused(['rate', 3])).toMatch(/rated/);
    await c.move(['close']);
    expect(c.result).toEqual({ winners: [0], label: `Solved in 3 moves` });
  });

  it('copes with an empty deal and broken entries', async () => {
    const empty = await play(game, { dealt: [], challenge: true });
    expect(empty.result?.winners).toEqual([]);

    const bad = { entry: 'Broken', secret: { board: 'x', way: 'y' } };
    const m = await play(game, { day: DAY, dealt: [bad, bad, bad] });
    expect(m.state.phase).toBe('build');
    await m.autoplay();
    const [e] = (await m.entries()) as any[];
    expect(e.judged).toEqual([null, null, null]);
    expect(e.entry).toBeTruthy();

    const some = await play(game, { day: DAY, dealt: [bad] });
    await some.autoplay();
    const [g] = (await some.entries()) as any[];
    expect(g.judged[0]).toBe(null);
    expect(g.judged[1]).toBeGreaterThan(0);
  });

  it('keeps practice off the board and refuses bad weeks', async () => {
    const m = await play(game, { day: DAY, daily: false });
    await m.autoplay();
    expect(m.result?.label).toBe('Solved 3 of 3 and built a puzzle');
    expect(await m.entries()).toMatchObject([{ entry: null }]);
    await expect(play(game, { content: { name: 'x' } })).rejects.toThrow(/week/);
  });
});
