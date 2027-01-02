import { expect, it } from 'vitest';
import type { WidgetPicture, WidgetState } from 'zolvery/platform';
import { ApiFailure } from '../app/api';
import { barOf, troubleOf } from './bar';

const pic = (p: Partial<WidgetPicture> = {}): WidgetPicture => ({
  image: '',
  rows: 1,
  cols: 1,
  taps: [0],
  holding: false,
  labels: [''],
  status: 'Your turn',
  over: false,
  won: false,
  ...p,
});
const state = (p: Partial<WidgetState> = {}): WidgetState => ({
  ...pic(),
  v: 1,
  game: { slug: 'g', name: 'Chess', icon: null, path: '/play/g' },
  token: 't',
  pieces: ['a', 'b'],
  ...p,
});
const bar = (p: Partial<WidgetState>) => {
  const s = state(p);
  return barOf(s, s, 'Chess');
};
const looks = (p: Partial<WidgetState>) => {
  const b = bar(p);
  return [b.me.look, b.them?.look, b.words];
};
const end = { over: true, taps: [] };

it('lights the side to move', () => {
  expect(looks({ up: 0 })).toEqual(['active', 'waiting', 'Chess']);
  expect(bar({ up: 0 })).toMatchObject({ strong: false, me: { piece: 'a' }, them: { piece: 'b' } });
  expect(bar({ up: 0, note: 'Check!' })).toMatchObject({ words: 'Check!', strong: true });
  expect(looks({ up: 1, taps: [] })).toEqual(['waiting', 'active', null]);
  expect(looks({ taps: [] })).toEqual(['waiting', 'waiting', 'No moves left']);
  expect(looks({ taps: [], note: 'Stuck' })).toEqual(['waiting', 'waiting', 'Stuck']);
});

it('crowns the winner and tells a draw from other endings', () => {
  expect(looks({ ...end, winner: 0 })).toEqual(['active', 'waiting', 'You won']);
  expect(bar({ ...end, winner: 1 }).them?.crown).toBe(true);
  expect(looks({ ...end, winner: 1 })).toEqual(['waiting', 'active', 'Computer won']);
  expect(looks(end)).toEqual(['plain', 'plain', 'Draw']);
  expect(looks({ ...end, note: 'You won together' })).toEqual([
    'plain',
    'plain',
    'You won together',
  ]);
});

it('shows scores and one opponent', () => {
  const b = bar({ up: 2, pieces: ['a', 'b', 'c'], scores: [3, 4, 5] });
  expect(b).toMatchObject({ scored: true, me: { score: 3 }, them: { piece: 'c', score: 5 } });
  expect(bar({ up: 0, pieces: ['a', 'b', 'c'] }).them?.piece).toBe('b');
  expect(bar({ up: 0, pieces: ['a'] }).them).toBeNull();
  expect(bar({ up: 0 }).scored).toBe(false);
});

it('reads older answers from their status', () => {
  const old = (p: Partial<WidgetState>) => looks({ pieces: undefined, ...p });
  expect(bar({ pieces: undefined }).me.piece).toBeNull();
  expect(old({})).toEqual(['active', 'waiting', 'Chess']);
  expect(old({ status: 'Choose where to move', holding: true })[2]).toBe('Chess');
  expect(old({ status: 'Check!' })[2]).toBe('Check!');
  expect(old({ status: 'Your turn · 2 to 2' })[2]).toBe('2 to 2');
  expect(old({ status: 'No moves left', taps: [] })).toEqual([
    'waiting',
    'waiting',
    'No moves left',
  ]);
  expect(old({ ...end, won: true, status: 'You won! · Checkmate' })[2]).toBe('You won');
  expect(old({ ...end, status: 'Computer won · Checkmate' })[2]).toBe('Computer won');
  expect(old({ ...end, status: "It's a draw · Stalemate" })).toEqual(['plain', 'plain', 'Draw']);
  expect(old({ ...end, status: 'Game over' })[2]).toBe('Game over');
  const s = state({ pieces: undefined, before: pic({ taps: [], status: '3 to 2' }) });
  expect(barOf(s, s.before!, 'Chess')).toMatchObject({ words: null, them: { look: 'active' } });
});

it('names what went wrong', () => {
  const of = (status: number, online = true) => troubleOf(new ApiFailure(status, 'x'), online);
  expect(of(0, false)).toBe('offline');
  expect([0, 500, 502, 429, 503, 422].map((s) => of(s))).toEqual([
    'unreachable',
    'unreachable',
    'unreachable',
    'busy',
    'busy',
    'stopped',
  ]);
});

it('shows the server’s words for a board that refreshes', () => {
  const live = { refresh: 1800, title: 'vs Sam' };
  expect(bar({ ...live, up: 1 })).toMatchObject({ words: 'vs Sam', strong: false });
  expect(bar({ ...live, up: 0, note: 'Check!' })).toMatchObject({ words: 'Check!', strong: true });
  expect(bar({ ...live })).toMatchObject({ words: 'vs Sam' });
  expect(bar({ ...live, ...end, winner: 1, result: 'Sam won' }).words).toBe('Sam won');
  const before = pic({ up: 1, title: 'vs Sam' });
  expect(barOf(state({ ...live, before }), before, 'Chess').words).toBeNull();
});
