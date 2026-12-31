import { expect, it } from 'vitest';
import { readTableLink, sharePath, turnPath } from '../platform/previews';
import { checkSummary } from './summary';

it('rebuilds summaries and refuses what does not fit', () => {
  expect(checkSummary(null, 2)).toBeNull();
  expect(
    checkSummary(
      {
        scores: [1.234, -0],
        unit: ' points\n',
        note: 'a\u202eb',
        extra: 1,
        board: {
          rows: 1,
          cols: 2,
          cells: [{ piece: { seat: 1, label: 'Q', x: 1 }, last: 1 }, null],
        },
      },
      2,
    ),
  ).toEqual({
    scores: [1.23, 0],
    unit: 'points',
    note: 'ab',
    board: { rows: 1, cols: 2, cells: [{ piece: { seat: 1, label: 'Q' }, last: true }, null] },
  });
  for (const bad of [
    { scores: [1] },
    { scores: [1, 'x'] },
    { note: 'x'.repeat(41) },
    { board: { rows: 21, cols: 1, cells: Array(21).fill(null) } },
    { board: { rows: 2, cols: 2, cells: [] } },
    { board: { rows: 1, cols: 1, cells: [{ piece: { seat: 2 } }] } },
    { board: { rows: 1, cols: 1, cells: [{ span: 2 }] } },
    { board: { rows: 1, cols: 1, cells: [{ piece: { label: 'abc' } }] } },
  ])
    expect(() => checkSummary(bad, 2), JSON.stringify(bad)).toThrow();
});

it('reads short and long table links', () => {
  const path = sharePath('Ab3', 'f00d-1234', 40);
  expect(path).toBe('/t/Ab3/f0014');
  expect(readTableLink(path)).toEqual({ id: 'Ab3', short: true, path });
  expect(readTableLink('/t/Ab3/"><')).toEqual({ id: 'Ab3', short: true, path: '/t/Ab3' });
  const [long, q] = turnPath('a_b-c', 'f00d-1234', 4).split('?');
  expect(readTableLink(long, `?${q}`)).toEqual({ id: 'a_b-c', short: false, path: `${long}?${q}` });
  for (const no of ['/', '/t', '/t/a/b/c', '/table/a/b', '/play/a', '/t/%E0'])
    expect(readTableLink(no)).toBeNull();
});
