import { defineMini, type MiniTap, miniGrid } from 'zolvery';
import { bit, boxOf, clashes, digit, type Level, peers, type Sheet, shape } from './sudoku';

type Seen = Sheet & { level: Level | null; given: string; hints: number };

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const BOXES = shape.cells.map(boxOf);
/** How Sudoku's `fill` writes each value. */
const FILLS = [0, ...DIGITS].map((d) => [d, 0]);
const COST = "takes this solve off today's leaderboard";

export default defineMini<Seen>({
  settings: { level: 'easy' },
  accent: 'sky',
  lines: 0,
  watch: false,
  things: {
    put: { icon: 'number', caution: false },
    erase: { icon: 'discard', caution: false },
    reveal: { icon: 'choose' },
  },
  view(s, { result, daily }) {
    const { grid, given } = s;
    const clash = clashes(grid);
    const wrong = new Set(s.wrong);
    const open = shape.cells.filter((i) => given[i] === '0');
    const empty = open.filter((i) => grid[i] === '0');
    const filled = open.length - empty.length;
    const spot = (i: number) => `row ${shape.row(i) + 1}, column ${shape.col(i) + 1}`;
    const costly = daily && s.hints === 0;
    const cost = costly ? COST : 'counts as a hint';

    const moves: MiniTap[] = [];
    if (!result) {
      moves.push({
        to: 'menu',
        label: costly ? 'Reveal and leave the leaderboard' : 'Reveal',
        mark: 'star',
        move: ['reveal', s.wrong[0] ?? empty[0] ?? open[0]],
        a11y: {
          label: 'Reveal a number',
          thing: 'reveal',
          about: ['fills in or fixes one number', cost],
          caution: costly
            ? "Revealing a number takes this solve off today's leaderboard"
            : undefined,
          aliases: ['reveal', 'hint', 'clue'],
        },
      });

      // A view holds 600 moves, and uploaded puzzles may leave more cells open than ours.
      const noted = empty.filter((i) => s.notes[i]).length;
      let spare = 598 - empty.length * 9 - filled - noted;
      const roomy = spare >= 0;
      // A slip in a cell's menu shouldn't cost a place on the leaderboard.
      const each = !costly && spare >= open.length;
      if (each) spare -= open.length;
      const swap = spare >= filled * 8;
      const fits = (i: number, d: number) =>
        !shape.cells.some((j) => peers(i, j) && digit(grid, j) === d);

      for (const i of open) {
        const v = digit(grid, i);
        const ask = `Row ${shape.row(i) + 1}, col ${shape.col(i) + 1}${v ? `: ${v}` : ''}`;
        if (!v || swap)
          for (const d of DIGITS) {
            if (d === v || (!roomy && !fits(i, d))) continue;
            moves.push({
              to: i,
              label: String(d),
              ask,
              confirm: !roomy || undefined,
              move: ['fill', [[i, d, 0]]],
              a11y: { label: `Put ${d} in ${spot(i)}`, thing: 'put' },
            });
          }
        if (v || s.notes[i])
          moves.push({
            to: i,
            label: 'Erase',
            ask,
            confirm: true,
            move: ['fill', [[i, 0, 0]]],
            a11y: { label: `Clear ${v || 'notes'} from ${spot(i)}`, thing: 'erase' },
          });
        if (each)
          moves.push({
            to: i,
            label: 'Reveal',
            ask,
            move: ['reveal', i],
            a11y: { label: `Reveal ${spot(i)}`, thing: 'reveal', about: [cost] },
          });
      }
    }

    return {
      score: `${filled}/${open.length}`,
      prompt: result
        ? ''
        : wrong.size
          ? `${wrong.size} wrong`
          : clash.includes(true)
            ? 'A number repeats'
            : !empty.length
              ? 'Something is off'
              : '',
      a11y: {
        label: result ? 'Every number is right' : `${filled} of ${open.length} numbers filled in`,
        about: result ? [] : ['fill the grid so every row, column, and 3 by 3 box holds 1 to 9'],
      },
      parts: [
        {
          ...miniGrid(
            9,
            9,
            (i) => {
              const v = digit(grid, i);
              const mine = given[i] === '0';
              const bad = !result && (wrong.has(i) || clash[i]);
              const marks = v ? [] : DIGITS.filter((d) => s.notes[i] & bit(d));
              return {
                text: v ? String(v) : marks.length ? marks.slice(0, 6).join('') : undefined,
                faint: !v && marks.length > 0,
                tint: result
                  ? mine
                    ? 'good'
                    : undefined
                  : bad
                    ? 'bad'
                    : mine && v
                      ? 'accent'
                      : undefined,
                a11y: {
                  label: `Row ${spot(i).slice(4)}, ${v || (marks.length ? `notes ${marks.join(' ')}` : 'empty')}`,
                  about: v
                    ? [
                        mine ? 'filled in' : 'fixed',
                        !result && (wrong.has(i) ? 'wrong' : clash[i] && 'repeated'),
                      ]
                    : undefined,
                },
              };
            },
            { look: 'framed', regions: BOXES },
          ),
          a11y: 'Sudoku grid',
        },
      ],
      moves,
      puzzle: {
        cells: shape.cells.map((i) => digit(grid, i)),
        fixed: shape.cells.filter((i) => given[i] !== '0'),
        fills: FILLS,
        wrong: wrong.size,
        hints: s.hints,
        unit: { one: 'number', many: 'numbers' },
        without: ['clear', 'hint'],
        says: {
          undo: { caution: false },
          check: { about: ['marks wrong numbers', 'counts as a hint'] },
        },
      },
    };
  },
});
