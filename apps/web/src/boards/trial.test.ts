import { expect, it } from 'vitest';
import type { VoteManifest } from 'zolvery/runtime';
import { type Made, rehearsal } from './trial';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const board = (votes: Partial<VoteManifest['votes']>): VoteManifest => ({
  id: 'today',
  title: 'Today',
  period: 'day',
  ranking: 'votes',
  kind: 'votes',
  votes: { range: [0, 1], perPlayer: 8, tally: 'average', minimum: 2, batch: 1, ...votes },
});
const made = (more: Partial<Made> = {}): Made => ({
  board: 'today',
  seat: 0,
  kind: 'votes',
  entry: 'mine',
  ...more,
});
const shown = (s: { entries: { entry: unknown }[] }) => s.entries.map((e) => e.entry);

it('deals examples in batches until too few are left', () => {
  const r = rehearsal(
    board({ style: 'pick', batch: 2 }),
    made({ examples: ['a', 'b', 'c', 'd', 'e'] }),
    [],
    NOW,
  )!;
  expect(r.sheet).toMatchObject({ own: 'mine', left: 8, open: true });
  expect(shown(r.sheet)).toEqual(['a', 'b']);
  const next = r.cast(r.sheet.entries[1].id, 1);
  expect(shown(next)).toEqual(['c', 'd']);
  expect(next.left).toBe(7);
  expect(r.cast(next.entries[0].id, 1).entries).toEqual([]);
});

it('stops at the votes each player has and keeps reveals for results', () => {
  const r = rehearsal(
    board({ style: 'rate', perPlayer: 1 }),
    made({ examples: [{ text: 'a', reveal: 'z' }, 'b'] }),
    [],
    NOW,
  )!;
  expect(shown(r.sheet)).toEqual([{ text: 'a' }]);
  expect(r.cast(r.sheet.entries[0].id, 1)).toMatchObject({ left: 0, entries: [] });
});

it('answers a split entry with the one vote cast', () => {
  const r = rehearsal(
    board({ style: 'split' }),
    made({ examples: [{ choices: ['a', 'b'] }] }),
    [],
    NOW,
  )!;
  expect(r.cast(r.sheet.entries[0].id, 1).answered).toMatchObject({ mine: 1, votes: 1, sum: 1 });
});

it('judges the round before when judging waits for entries to close', () => {
  const r = rehearsal(
    board({ style: 'rate', judging: { after: true, hours: 24 } }),
    made({ examples: ['a'], prompt: 'Why?' }),
    [],
    NOW,
  )!;
  expect(r.sheet.round!.ends).toBeLessThanOrEqual(NOW);
  expect(r.sheet.round!.prompt).toBe('Why?');
  expect(r.sheet.ownRound!.opens).toBeGreaterThan(NOW);
});

it('lists what a match judged of the entries it was dealt', () => {
  const r = rehearsal(board({ style: 'play' }), made({ judged: [1, 0] }), ['dealt'], NOW)!;
  expect(r.sheet.entries).toMatchObject([{ entry: 'dealt', mine: 1 }]);
});
