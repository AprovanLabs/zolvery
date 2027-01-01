import { describe, expect, it } from 'vitest';
import { turnBoard } from 'zolvery';
import { play } from 'zolvery/test';
import { sceneOf } from './art';
import { game } from './rules';
import {
  glide,
  type Pos,
  packWay,
  readField,
  shapeProblem,
  solve,
  type Trace,
  targets,
  unpackWay,
} from './snare';
import { BOX, type Pose, poseAt, restOf, showOf, sideOf } from './stage';
import {
  entryOf,
  examplesOf,
  kitFor,
  namesOf,
  solves,
  spareOf,
  titleOf,
  todaysExamples,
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

  it('stops imps at a burrow the wisp is on and sends them through once', () => {
    expect(after(board('I.u...', '......', 'u.....', '..W...'), 2).imps).toEqual([1]);
    // An imp resting on a burrow goes round once and stops.
    const f = readField(board('I.u.u.', '.....W'));
    expect(glide(f, { wisp: 11, imps: [2], eaten: 0 }, 5).imps).toEqual([3]);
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

describe('little snares stage', () => {
  const box = (p: Pose, i: number) => {
    const [w, h] = i ? BOX.imp : BOX.wisp;
    return [p.x - w * p.k, p.y - h * p.k, p.x + w * p.k, p.y + h * p.k];
  };
  const apart = (ps: Pose[]) =>
    ps.every((p, i) =>
      ps.every((q, j) => {
        if (j <= i || p.o < 0.05 || q.o < 0.05) return true;
        const [a, b] = [box(p, i), box(q, j)];
        return a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
      }),
    );
  const follow = (b: string, way: number[]) => {
    const f = readField(b);
    let p: Pos = f.start;
    let was = 1;
    for (const t of way) {
      expect(targets(f, p)).toContain(t);
      const trace: Trace = { to: t, runs: [] };
      const q = glide(f, p, t, trace);
      const s = { from: p, to: q, trace };
      const show = showOf(f, s, was);
      let clear = apart(restOf(f, q, sideOf(f, s)));
      for (let ms = 0; ms <= show.ms; ms += 15)
        if (!apart(show.tracks.map((k) => poseAt(k, ms)))) clear = false;
      expect(clear).toBe(true);
      was = sideOf(f, s);
      p = q;
    }
  };

  it('keeps the wisp and imps apart through every kind of move', () => {
    // Arrive from each side, leave across the imp, and pass over it.
    follow(
      board('......', '......', 'I..W..', '......', '......', '.....o'),
      [14, 12, 24, 26, 2, 32, 35, 30],
    );
    follow(
      board('..I...', '......', '......', 'W.....', '......', '.....o'),
      [20, 2, 32, 30, 6, 8],
    );
    follow(board('Iu....', '......', '.u....', '.....W', '......', 'o.....'), [5]);
    follow(board('Iu....', '......', '.u....', '...W..', '......', 'o.....'), [23, 5, 11, 10]);
    for (const n of [0, 1, 2]) {
      const [b, way] = examplesOf(weekAt(n))[3];
      follow(b, unpackWay(way)!);
    }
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
      expect(all.length).toBe(21);
      const seen = new Set<number>();
      for (let d = 1; d <= 7; d++) {
        const today = todaysExamples(w, `2027-01-0${d}`);
        expect(today).toHaveLength(3);
        for (const { at } of today) seen.add(at);
      }
      expect(seen.size).toBe(21);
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
  });

  it('skips building once the player has entered this week', async () => {
    const secret = { board: MINE, way: WAY, name: 2 };
    const sample = { entry: entryOf(secret) as any, secret };
    const m = await play(game, { day: DAY, dealt: [sample], entered: true });
    expect((await m.view(0)).entered).toBe(true);
    expect(await m.refused(['build'])).toMatch(/build/);
    for (const r of m.state.rounds) {
      await m.move(['solve', r.way]);
      await m.move(['rate', 2]);
    }
    expect(m.state.phase).toBe('done');
    expect(m.result?.label).toBe('Solved 3 of 3');
    expect(await m.entries()).toMatchObject([{ entry: null, judged: [2, 2, 2] }]);

    const bot = await play(game, { day: DAY, entered: true });
    await bot.autoplay();
    expect(bot.state.entry).toBe(null);
    const bad = { entry: 'Broken', secret: null };
    const none = await play(game, { day: DAY, dealt: [bad, bad, bad], entered: true });
    expect(none.result?.label).toBe('No puzzles played');
  });

  it('plays one shared puzzle from any week and ends there', async () => {
    const secret = { board: MINE, way: WAY, name: 2 };
    const sample = { entry: entryOf(secret) as any, secret };
    const c = await play(game, { day: '2027-02-10', dealt: [sample], challenge: true });
    const v = await c.view(0);
    expect(v.rounds).toHaveLength(1);
    expect(v.rounds[0].title).toBe(titleOf(MINE, 2));
    expect(v.rounds[0].way).toBe('');
    expect(await c.refused(['build'])).toMatch(/build/);
    await c.move(['solve', WAY]);
    expect(c.result).toEqual({ winners: [0], label: 'Solved in 3 moves' });
    expect((await c.view(0)).rounds[0].way).toBe(WAY);
    expect(await c.entries()).toMatchObject([{ entry: null, judged: [null] }]);

    // Only the secret matters, whatever content came with it.
    const lost = await play(game, {
      content: { name: 'x' },
      dealt: [sample],
      challenge: true,
      daily: false,
    });
    await lost.move(['quit']);
    expect(lost.result).toEqual({ winners: [], label: 'The imps got away' });
    expect((await lost.view(0)).rounds[0].way).toBe(WAY);

    const bot = await play(game, { dealt: [sample], challenge: true });
    await bot.autoplay();
    expect(bot.result?.winners).toEqual([0]);

    for (const dealt of [[], [{ entry: 'Broken', secret: 'x' }]]) {
      const empty = await play(game, { dealt, challenge: true });
      expect(empty.result).toEqual({ winners: [], label: 'This puzzle can’t be played' });
    }
  });

  it('copes with an empty deal and broken entries', async () => {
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
