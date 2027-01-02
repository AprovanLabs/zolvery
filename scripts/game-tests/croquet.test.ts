import { expect, it } from 'vitest';
import type { Random, Strength } from 'zolvery';
import { chance } from 'zolvery/runtime';
import { choose } from '../../games/croquet/bot';
import { COURSES, type CourseId, goalOf, start, strike } from '../../games/croquet/lawn';

const seeded = (n: number): Random => chance((n * 7919).toString(16).padStart(64, '0'));

function match(course: CourseId, levels: Strength[], seed: number) {
  const random = seeded(seed);
  const s = start(course, levels.length, random);
  while (!s.over) strike(s, choose(s, levels[s.turn], random));
  return s;
}

/** Share of matches the stronger level wins, taking turns to start. */
function edge(strong: Strength, weak: Strength, n: number) {
  let won = 0;
  for (let i = 0; i < n; i++) {
    const seat = i % 2;
    const s = match('full', seat ? [weak, strong] : [strong, weak], i + 1);
    if (s.winners.length === 1 && s.winners[0] === seat) won++;
  }
  return won / n;
}

it('plays better on harder levels', () => {
  expect(edge('medium', 'easy', 30)).toBeGreaterThan(0.65);
  expect(edge('hard', 'medium', 60)).toBeGreaterThan(0.55);
});

it('finishes most matches at the stake on every course', () => {
  for (const course of ['short', 'full', 'long'] as CourseId[]) {
    let home = 0;
    for (let i = 0; i < 8; i++) {
      const s = match(course, i % 2 ? ['medium', 'medium'] : ['easy', 'medium', 'hard', 'easy'], i);
      if (Math.max(...s.scores) === goalOf(COURSES[course])) home++;
    }
    expect(home).toBeGreaterThanOrEqual(7);
  }
});
