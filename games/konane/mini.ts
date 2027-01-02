import { defineMini, type MiniTap, miniGrid } from 'zolvery';
import { count, hop, jumps, liftable, route, type State } from './board';

const stones = (n: number) => `${n} stone${n === 1 ? '' : 's'}`;
const row = (i: number) => Math.floor(i / 8) + 1;
const col = (i: number) => (i % 8) + 1;
const at = (i: number) => `row ${row(i)}, column ${col(i)}`;
/** Directions each seat can jump in, as the full game counts them. */
const open = (board: number[], seat: number) =>
  jumps(board, seat).filter((m) => route(m).length === 2).length;
const ways = (n: number) => `${n} jump${n === 1 ? '' : 's'}`;

export default defineMini<State>({
  order: 11,
  lines: 0,
  things: {
    stone: { label: 'stone', aliases: ['piece'] },
    lift: {
      icon: 'discard',
      aliases: ['remove', 'take off', 'pick up'],
      about: ['opens the board'],
    },
    jump: { icon: 'attack', aliases: ['capture', 'hop', 'take'] },
  },
  view(s, { me, myTurn, result }) {
    const { board, turn, opened, last } = s;
    const lifting = opened.length < 2;
    const live = myTurn && !result;
    const lifts = live && lifting ? liftable(s) : [];
    const all = live && !lifting ? jumps(board, me) : [];
    const ready = new Set(all.map((m) => m.from));
    const trail = last ? [last.from, ...route(last)] : opened.slice(-1);

    const moves: MiniTap[] = lifting
      ? lifts.map((i) => ({
          to: i,
          move: ['lift', i],
          a11y: {
            label: `Lift the stone at ${at(i)}`,
            thing: 'lift',
            about: [
              !opened.length &&
                (row(i) === 1 || row(i) === 8 ? 'corner opening' : 'center opening'),
            ],
          },
        }))
      : all.map((m) => {
          const after = board.slice();
          const n = hop(after, m).length;
          const left = open(after, 1 - me);
          return {
            from: m.from,
            to: m.to,
            move: ['jump', { from: m.from, to: m.to }],
            ask: 'Choose where to land',
            a11y: {
              label: `Jump from ${at(m.from)} to ${at(m.to)}`,
              thing: 'jump',
              value: n,
              about: [
                `captures ${stones(n)}`,
                n > 1 && (n === 2 ? 'double jump' : 'triple jump'),
                left ? `leaves {${1 - me}} ${ways(left)}` : 'wins the game',
              ],
            },
          };
        });

    const mover = s.over ? turn : 1 - turn;
    const news = last
      ? `{${mover}} captured ${stones(last.taken.length)}`
      : opened.length
        ? `{${1 - turn}} lifted a stone at ${at(opened[opened.length - 1])}`
        : '';
    const left = [open(board, 0), open(board, 1)];
    return {
      ...(lifting ? {} : { scores: left, unit: 'jumps open' }),
      prompt: result
        ? s.over
          ? 'No jumps left'
          : ''
        : !live
          ? ''
          : opened.length === 0
            ? 'Lift a stone'
            : lifting
              ? 'Lift beside the gap'
              : 'Choose a stone',
      a11y: {
        label: lifting
          ? 'Opening the board by lifting stones'
          : `{${me}} {${me}:have|has} ${stones(count(board, me))}, {${1 - me}} {${1 - me}:have|has} ${count(board, 1 - me)}`,
        about: [news],
      },
      parts: [
        {
          a11y: 'Board',
          ...miniGrid(
            8,
            8,
            (i) => ({
              piece: board[i] ? { seat: board[i] - 1, a11y: { thing: 'stone' } } : undefined,
              tint: ready.has(i) || lifts.includes(i) ? 'hold' : undefined,
              last: trail.includes(i),
              a11y: ready.has(i)
                ? { about: ['can jump'] }
                : lifts.includes(i)
                  ? { about: ['can be lifted'] }
                  : undefined,
            }),
            { look: 'framed', marks: lifting },
          ),
        },
      ],
      moves,
    };
  },
});
