import { defineMini, type MiniTap, type Move, miniGrid, miniSheet, type Sheet } from 'zolvery';
import { code, type Field, span, total } from './strips';

export default defineMini<Field & Sheet>({
  settings: { level: 'easy' },
  accent: 'sea',
  things: {
    kept: 'kept',
    keep: { icon: 'keep', aliases: ['select', 'take', 'choose'] },
    drop: { icon: 'undo', aliases: ['clear', 'erase', 'delete'] },
  },
  view(s, { result, room }) {
    const { size, nums, cells } = s;
    const strips = s.rows.map((_, r) => (cells[r * size] ? span(size, cells[r * size]) : null));
    const kept = (r: number, c: number) => {
      const x = strips[r];
      return !!x && c >= x.from && c <= x.to;
    };
    const sums = strips.map((x, r) => (x ? total(s, r, x.from, x.to) : 0));
    const down = s.cols.map((_, c) =>
      strips.reduce((k, _, r) => k + (kept(r, c) ? nums[r * size + c] : 0), 0),
    );
    const done = strips.filter(Boolean).length;
    const wrong = new Set(s.wrong);
    const off = (r: number) => !!strips[r] && (sums[r] !== s.rows[r] || wrong.has(r * size));

    // Each row keeps its strip in its first cell.
    const fill = (r: number, v: number): Move =>
      (miniSheet(s, { most: 49, open: (i) => i === r * size, next: () => v }).moves[0] as MiniTap)
        .move!;

    const moves: MiniTap[] = [];
    for (let r = 0; r < size && !result; r++) {
      const at = (c: number) => r * size + c;
      if (strips[r]) {
        const move = fill(r, 0);
        for (let c = 0; c < size; c++)
          if (kept(r, c))
            moves.push({
              to: at(c),
              move,
              a11y: { label: `Remove the strip in row ${r + 1}`, thing: 'drop', value: sums[r] },
            });
      }
      const ask = `Tap the other end. Row ${r + 1} needs ${s.rows[r]}`;
      const listOf = (a: number, b: number) => nums.slice(at(a), at(b) + 1).join(' + ');
      const often = new Map<string, number>();
      for (let a = 0; a < size; a++)
        for (let b = a; b < size; b++) often.set(listOf(a, b), (often.get(listOf(a, b)) ?? 0) + 1);
      for (let a = 0; a < size; a++)
        for (let b = a; b < size; b++) {
          const v = code(size, a, b);
          const move = fill(r, v);
          const sum = total(s, r, a, b);
          const list = listOf(a, b);
          const where = a === b ? `column ${a + 1}` : `columns ${a + 1}–${b + 1}`;
          // Columns are named only when the numbers alone could mean two strips.
          const alone = often.get(list) === 1 && list.length <= 15;
          const a11y = {
            label: alone ? `Keep ${list} in row ${r + 1}` : `Keep ${where} of row ${r + 1}`,
            thing: 'keep',
            value: sum,
            aliases: [
              `keep row ${r + 1} ${a === b ? `column ${a + 1}` : `columns ${a + 1} to ${b + 1}`}`,
              ...(alone || list.length > 25 ? [] : [`keep ${list} in row ${r + 1}`]),
            ],
            about: [
              alone ? where : `${a === b ? 'number' : 'numbers'} ${list}`,
              sum === s.rows[r]
                ? `adds up to ${sum}, as the row needs`
                : `adds up to ${sum}, row needs ${s.rows[r]}`,
              !!strips[r] && 'replaces the strip there',
            ],
          };
          const ways = (
            a === b
              ? [[a, b]]
              : [
                  [a, b],
                  [b, a],
                ]
          ).filter(([from]) => !kept(r, from));
          ways.forEach(([from, to], k) => {
            moves.push({ from: at(from), to: at(to), move, ask, a11y: k ? undefined : a11y });
          });
        }
    }

    const board = miniGrid(
      size,
      size,
      (i, r, c) => {
        const on = kept(r, c);
        return {
          text: String(nums[i]),
          tint: on ? 'accent' : undefined,
          faint: !!strips[r] && !on,
          alert: on && !result && off(r),
          a11y: {
            thing: on ? 'kept' : undefined,
            about: [
              on && !result && off(r) && 'this strip is off',
              `row needs ${s.rows[r]}${strips[r] && !result ? `, has ${sums[r]}` : ''}`,
              `column needs ${s.cols[c]}${result ? '' : `, has ${down[c]}`}`,
            ],
          },
        };
      },
      {
        clues: {
          top: s.cols.map((n, c) =>
            result || room === 'watch' || size > 5 ? String(n) : `${down[c]}/${n}`,
          ),
          right: s.rows.map(String),
        },
      },
    );

    const miss = s.rows.findIndex((_, r) => off(r));
    const over = s.cols.findIndex((n, c) => down[c] > n);
    return {
      score: `${done}/${size}`,
      prompt: result
        ? ''
        : miss >= 0
          ? sums[miss] === s.rows[miss]
            ? `The strip in row ${miss + 1} is wrong`
            : `Row ${miss + 1} adds up to ${sums[miss]}, needs ${s.rows[miss]}`
          : over >= 0
            ? `Column ${over + 1} is over its total`
            : done === size
              ? 'Some column totals are off'
              : done
                ? 'Tap a strip to remove it'
                : 'Tap both ends of one strip per row',
      a11y: {
        label: result ? 'Every total adds up' : `${done} of ${size} strips kept`,
        about: result
          ? []
          : [
              'keep one unbroken strip of numbers in each row',
              `row totals: ${s.rows.join(', ')}`,
              `column totals: ${s.cols.join(', ')}`,
              done > 0 && `columns so far: ${down.join(', ')}`,
            ],
      },
      parts: [{ ...board, a11y: `${size} by ${size} number grid` }],
      moves,
      puzzle: miniSheet(s, { most: 49, open: () => false, unit: { one: 'strip', many: 'strips' } })
        .puzzle,
    };
  },
});
