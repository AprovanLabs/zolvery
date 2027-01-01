import { defineMini, type MiniTap, type Move, miniGrid, miniSheet, type Sheet } from 'zolvery';
import { type Garden, MOST, options, type Plot, spotsOf, squaresOf } from './plots';

const run = (kind: string, from: number, n: number) =>
  n === 1 ? `${kind} ${from + 1}` : `${kind}s ${from + 1} to ${from + n}`;
const where = (p: Plot) => `${run('row', p.top, p.rows)}, ${run('column', p.left, p.cols)}`;

export default defineMini<Garden & Sheet>({
  settings: { level: 'easy' },
  accent: 'leaf',
  art: {
    sprout: [
      { d: 'M50 80V50', stroke: 6 },
      { d: 'M50 56C30 58 22 44 24 30C40 30 50 40 50 56Z' },
      { d: 'M50 50C52 32 64 24 78 26C78 42 66 52 50 50Z' },
    ],
  },
  things: {
    sprout: { label: 'planted square' },
    plant: { icon: 'build', aliases: ['draw', 'place', 'make a rectangle'] },
    lift: { icon: 'undo', aliases: ['clear', 'erase', 'delete'] },
  },
  view(s, { result }) {
    const { size, clues, cells } = s;
    const spots = spotsOf(s);
    const planted = spots.filter((i) => cells[i]).length;
    const wrong = new Set(s.wrong.map((i) => cells[i]));

    // One fill sets many squares at once.
    const each = (v: (i: number) => number) =>
      (miniSheet(s, { most: MOST, next: v }).moves as MiniTap[]).map(
        (m) => (m.move![1] as number[][])[0],
      );
    const clear = result ? [] : each(() => 0);
    const fill = (list: number[], v: number): Move => [
      'fill',
      list.map((i) => (v ? [clear[i][0], v] : clear[i])),
    ];

    const moves: MiniTap[] = [];
    const spare: MiniTap[] = [];
    if (!result)
      spots.forEach((at, k) => {
        const v = k + 1;
        const name = `the ${clues[at]} in row ${Math.floor(at / size) + 1}, column ${(at % size) + 1}`;
        if (cells[at]) {
          const held = cells.flatMap((x, i) => (x === cells[at] ? [i] : []));
          const move = fill(held, 0);
          // One tap on any square of a plot removes it.
          held.forEach((i, n) => {
            (n ? spare : moves).push({
              to: i,
              move,
              a11y: n ? undefined : { label: `Remove the plot around ${name}`, thing: 'lift' },
            });
          });
          return;
        }
        for (const p of options(s, at)) {
          const sq = squaresOf(size, p);
          if (sq.some((i) => cells[i])) continue;
          const move = fill(sq, v);
          const a11y = {
            label: `Plant ${clues[at]} in ${where(p)}`,
            thing: 'plant',
            value: clues[at],
            about: [`${p.cols} wide and ${p.rows} tall`, `around ${name}`],
          };
          if (sq.length === 1) {
            moves.push({ to: at, move, a11y });
            continue;
          }
          const [a, b, c, d] = [sq[0], sq[sq.length - 1], sq[p.cols - 1], sq[sq.length - p.cols]];
          const ways =
            p.rows > 1 && p.cols > 1
              ? [
                  [a, b],
                  [b, a],
                  [c, d],
                  [d, c],
                ]
              : [
                  [a, b],
                  [b, a],
                ];
          ways.forEach(([from, to], n) => {
            (n ? spare : moves).push({
              from,
              to,
              move,
              ask: 'Tap the opposite corner',
              a11y: n ? undefined : a11y,
            });
          });
        }
      });

    const board = miniGrid(
      size,
      size,
      (i) => {
        const v = cells[i];
        const off = !!v && wrong.has(v) && !result;
        if (!v && !clues[i]) return null;
        return {
          text: clues[i] ? String(clues[i]) : undefined,
          piece: clues[i] ? undefined : { art: 'sprout' },
          tint: v ? 'accent' : undefined,
          alert: off,
          a11y: {
            thing: v && !clues[i] ? 'sprout' : undefined,
            about: [
              clues[i] > 0 && (v ? 'planted' : `needs a plot of ${clues[i]}`),
              off && 'wrong',
            ],
          },
        };
      },
      { regions: cells.map((v) => v - 1) },
    );

    const stuck = !result && !moves.some((m) => m.from !== undefined || !cells[m.to as number]);
    return {
      score: `${planted}/${spots.length}`,
      prompt: result
        ? ''
        : wrong.size
          ? 'A plot is wrong. Tap it to remove it'
          : stuck
            ? 'No plot fits. Tap one to remove it'
            : planted
              ? 'Fill the field. Tap a plot to remove it'
              : 'Tap two corners of a plot around a number',
      a11y: {
        label: result
          ? 'The whole field is planted'
          : `${planted} of ${spots.length} plots planted`,
        about: result
          ? []
          : [
              'each plot is a rectangle holding one number',
              'the number is how many squares the plot covers',
              'plots must fill the whole field',
            ],
      },
      parts: [{ ...board, a11y: `${size} by ${size} field` }],
      moves: moves.concat(spare).slice(0, 600),
      puzzle: miniSheet(s, {
        most: MOST,
        open: () => false,
        unit: { one: 'plot', many: 'plots' },
        wrong: wrong.size,
      }).puzzle,
    };
  },
});
