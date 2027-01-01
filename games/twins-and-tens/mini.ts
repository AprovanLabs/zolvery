import { defineMini, type MiniMove, type Move, miniGrid, type Steps } from 'zolvery';
import { after, moves, type Pair, type Puzzle } from './pairs';

const edit = (keep: number, ...more: Pair[]): Move => ['step', [[keep, more]]];

export default defineMini<Puzzle & Steps<Pair>>({
  accent: 'rose',
  things: {
    twins: {
      about: ['twins, two equal numbers'],
      aliases: ['twins', 'matching pair'],
      icon: 'score',
    },
    tens: { about: ['adds up to 10'], aliases: ['make ten', 'ten pair'], icon: 'score' },
    cleared: { label: 'cleared', about: ['pairs can reach across it'] },
    hint: {
      about: ['clears one pair for you'],
      aliases: ['show me a pair'],
      icon: 'choose',
    },
    reset: { about: ['puts every number back'], aliases: ['reset', 'restart'], icon: 'undo' },
  },
  view(s, { result }) {
    const board = after(s, s.steps);
    const n = s.steps.length;
    const total = s.nums.length / 2;
    const open = moves(s, board);
    const last = s.steps[n - 1];
    const at = (i: number) => `row ${Math.floor(i / s.cols) + 1}, column ${(i % s.cols) + 1}`;
    const ask = (v: number) =>
      `Pick ${v === 5 ? 'another 5' : `${v} or ${10 - v}`} in a clear line`;
    const taps: MiniMove[] = [];
    for (const p of open) {
      const [a, b] = p;
      const [x, y] = [board[a], board[b]];
      const gap =
        Math.max(
          Math.abs(Math.floor(a / s.cols) - Math.floor(b / s.cols)),
          Math.abs((a % s.cols) - (b % s.cols)),
        ) - 1;
      const [ra, ca, rb, cb] = [a, b].flatMap((i) => [
        Math.floor(i / s.cols) + 1,
        (i % s.cols) + 1,
      ]);
      const span =
        ra === rb
          ? `row ${ra}, columns ${ca} and ${cb}`
          : ca === cb
            ? `column ${ca}, rows ${ra} and ${rb}`
            : `row ${ra} col ${ca} to row ${rb} col ${cb}`;
      const a11y = {
        label: `Pair ${x} and ${y}, ${span}`,
        thing: x === y ? 'twins' : 'tens',
        about: [
          `${x} at ${at(a)} with ${y} at ${at(b)}`,
          gap > 0 && `reaches across ${gap} cleared ${gap === 1 ? 'space' : 'spaces'}`,
        ],
      };
      const unmarked = s.level !== 'easy';
      taps.push({ from: a, to: b, move: edit(n, p), ask: ask(x), unmarked, a11y });
      taps.push({ from: b, to: a, move: edit(n, p), ask: ask(y), unmarked, a11y });
    }
    if (n) taps.push({ to: 'choices:undo', move: edit(n - 1), a11y: 'Undo the last pair' });
    if (n)
      taps.push({
        to: 'choices:reset',
        move: edit(0),
        a11y: { label: 'Start over', thing: 'reset' },
      });
    taps.push({ to: 'choices:hint', move: ['hint'], a11y: { label: 'Get a hint', thing: 'hint' } });
    const stuck = !result && !open.length;
    return {
      score: `${n}/${total}`,
      prompt: result
        ? 'All clear'
        : stuck
          ? 'No pairs left. Undo and try again'
          : 'Pair equal numbers or two that make 10',
      a11y: {
        label: `${n} of ${total} pairs cleared. ${total * 2 - n * 2} numbers left`,
        about: [
          stuck && 'no pairs are left',
          'pair equal numbers or two that add up to 10',
          'pairs need a clear straight line, across, down, or diagonally',
        ],
      },
      parts: [
        {
          a11y: 'Number grid',
          ...miniGrid(s.rows, s.cols, (i) =>
            board[i]
              ? { text: String(board[i]) }
              : {
                  tint: 'quiet',
                  last: !result && last?.includes(i),

                  a11y: { thing: 'cleared' },
                },
          ),
        },
        ...(result
          ? []
          : [
              {
                a11y: 'Controls',
                choices: {
                  look: 'chips' as const,
                  cols: 3,
                  items: [
                    { id: 'undo', label: 'Undo' },
                    { id: 'reset', label: 'Restart' },
                    { id: 'hint', label: 'Hint' },
                  ],
                },
              },
            ]),
      ],
      moves: taps,
    };
  },
});
