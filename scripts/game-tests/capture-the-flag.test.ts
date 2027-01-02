import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { play } from 'zolvery/test';
import { choose, step } from '../../games/capture-the-flag/bot';
import { field, MAPS } from '../../games/capture-the-flag/field';
import { game } from '../../games/capture-the-flag/game';
import { active, land, type State, start } from '../../games/capture-the-flag/play';

function luck(n: number): Random {
  const next = () => {
    n = (n * 16807) % 2147483647;
    return n / 2147483647;
  };
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    die: () => 1,
    pick: (items) => items[Math.floor(next() * items.length)],
    shuffle: (items) => items.slice(),
  };
}

function match(s: State, r: Random, level: Strength[], each?: (s: State) => void) {
  while (!s.over) {
    step(
      s,
      level.map((k, i) => choose(s, i, k)),
      r,
    );
    each?.(s);
  }
  return s;
}

it('plays out with two to a team', async () => {
  const m = await play(game, {
    seats: ['hard', 'easy', 'hard', 'easy'],
    settings: { goal: '2' },
  });
  await m.autoplay();
  expect(m.result?.winners).toHaveLength(2);
});

it('plays out in fixed control', async () => {
  const m = await play(game, {
    seats: [null, 'medium'],
    settings: { goal: '2', squad: 'fixed' },
  });
  await m.autoplay();
  expect(m.result).toBeTruthy();
  expect(m.result!.winners.every((w) => w < 2)).toBe(true);
});

it('plays better on hard than on easy', () => {
  let won = 0;
  for (let g = 0; g < 4; g++) {
    const r = luck(100 + g * 13);
    const level: Strength[] = g % 2 ? ['easy', 'hard'] : ['hard', 'easy'];
    const squad = { control: 'switch' as const, bots: level, strength: level[0] };
    const s = match(start(2, r, 2, squad), r, level);
    if (s.scores[g % 2] > s.scores[1 - (g % 2)]) won++;
  }
  expect(won).toBeGreaterThan(2);
});

it('keeps runners out of hedges and the state small with six seats', () => {
  const r = luck(55);
  const squad = {
    control: 'fixed' as const,
    bots: [null, 'medium' as const],
    strength: 'medium' as const,
  };
  const s = start(3, r, 2, squad);
  expect(s.seats).toHaveLength(6);
  let most = 0;
  let stuck = 0;
  match(s, r, ['medium', 'medium'], (q) => {
    if (q.t % 30) return;
    most = Math.max(most, JSON.stringify(q).length);
    for (const p of q.p) if (land(q).push({ x: p.x, y: p.y }, 15)) stuck++;
  });
  expect(stuck).toBe(0);
  expect(most).toBeLessThan(3500);
  expect(s.scores[0] + s.scores[1]).toBeGreaterThan(0);
});

const STYLES = ['lanes', 'gates', 'river', 'island', 'grove', 'fort'];

it('makes a playable field of every style', () => {
  const r = luck(7);
  for (const style of STYLES)
    for (let i = 0; i < 15; i++) {
      const s = start(2, r, 2, undefined, style);
      const m = land(s);
      expect(m.style).toBe(style);
      expect(m.joined()).toBe(true);
      expect(m.route(field.home(0), field.home(1)).far).toBeLessThan(1250);
      for (let k = 0; k < 3; k++) {
        expect(m.room(s.p[k].x, s.p[k].y)).toBeGreaterThanOrEqual(20);
        expect(m.room(s.p[k + 3].x, s.p[k + 3].y)).toBeCloseTo(m.room(s.p[k].x, s.p[k].y), 3);
      }
    }
  expect(MAPS.of(MAPS.fixed('classic')).solids).toHaveLength(6);
});

it.each(STYLES)('scores and keeps moving on %s fields', (style) => {
  let caps = 0;
  let stuck = 0;
  let seen = 0;
  for (let g = 0; g < 2; g++) {
    const r = luck(300 + g * 17 + style.length);
    const level: Strength[] = ['medium', 'medium'];
    const s = start(2, r, 2, { control: 'switch', bots: level, strength: 'medium' }, style);
    const m = land(s);
    let was = s.p.map((p) => ({ x: p.x, y: p.y }));
    match(s, r, level, (q) => {
      if (q.t % 60) return;
      q.p.forEach((p, i) => {
        expect(m.room(p.x, p.y)).toBeGreaterThan(15);
        // Raiders and carriers should be getting somewhere.
        if (q.phase !== 'play' || !active(q, i) || q.mind[i].j > 2) return;
        seen++;
        if (Math.hypot(p.x - was[i].x, p.y - was[i].y) < 25 && m.room(p.x, p.y) < 30) stuck++;
      });
      was = q.p.map((p) => ({ x: p.x, y: p.y }));
    });
    caps += s.scores[0] + s.scores[1];
  }
  expect(caps).toBeGreaterThan(0);
  expect(stuck).toBeLessThan(seen * 0.05 + 2);
});

it('plays better on hard than on easy on new fields', () => {
  let won = 0;
  STYLES.forEach((style, g) => {
    const r = luck(900 + g * 31);
    const level: Strength[] = g % 2 ? ['easy', 'hard'] : ['hard', 'easy'];
    const squad = { control: 'switch' as const, bots: level, strength: level[0] };
    const s = match(start(2, r, 2, squad, style), r, level);
    if (s.scores[g % 2] > s.scores[1 - (g % 2)]) won++;
  });
  expect(won).toBeGreaterThan(4);
});
