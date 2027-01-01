import { expect, it } from 'vitest';
import type { Random } from 'zolvery';
import { play } from 'zolvery/test';
import { choose } from '../../games/flying-disc/bot';
import { game } from '../../games/flying-disc/game';
import { flying, sport, start, step } from '../../games/flying-disc/play';

function luck(seed: number): Random {
  let n = seed;
  return {
    next: () => {
      n = (n * 16807) % 2147483647;
      return n / 2147483647;
    },
    int: (a) => a,
    die: () => 1,
    pick: (items) => items[0],
    shuffle: (items) => items.slice(),
  };
}

it('plays out between computers', async () => {
  const m = await play(game, { seats: ['hard', 'easy'] });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.state.scores[0] + m.state.scores[1]).toBeGreaterThan(0);
});

it('plays out with permanent computer teammates', async () => {
  const m = await play(game, { seats: [null, 'medium'], settings: { squad: 'fixed' } });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.result!.winners.every((w) => w < 2)).toBe(true);
});

it('plays out with a computer beside a person', async () => {
  const m = await play(game, { seats: [null, null, 'medium', null] });
  await m.autoplay();
  expect(m.result).toBeTruthy();
});

it('completes most throws and keeps state small', () => {
  const random = luck(11);
  let thrown = 0;
  let caught = 0;
  for (const seats of [2, 6]) {
    const s = start(3, random, seats);
    while (!s.over) {
      const up = flying(s);
      const side = s.ball.side;
      const points = s.scores[side];
      step(
        s,
        s.seats.map((_, k) => choose(s, k, 'medium')),
        random,
      );
      if (!up && flying(s)) thrown++;
      if (
        up &&
        !flying(s) &&
        (s.scores[side] > points || (s.ball.has >= 0 && s.ball.side === side))
      )
        caught++;
      if (s.t % 200 === 0) expect(JSON.stringify(s).length).toBeLessThan(3000);
      if (s.seats.some((t) => sport.sideOf(t.on) !== t.side)) throw new Error('wrong side');
    }
    expect(Math.max(...s.scores)).toBeGreaterThan(0);
  }
  expect(caught / thrown).toBeGreaterThan(0.65);
});

it('plays better on hard than on easy', () => {
  const random = luck(7);
  let won = 0;
  for (let g = 0; g < 5; g++) {
    const s = start(3, random);
    while (!s.over) step(s, [choose(s, 0, 'hard'), choose(s, 1, 'easy')], random);
    if (s.scores[0] > s.scores[1]) won++;
  }
  expect(won).toBeGreaterThan(3);
});
