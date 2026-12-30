// A line diff for reviewing proposed changes.
import type { FileChange, SourceFiles } from 'zolvery/platform';

export type Line =
  { kind: 'same' | 'add' | 'del'; text: string; at: number } | { kind: 'gap'; count: number };

const CONTEXT = 3;
/** Largest table of line pairs to compare. Beyond it the middle is shown as replaced. */
const CELLS = 4_000_000;

const split = (s: string | null) =>
  s === null || s === '' ? [] : s.replace(/\n$/, '').split('\n');

function middle(a: string[], b: string[]): ('same' | 'add' | 'del')[] {
  const w = b.length + 1;
  if ((a.length + 1) * w > CELLS)
    return [...a.map(() => 'del' as const), ...b.map(() => 'add' as const)];
  const t = new Uint32Array((a.length + 1) * w);
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      t[i * w + j] =
        a[i] === b[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  const out: ('same' | 'add' | 'del')[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push('same');
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && t[(i + 1) * w + j] >= t[i * w + j + 1])) {
      out.push('del');
      i++;
    } else {
      out.push('add');
      j++;
    }
  }
  return out;
}

/** Changed lines with a little context. `at` is the line number on the side shown. */
export function diff(before: string | null, after: string | null) {
  const a = split(before);
  const b = split(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++;
  const same = (n: number) => Array<'same'>(n).fill('same');
  const ops = [
    ...same(head),
    ...middle(a.slice(head, a.length - tail), b.slice(head, b.length - tail)),
    ...same(tail),
  ];
  let i = 0;
  let j = 0;
  const all = ops.map((kind) => {
    if (kind === 'del') return { kind, text: a[i], at: ++i };
    if (kind === 'same') i++;
    return { kind, text: b[j], at: ++j };
  });

  const near = new Uint8Array(all.length);
  all.forEach((l, k) => {
    if (l.kind !== 'same') near.fill(1, Math.max(0, k - CONTEXT), k + CONTEXT + 1);
  });
  const lines: Line[] = [];
  for (let k = 0; k < all.length; k++) {
    if (near[k]) {
      lines.push(all[k]);
      continue;
    }
    const last = lines.at(-1);
    if (last?.kind === 'gap') last.count++;
    else lines.push({ kind: 'gap', count: 1 });
  }
  return {
    lines,
    added: ops.filter((o) => o === 'add').length,
    removed: ops.filter((o) => o === 'del').length,
  };
}

/** The files with the changes applied, or null when a touched file has changed since. */
export function applied(files: SourceFiles, changes: FileChange[]): SourceFiles | null {
  const next = { ...files };
  for (const c of changes) {
    const now = Object.hasOwn(files, c.path) ? files[c.path] : null;
    if (now !== c.before) return null;
    if (c.after === null) delete next[c.path];
    else next[c.path] = c.after;
  }
  return next;
}
