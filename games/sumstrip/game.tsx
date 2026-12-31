import { useState } from 'react';
import {
  Board,
  type Cell,
  type Clue,
  defineGame,
  Grid,
  onlySolution,
  puzzleBank,
  SheetControls,
  SheetHeader,
  sheetPuzzle,
  turnOfDay,
  useSheet,
  type ViewProps,
} from 'zolvery';
import bank from './puzzles.txt';
import { code, type Field, mirror, next, read, search, span, total, write } from './strips';
import './style.css';

// `pnpm puzzles sumstrip` generates these.
const puzzles = puzzleBank(bank);

export const game = defineGame(
  sheetPuzzle<Field>({
    name: 'Sumstrip',
    description: 'Keep one unbroken strip of numbers in each row so every total adds up.',
    make: (level, random, day) => mirror(puzzles.pick(level, random, day), turnOfDay(random, day)),
    read,
    distinct: 400,
    solve: (f) => onlySolution(search(f)),
    most: 49,
    write,
    next,
  }),
);

type Span = { from: number; to: number };
const between = (a: number, b: number): Span => ({ from: Math.min(a, b), to: Math.max(a, b) });

export default function View({ move, result }: ViewProps<typeof game>) {
  const sheet = useSheet<ViewProps<typeof game>['state']>(move, {
    write,
    unit: { one: 'strip', many: 'strips' },
  });
  const { state: s, live } = sheet;
  const { size, nums, cells } = s;
  const rowOf = (i: number) => Math.floor(i / size);
  const colOf = (i: number) => i % size;
  const [held, hold] = useState(-1);
  const [aim, setAim] = useState<{ row: number; at: Span } | null>(null);

  // The first end of a strip being tapped out, while that strip is still there.
  const anchor =
    live && held >= 0 && cells[rowOf(held) * size] === code(size, colOf(held), colOf(held))
      ? held
      : -1;

  const strips = s.rows.map((_, r): Span | null => {
    if (live && aim?.row === r) return aim.at;
    const c = cells[r * size];
    return c ? span(size, c) : null;
  });
  const sums = strips.map((x, r) => (x ? total(s, r, x.from, x.to) : 0));
  const done = strips.filter(Boolean).length;
  const down = s.cols.map((_, c) =>
    strips.reduce((k, x, r) => k + (x && c >= x.from && c <= x.to ? nums[r * size + c] : 0), 0),
  );
  const pending = (r: number) => (anchor >= 0 && rowOf(anchor) === r) || (live && aim?.row === r);
  const off = (r: number) => !!strips[r] && sums[r] !== s.rows[r] && !pending(r);

  const set = (r: number, x: Span | null) =>
    sheet.fill([[r * size, x ? code(size, x.from, x.to) : 0]]);

  const press = (i: number) => {
    const r = rowOf(i);
    const c = colOf(i);
    if (anchor >= 0 && rowOf(anchor) === r) {
      hold(-1);
      set(r, between(colOf(anchor), c));
      return;
    }
    const now = sheet.at(r * size);
    if (now) {
      const x = span(size, now);
      if (c >= x.from && c <= x.to) {
        hold(-1);
        set(r, null);
        return;
      }
    }
    hold(i);
    set(r, { from: c, to: c });
  };
  const drag = (a: number, b: number, end: boolean) => {
    const r = rowOf(a);
    const x = between(colOf(a), colOf(b));
    hold(-1);
    if (!end) return setAim({ row: r, at: x });
    setAim(null);
    set(r, x);
  };
  const key = (k: string, i: number) => {
    if (k === 'Backspace' || k === 'Delete') {
      hold(-1);
      set(rowOf(i), null);
      return true;
    }
    if (k === 'Escape' && anchor >= 0) {
      hold(-1);
      return true;
    }
    return false;
  };

  const cell = (i: number): Cell => {
    const r = rowOf(i);
    const c = colOf(i);
    const x = strips[r];
    const on = !!x && c >= x.from && c <= x.to;
    const wrong = sheet.isWrong(r * size) && !(live && aim?.row === r);
    const bad = (wrong || off(r)) && !result;
    const where = `Row ${r + 1}, column ${c + 1}, ${nums[i]}`;
    const join = on ? `strip${c > x.from ? ' strip-l' : ''}${c < x.to ? ' strip-r' : ''}` : '';
    return {
      label: `${where}${on ? ', kept' : ''}${on && wrong ? ', wrong' : ''}`,
      content: <span>{nums[i]}</span>,
      className: join || undefined,
      tone: !on ? undefined : bad ? 'bad' : i === anchor ? 'hold' : 'accent',
      dim: !!x && !on && !pending(r),
      won: !!result && on,
    };
  };

  const clue = (kind: string, k: number, want: number, got: number, bad: boolean): Clue => ({
    content: want,
    note: got && got !== want ? got : '\u00a0',
    tone: bad ? 'bad' : got === want ? 'good' : undefined,
    label: `${kind} ${k + 1} totals ${want}, has ${got}`,
  });

  let status = 'Drag or tap one strip of numbers in each row so every total adds up.';
  const miss = s.rows.findIndex((_, r) => off(r));
  const over = s.cols.findIndex((n, c) => down[c] > n);
  if (anchor >= 0) status = 'Tap the other end of the strip, or the same number to keep just one.';
  else if (live && aim) status = `This strip adds up to ${sums[aim.row]} of ${s.rows[aim.row]}.`;
  else if (miss >= 0)
    status = `That strip adds up to ${sums[miss]}, and its row needs ${s.rows[miss]}.`;
  else if (over >= 0) status = `Column ${over + 1} is over its total.`;
  else if (done === size) status = 'Some column totals are off. Try other strips.';
  else if (done) status = 'Small numbers show totals so far. Tap a strip to remove it.';

  return (
    <Board accent="sea" width={540} className="sumstrip">
      <SheetHeader sheet={sheet} label="Strips" value={done} max={size} />
      <Grid
        columns={size}
        label="Number grid"
        look="tiles"
        gap={6}
        maxCell={Math.round(420 / size)}
        motion={false}
        cell={cell}
        clues={{
          top: s.cols.map((n, c) =>
            clue(
              'Column',
              c,
              n,
              down[c],
              down[c] > n || (done === size && down[c] !== n && anchor < 0 && !aim),
            ),
          ),
          right: s.rows.map((n, r) => clue('Row', r, n, sums[r], off(r))),
        }}
        {...(live
          ? {
              onCell: press,
              onDrag: drag,
              onKey: key,
              onAlt: (i: number) => {
                hold(-1);
                set(rowOf(i), null);
              },
            }
          : {})}
      />
      <SheetControls sheet={sheet} status={status} />
    </Board>
  );
}
