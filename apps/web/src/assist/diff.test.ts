import { expect, it } from 'vitest';
import { applied, diff } from './diff';

it('shows changed lines with context', () => {
  const a = Array.from({ length: 20 }, (_, i) => `l${i + 1}`);
  const b = [...a];
  b[10] = 'new';
  const d = diff(a.join('\n'), b.join('\n'));
  expect([d.added, d.removed]).toEqual([1, 1]);
  expect(d.lines[0]).toEqual({ kind: 'gap', count: 7 });
  expect(d.lines).toContainEqual({ kind: 'del', text: 'l11', at: 11 });
  expect(d.lines).toContainEqual({ kind: 'add', text: 'new', at: 11 });
  expect(d.lines.at(-1)).toEqual({ kind: 'gap', count: 6 });
});

it('handles new, removed, and very large files', () => {
  expect(diff(null, 'a\nb\n')).toMatchObject({ added: 2, removed: 0 });
  expect(diff('a\n', null)).toMatchObject({ added: 0, removed: 1 });
  const big = (p: string) => Array.from({ length: 2500 }, (_, i) => p + i).join('\n');
  expect(diff(big('a'), big('b'))).toMatchObject({ added: 2500, removed: 2500 });
});

it('applies changes only to the files they were made for', () => {
  const c = [
    { path: 'a', before: '1', after: '2' },
    { path: 'b', before: 'x', after: null },
    { path: 'c', before: null, after: 'y' },
  ];
  expect(applied({ a: '1', b: 'x', d: 'keep' }, c)).toEqual({ a: '2', c: 'y', d: 'keep' });
  expect(applied({ a: '9', b: 'x' }, c)).toBeNull();
});
