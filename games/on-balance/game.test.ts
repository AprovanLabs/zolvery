import { describe, expect, it } from 'vitest';
import type { Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { play } from 'zolvery/test';
import { choose, clues, odds } from './bot';
import { game } from './game';
import {
  against,
  current,
  deal,
  decide,
  favors,
  kept,
  type Report,
  type Role,
  type Round,
  score,
  setup,
  show,
  sumOf,
  tableFor,
  tied,
  turn,
  view,
  vote,
} from './rules';
import summary from './summary';
import { phrase, ROUTES } from './valley';

const rep = (on: number, value: number, text = 0): Report => ({ on, value, text });
// Route 0 is safe, 10 to 4. Seat 2 is led astray and seat 3 is the Wrecker.
const ROLES: Role[] = ['driver', 'driver', 'driver', 'wrecker'];
const HANDS = [
  [rep(0, 3), rep(0, 1, 1)],
  [rep(0, 3, 1), rep(1, 1)],
  [rep(0, 1, 2), rep(1, 2)],
  [rep(0, 2), rep(1, 1, 1)],
];
const TOTALS = sumOf(HANDS.flat());

const fixed = {
  ...game,
  setup: (ctx: any) => {
    const s = game.setup(ctx);
    s.roles = ROLES;
    Object.assign(s.rounds[0], { leader: 0, hands: HANDS, safe: 0, totals: TOTALS });
    return s;
  },
};
const start = () => play(fixed as typeof game, { seats: 4 });
type M = Awaited<ReturnType<typeof start>>;

async function all(m: M, what: 'show' | 'vote', picks: number[]) {
  for (const i of [0, 1, 2, 3]) await m.move([what, picks[i]], i);
}
/** Plays a crossing that succeeds or fails. */
async function cross(m: M, good: boolean) {
  const safe = current(m.state).safe!;
  await all(m, 'show', [0, 0, 0, 0]);
  await all(
    m,
    'vote',
    [0, 1, 2, 3].map(() => (good ? safe : 1 - safe)),
  );
}

describe('on balance', () => {
  it('summarizes only what everyone knows', async () => {
    const m = await start();
    expect(await m.summary(summary)).toEqual({ note: 'Crossing 1' });
    await cross(m, false);
    expect(await m.summary(summary)).toEqual({ note: 'Crossing 2 · 0 safe, 1 wrecked' });
    for (let k = 0; k < 3; k++) await cross(m, true);
    expect(await m.summary(summary)).toEqual({ note: '3 safe, 1 wrecked' });
  });

  it('deals a clear winner, an honest mistake, and cover for wreckers', () => {
    const random = chance('cd'.repeat(32));
    for (const n of [4, 5, 6, 7]) {
      const t = tableFor(n);
      const s = setup(n, random);
      expect(s.roles.filter((r) => r === 'wrecker')).toHaveLength(t.wreckers);
      for (let g = 0; g < 60; g++) {
        const hands = deal(s.roles, random);
        const totals = sumOf(hands.flat());
        expect(totals[0]).not.toBe(totals[1]);
        const safe = favors(totals);
        const astray = hands.flatMap((h, i) => (favors(sumOf(h)) === safe ? [] : [i]));
        expect(t.astray.includes(astray.length)).toBe(true);
        expect(astray.some((i) => s.roles[i] === 'driver')).toBe(true);
        hands.forEach((h, i) => {
          expect(h).toHaveLength(2);
          expect(sumOf(h)[0]).not.toBe(sumOf(h)[1]);
          if (s.roles[i] === 'wrecker') expect(h.some((r) => r.on !== safe)).toBe(true);
        });
        const texts = hands.flat().map((r) => `${r.on}:${phrase(0, r.value, r.text)}`);
        expect(new Set(texts).size).toBe(texts.length);
      }
    }
  });

  it('has words for every report', () => {
    for (let i = 0; i < ROUTES.length; i++)
      for (const value of [1, 2, 3])
        for (let k = 0; k < 12; k++) expect(phrase(i, value, k).length).toBeGreaterThan(0);
  });

  it('hides roles, reports, and the safe route', async () => {
    const m = await start();
    expect(m.manifest.serverHosted).toBe(true);
    expect(m.manifest.shared).toBe(false);
    expect(m.turn).toHaveLength(4);
    await m.move(['show', 1], 0);
    const other = await m.view(1);
    expect(other.roles).toEqual([null, 'driver', null, null]);
    expect(other.ready).toEqual([true, false, false, false]);
    expect(other.mine).toBe(null);
    expect(other.rounds[0].hands).toEqual([null, HANDS[1], null, null]);
    expect(other.rounds[0].shown).toEqual([]);
    expect(other.rounds[0].safe).toBe(null);
    expect(other.rounds[0].totals).toBe(null);
    expect('order' in other).toBe(false);
    expect((await m.view(0)).mine).toBe(1);
    const watcher = (await m.view(null)).rounds[0];
    expect(watcher.hands.every((h) => h === null)).toBe(true);
    expect(watcher.safe).toBe(null);
    const wrecker = (await m.view(3)).rounds[0];
    expect(wrecker.safe).toBe(0);
    expect(wrecker.totals).toEqual(TOTALS);
    expect(wrecker.hands.filter((h) => h)).toHaveLength(1);
  });

  it('lets two wreckers see each other', async () => {
    const m = await play(game, { seats: 6 });
    const w = m.state.roles.indexOf('wrecker');
    expect((await m.view(w)).roles.filter((r) => r)).toEqual(['wrecker', 'wrecker']);
    const d = m.state.roles.indexOf('driver');
    expect((await m.view(d)).roles.filter((r) => r)).toEqual(['driver']);
  });

  it('reveals reports together, then votes, then only the safe route', async () => {
    const m = await start();
    expect(await m.refused(['vote', 0], 0)).toMatch(/not time/);
    expect(await m.refused(['show', 2], 0)).toMatch(/one of your reports/);
    await all(m, 'show', [0, 0, 1, 1]);
    expect((await m.view(null)).rounds[0].shown).toEqual([
      HANDS[0][0],
      HANDS[1][0],
      HANDS[2][1],
      HANDS[3][1],
    ]);
    expect(await m.refused(['show', 0], 0)).toMatch(/already shown/);
    expect(await m.refused(['vote', 5], 0)).toMatch(/two routes/);
    await m.move(['vote', 1], 0);
    expect((await m.view(1)).rounds[0].votes).toEqual([]);
    for (const i of [1, 2, 3]) await m.move(['vote', i === 1 ? 1 : 0], i);
    const seen = await m.view(1);
    // A tie goes the leader's way.
    expect(seen.rounds[0].taken).toBe(1);
    expect(seen.rounds[0].safe).toBe(0);
    expect(seen.rounds[0].totals).toBe(null);
    expect(seen.rounds[0].hands[3]).toBe(null);
    expect(score(seen.rounds)).toEqual({ good: 0, bad: 1 });
    expect(seen.phase).toBe('argue');
    expect(seen.rounds[1].leader).toBe(1);
    expect(seen.rounds[1].safe).toBe(null);
  });

  it('counts votes and reads hands', () => {
    expect(decide([0, 1, 1], 0)).toBe(1);
    expect(decide([0, 1, 1, 0], 2)).toBe(1);
    expect(tied([0, 1, 1, 0])).toBe(true);
    expect(tied([0, 0, 1, 0])).toBe(false);
    expect(kept(HANDS[1], { ...HANDS[1][0] })).toEqual(HANDS[1][1]);
    expect(kept(HANDS[1], HANDS[1][1])).toEqual(HANDS[1][0]);
    expect(against(HANDS[3], HANDS[3][1])).toBe(true);
    expect(against(HANDS[2], HANDS[2][1])).toBe(false);
  });

  it('gives the win to every Driver after three safe crossings', async () => {
    const m = await start();
    await cross(m, true);
    await cross(m, false);
    await cross(m, true);
    expect(m.result).toBe(null);
    await cross(m, true);
    expect(m.result).toEqual({ winners: [0, 1, 2], label: 'The Drivers win' });
    expect((await m.entries()).map((e) => e.seat)).toEqual([0, 1, 2]);
    const seen = await m.view(null);
    expect(seen.roles).toEqual(ROLES);
    expect(seen.rounds[0].hands).toEqual(HANDS);
    expect(seen.rounds[0].totals).toEqual(TOTALS);
  });

  it('gives the win to the Wrecker after two wrecked crossings', async () => {
    const m = await start();
    await cross(m, false);
    await cross(m, true);
    expect(m.result).toBe(null);
    await cross(m, false);
    expect(m.result).toEqual({ winners: [3], label: 'The Wrecker wins' });
  });
});

describe('on balance bots', () => {
  it('argue honestly as Drivers', async () => {
    const m = await start();
    const [, k] = (await m.bot(2)) as [string, number];
    expect(k).toBe(1);
    await all(m, 'show', [0, 0, 0, 0]);
    expect(await m.bot(1, 'hard')).toEqual(['vote', 0]);
  });

  it('suspect whoever argued for the unsafe route', async () => {
    const m = await start();
    await all(m, 'show', [0, 0, 0, 1]);
    await all(m, 'vote', [0, 0, 0, 1]);
    await all(m, 'show', [0, 0, 0, 0]);
    const p = odds(await m.view(0), 0, 'hard');
    expect(p[0]).toBe(0);
    expect(p[3]).toBeGreaterThan(p[1]);
  });

  it('suspect more when the viewer was led astray too', () => {
    const r: Round = {
      routes: [0, 1],
      leader: 0,
      hands: [HANDS[1], null, null, null],
      shown: [rep(0, 3), rep(0, 3), rep(0, 2), rep(1, 2)],
      votes: [0, 0, 0, 1],
      taken: 0,
      safe: 0,
      totals: null,
    };
    const calm = clues(r)[3];
    const sure = clues({
      ...r,
      hands: [HANDS[2], null, null, null],
      shown: [rep(1, 2), rep(0, 3), rep(0, 2), rep(1, 2)],
    })[3];
    expect(calm).toBeGreaterThan(0);
    expect(sure).toBeGreaterThan(calm);
  });

  it('wreck the crossing when Drivers are one away', () => {
    const random = chance('ef'.repeat(32));
    const s = setup(4, random);
    s.roles = ROLES;
    const won: Round = { ...s.rounds[0], hands: HANDS, safe: 0, totals: TOTALS };
    const past: Round = {
      ...won,
      shown: HANDS.map((h) => h[0]),
      votes: [0, 0, 0, 0],
      taken: 0,
    };
    s.rounds = [past, past, { ...won }];
    expect(choose(view(s, 3), 3, 'medium', random)).toEqual(['show', 1]);
    for (const i of [0, 1, 2, 3]) show(s, i, i < 2 ? 0 : 1);
    expect(choose(view(s, 3), 3, 'medium', random)).toEqual(['vote', 1]);
  });

  it('win more often by reading the table than by guessing', () => {
    const random = chance('ab'.repeat(32));
    const wins = (guess: boolean) => {
      let won = 0;
      for (let g = 0; g < 30; g++) {
        const s = setup(4, chance(g.toString(16).padStart(64, '1')));
        while (!s.winner)
          for (const i of turn(s)) {
            const [what, arg] = choose(view(s, i), i, 'hard', random);
            if (what === 'show') show(s, i, arg);
            else vote(s, i, guess && s.roles[i] === 'driver' ? random.int(0, 1) : arg, random);
          }
        if (s.winner === 'driver') won++;
      }
      return won;
    };
    expect(wins(false)).toBeGreaterThan(wins(true) + 5);
  });

  it.each(['medium', 'hard'] as const)(
    'keep %s games near even, and remembering pays off',
    (level) => {
      const wins = (remember: boolean) => {
        const random = chance('5a'.repeat(32));
        let won = 0;
        for (let g = 0; g < 240; g++) {
          const s = setup(4 + (g % 4), chance(g.toString(16).padStart(64, '3')));
          while (!s.winner)
            for (const i of turn(s)) {
              const v = view(s, i);
              if (!remember && s.roles[i] === 'driver') v.rounds = [current(v)];
              const [what, arg] = choose(v, i, level, random);
              if (what === 'show') show(s, i, arg);
              else vote(s, i, arg, random);
            }
          if (s.winner === 'driver') won++;
        }
        return won / 240;
      };
      const mindful = wins(true);
      expect(mindful).toBeGreaterThan(0.4);
      expect(mindful).toBeLessThan(0.67);
      expect(mindful).toBeGreaterThan(wins(false) + 0.08);
    },
  );

  it.each([
    [4, 'easy'],
    [5, 'medium'],
    [6, 'medium'],
    [7, 'hard'],
  ])('finish a game of %i on %s', async (n, level) => {
    const m = await play(game, { seats: n as number, seed: `bots${n}` });
    await m.autoplay(level as Strength, 200);
    expect(m.result).not.toBe(null);
  });
});
