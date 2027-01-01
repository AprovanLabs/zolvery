import { defineMini, type MiniTap, miniGrid, miniSheet, type Sheet } from 'zolvery';
import { faults, lines, type Pair } from './binary';

const WHAT = ['empty', 'circle', 'square'];

export default defineMini<Pair & Sheet>({
  settings: { level: 'easy' },
  accent: 'sea',
  art: {
    circle: [{ circle: [50, 50, 32] }],
    square: [{ rect: [20, 20, 60, 60, 8], paint: 'detail' }],
  },
  things: {
    circle: { label: 'circle', aliases: ['round', 'dot'] },
    square: { label: 'square', aliases: ['box'] },
  },
  view(s, { result }) {
    const { size, cells, given } = s;
    const { bad, why } = faults(size, cells);
    const wrong = new Set(s.wrong);
    const filled = cells.filter(Boolean).length;
    const all = lines(size);
    const count = (k: number, v: number) => all[k].filter((i) => cells[i] === v).length;
    const tally = (k: number) => {
      const [a, b] = [count(k, 1), count(k, 2)];
      return `${k < size ? 'row' : 'column'} has ${a} ${a === 1 ? 'circle' : 'circles'} and ${b} ${b === 1 ? 'square' : 'squares'}`;
    };

    const sheet = miniSheet(s, {
      most: 2,
      cols: size,
      tools: [
        { value: 1, label: 'Circle', does: 'Put a circle in' },
        { value: 2, label: 'Square', does: 'Put a square in' },
      ],
    });
    const tools = sheet.parts.map((p) =>
      'choices' in p
        ? {
            ...p,
            choices: {
              ...p.choices,
              items: p.choices.items?.map((c, k) => ({ ...c, art: WHAT[k + 1] })),
            },
          }
        : p,
    );
    const moves = (sheet.moves as MiniTap[]).map((m) => {
      const i = m.to as number;
      const v = (m.move![1] as number[][])[0][1];
      return {
        ...m,
        a11y: {
          ...(m.a11y as object),
          thing: WHAT[v || cells[i]],
          about: [v > 0 && cells[i] > 0 && `replaces a ${WHAT[cells[i]]}`],
        },
      };
    });

    const board = miniGrid(
      size,
      size,
      (i, r, c) => {
        const v = cells[i];
        const fixed = !!given[i];
        const off = !result && (bad.has(i) || wrong.has(i));
        const about = [
          fixed && 'fixed',
          off && (wrong.has(i) ? 'wrong' : 'breaks a rule'),
          !result && tally(r),
          !result && tally(size + c),
        ];
        return {
          piece: v ? { art: WHAT[v], tone: v === 1 ? ('hold' as const) : undefined } : undefined,
          tint: fixed ? ('accent' as const) : undefined,
          alert: off,
          a11y: { about },
        };
      },
      { look: 'framed' },
    );
    return {
      score: `${filled}/${cells.length}`,
      prompt: result
        ? ''
        : why.replace(/\.$/, '') ||
          (filled === cells.length
            ? 'Something is off'
            : `${size / 2} of each per line, never 3 together`),
      a11y: {
        label: result
          ? `The ${size} by ${size} grid is solved`
          : `${filled} of ${cells.length} cells filled`,
        about: result
          ? []
          : [
              `${size / 2} circles and ${size / 2} squares in every row and column`,
              'never more than two alike together',
              'no two rows match, and no two columns match',
            ],
      },
      parts: [{ ...board, a11y: `${size} by ${size} grid` }, ...(result ? [] : tools)],
      moves,
      puzzle: sheet.puzzle,
    };
  },
});
