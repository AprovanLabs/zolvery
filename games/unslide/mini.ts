import { defineMini, type MiniCell, type MiniMove, type Move, miniGrid, type Steps } from 'zolvery';
import { bare, options, type Pond, type Pull, places, shapeOf } from './ice';

const edit = (keep: number, ...more: Pull[]): Move => ['step', [[keep, more]]];
const squares = (n: number) => `${n} ${n === 1 ? 'square' : 'squares'}`;

export default defineMini<Pond & Steps<Pull>>({
  accent: 'sky',
  art: {
    rock: [
      { d: 'M14 78C10 60 22 40 36 30C48 20 66 24 76 38C88 52 92 68 86 78Z' },
      { d: 'M40 40C34 46 30 52 28 60', paint: 'detail', stroke: 6 },
    ],
  },
  things: {
    rock: { label: 'rock', about: ['stops sliding stones'], aliases: ['boulder'] },
    ring: {
      label: 'start ring',
      about: ['some stone started here'],
      aliases: ['ring', 'mark', 'circle', 'starting square'],
    },
    track: 'ice a stone slid over',
    pull: { aliases: ['rewind', 'unslide', 'slide back', 'pull back'] },
    hint: { about: ['rewinds one stone for you'], icon: 'choose' },
    reset: { about: ['puts every stone back where it stopped'], aliases: ['reset'], icon: 'undo' },
  },
  view(s, { result }) {
    const g = shapeOf(s.size);
    const at = places(s);
    const n = s.steps.length;
    const all = s.stops.length;
    const open = result ? [] : options(s);
    const missing = bare(s);
    const short = !result && missing.length > all - n;
    const stuck = !result && n < all && !open.length;
    const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const track = new Set(s.steps.flatMap(([k, to]) => g.line(s.stops[k], to) ?? []));
    const order = (k: number) => s.steps.findIndex(([j]) => j === k);

    const cell = (i: number): MiniCell | null => {
      if (s.rocks.includes(i))
        return { piece: { art: 'rock', tone: 'dark', a11y: { label: 'rock' } } };
      const k = at.indexOf(i);
      const mark = s.marks.includes(i);
      const tint = track.has(i) ? ('accent' as const) : undefined;
      if (k >= 0) {
        const back = order(k) >= 0;
        const free = open.some(([j]) => j === k);
        return {
          tint,
          won: !!result,
          piece: {
            label: String(s.far[k]),
            ...(back ? {} : free ? { seat: 0 } : { tone: 'dark' as const }),
            a11y: {
              label: `stone ${s.far[k]}`,
              value: s.far[k],
              about: [
                back ? 'back at its start' : `slid ${squares(s.far[k])}`,
                !back && !free && "can't go back yet",
                mark && 'on a start ring',
              ],
            },
          },
        };
      }
      if (mark)
        return {
          tint,
          alert: short,
          piece: { mark: 'ring', a11y: { thing: 'ring' } },
        };
      return tint ? { tint, a11y: { thing: 'track' } } : null;
    };

    const moves: MiniMove[] = open.map(([k, to]) => {
      const from = at[k];
      const dr = Math.sign(g.row(to) - g.row(from));
      const dc = Math.sign(g.col(to) - g.col(from));
      const way = dr < 0 ? 'up' : dr > 0 ? 'down' : dc < 0 ? 'left' : 'right';
      const wall = g.step(from, [-dr, -dc]);
      const stop = wall < 0 ? 'the edge' : s.rocks.includes(wall) ? 'a rock' : 'another stone';
      return {
        from,
        to,
        move: edit(n, [k, to]),
        ask: `It slid ${squares(s.far[k])}. Where from?`,
        a11y: {
          label: `Pull stone ${s.far[k]} at ${where(from)} ${way}`,
          thing: 'pull',
          icon: way,
          about: [`away from ${stop}`],
        },
      };
    });
    s.steps.forEach(([k, to], i) => {
      moves.push({
        to,
        move: edit(i),
        a11y: {
          label: `Put stone ${s.far[k]} back at ${where(to)}`,
          icon: 'undo',
          about: [
            i < n - 1 && `also undoes ${n - 1 - i} later ${n - 1 - i === 1 ? 'move' : 'moves'}`,
          ],
        },
      });
    });
    if (n) {
      moves.push({ to: 'choices:undo', move: edit(n - 1), a11y: 'Undo the last move' });
      moves.push({
        to: 'choices:reset',
        move: edit(0),
        a11y: { label: 'Start over', thing: 'reset' },
      });
    }
    moves.push({
      to: 'choices:hint',
      move: ['hint'],
      a11y: { label: 'Get a hint', thing: 'hint' },
    });

    const trouble = short
      ? n === all
        ? 'Each ring needs a stone. Undo a move'
        : 'Too few stones for the rings. Undo'
      : stuck
        ? 'No stone can go back. Undo a move'
        : '';
    return {
      score: `${n}/${all}`,
      prompt: result ? 'Every stone is back' : trouble || 'Pull each stone back where it began',
      a11y: {
        label: `${n} of ${all} stones rewound${missing.length ? `. ${missing.length} start ${missing.length === 1 ? 'ring' : 'rings'} still empty` : ''}`,
        about: [
          'pull each stone back the number of squares on it',
          'pull away from the edge, rock, or stone that stopped it',
        ],
      },
      parts: [
        { a11y: 'Frozen pond', ...miniGrid(s.size, s.size, cell, { look: 'framed' }) },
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
      moves,
    };
  },
});
