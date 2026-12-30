import { expect, it } from 'vitest';
import { LAYOUT_CHECKS } from 'zolvery/platform';
import { newSeed, normalizeManifest, RUNTIME_VERSION } from 'zolvery/runtime';
import { needsContent, readFound, summarize, trial } from './model';

const m = (o: object = {}) =>
  normalizeManifest({
    runtime: RUNTIME_VERSION,
    name: 'G',
    seats: { min: 2, max: 4 },
    moves: [],
    ...o,
  });
const seed = newSeed();
const day = '2026-12-30';
const content = { day: '2027-01-02', content: 7 };

it('gives one person every seat without a bot', () => {
  const c = trial(m(), seed, day, content);
  expect(c.seats.map((s) => s.bot)).toEqual([null, null]);
  expect(c).toMatchObject({ day, daily: false });
  expect(c.content).toBeUndefined();
  expect(trial(m({ hasBot: true }), seed, day, null).seats[1].bot).toBe('medium');
});

it('plays uploaded content on its own day', () => {
  const authored = m({ seats: { min: 1, max: 2 }, daily: { attempts: 1, generated: false } });
  expect(needsContent(authored)).toBe(true);
  expect(trial(authored, seed, day, content)).toMatchObject({
    day: content.day,
    daily: true,
    content: 7,
  });
  const optional = m({
    seats: { min: 1, max: 2 },
    daily: { attempts: 1, generated: false, optional: true },
  });
  expect(needsContent(optional)).toBe(false);
  expect(trial(optional, seed, day, null).daily).toBe(false);
  expect(trial(optional, seed, day, content).seats).toHaveLength(1);
});

it('trusts little of what a frame reports', () => {
  expect(readFound('x')).toEqual([]);
  expect(
    readFound([
      ['nope', 'a'],
      ['size', 3],
      ['size', 'a'.repeat(500)],
    ]),
  ).toEqual([['size', 'a'.repeat(200)]]);
});

it('summarizes findings across sizes', () => {
  const r = summarize([
    {
      where: 'Phone',
      found: [
        ['size', 'Small'],
        ['labels', 'Bare'],
      ],
    },
    { where: 'Desktop', found: [['labels', 'Bare']] },
  ]);
  expect(r).toHaveLength(Object.keys(LAYOUT_CHECKS).length);
  const of = (id: string) => r.find((c) => c.id === id);
  expect(of('board')?.status).toBe('pass');
  expect(of('size')).toMatchObject({ status: 'warn', detail: 'Phone: Small' });
  expect(of('labels')?.detail).toBe('Bare');
});
