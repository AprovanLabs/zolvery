import { expect, it } from 'vitest';
import { type Strength, toShot } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/bocce/bot';
import { gap, H, JACK, play, R, SMALL, START, TOUCH, W } from '../../games/bocce/ground';
import { lane, nextBody, start, toss } from '../../games/bocce/rules';

const seed = (i: number) => chance((i + 1).toString(16).padStart(64, '0'));

function run(bots: Strength[], i: number) {
  const r = seed(i);
  const s = start(5, bots.length, r);
  while (!s.over) toss(s, choose(s, bots[s.turn], r), r);
  return s;
}

function wins(a: Strength, b: Strength, n: number) {
  let won = 0;
  for (let i = 0; i < n; i++) {
    const bots = i % 2 ? [a, b] : [b, a];
    const k = bots.indexOf(a);
    const { scores } = run(bots, i);
    if (scores[k] > scores[1 - k]) won++;
  }
  return won;
}

it('plays better at higher strengths', () => {
  expect(wins('medium', 'easy', 30)).toBeGreaterThan(18);
  expect(wins('hard', 'medium', 30)).toBeGreaterThan(16);
});

it('finishes doubles', () => {
  expect(run(['easy', 'medium', 'easy', 'medium'], 3).over).toBe(true);
});

it('keeps every ball on the court and replays the same throw', () => {
  const r = seed(99);
  const s = start(12, 2, r);
  for (let i = 0; i < 150 && !s.over; i++) {
    const body = nextBody(s);
    const at = lane(r.int(0, H));
    const shot = { ...toShot(1, (r.next() - 0.5) * 1.2, r.next()), at, lob: r.next() < 0.3 };
    const from = s.spots.slice();
    from[body] = [START, at];
    toss(s, shot, r);
    const p = s.replays.recent[s.replays.recent.length - 1];
    const out = play(from, body, p.shot);
    if (i % 5 === 0) expect(play(from, body, p.shot, true).spots).toEqual(out.spots);
    const j = out.spots[JACK]!;
    expect(j[0]).toBeGreaterThanOrEqual(SMALL - 0.1);
    expect(j[0]).toBeLessThanOrEqual(W - SMALL + 0.1);
    expect(j[1]).toBeGreaterThanOrEqual(SMALL - 0.1);
    expect(j[1]).toBeLessThanOrEqual(H - SMALL + 0.1);
    for (let k = 1; k < out.spots.length; k++) {
      const b = out.spots[k];
      if (!b) continue;
      expect(b[0]).toBeLessThanOrEqual(W - R + 0.1);
      expect(gap(b, j)).toBeGreaterThan(TOUCH - 6);
    }
  }
});
