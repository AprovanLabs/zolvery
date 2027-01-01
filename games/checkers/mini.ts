import { defineMini, type MiniTap, miniGrid } from 'zolvery';
import {
  advance,
  count,
  crowns,
  G,
  isKing,
  legalMoves,
  owner,
  type Play,
  QUIET_LIMIT,
  SQUARES,
  type State,
} from './board';

const kind = (p: number) => (isKing(p) ? 'king' : 'piece');
const pieces = (n: number) => `${n} piece${n === 1 ? '' : 's'}`;
const end = (m: Play) => m.path[m.path.length - 1];

export default defineMini<State>({
  order: 9,
  scored: true,
  lines: 0,
  things: {
    man: { label: 'piece', aliases: ['checker', 'man'], value: 1 },
    king: { aliases: ['crowned piece', 'crowned'], value: 2 },
    jump: { icon: 'attack', aliases: ['capture', 'take', 'hop'] },
  },
  view(s, { me, myTurn, result }) {
    const { board, last } = s;
    const flip = me === 1;
    const seen = (i: number) => (flip ? 63 - i : i);
    const row = (i: number) => Math.floor(seen(i) / 8) + 1;
    const col = (i: number) => (seen(i) % 8) + 1;
    const at = (i: number) => G.name(i);
    const way = (a: number, b: number) =>
      `${row(b) < row(a) ? 'up' : 'down'} ${col(b) < col(a) ? 'left' : 'right'}`;

    const legal = myTurn && !result ? legalMoves(board.slice(), me) : [];
    const jumping = legal.length > 0 && legal[0].taken.length > 0;
    const ready = new Set(jumping ? legal.map((m) => m.path[0]) : []);

    const moves = legal.map((m): MiniTap => {
      const from = m.path[0];
      const to = end(m);
      const p = board[from];
      const n = m.taken.length;
      const rivals = legal.filter((o) => o.path[0] === from && end(o) === to);
      const shared = rivals.length > 1;
      // Where two routes part, name the first turn that tells them apart.
      let k = 1;
      while (shared && k < m.path.length - 1 && rivals.every((o) => o.path[k] === m.path[k])) k++;
      const via = shared ? way(m.path[k - 1], m.path[k]) : '';
      const clash = shared && rivals.some((o) => o !== m && o.path[k] === m.path[k]);
      const nth = rivals.indexOf(m) + 1;
      const route = clash ? `route ${nth}` : `via ${via}`;

      const next: State = { ...s, board: board.slice(), seen: s.seen.slice() };
      advance(next, m);
      const kings = m.taken.filter((i) => isKing(board[i])).length;
      const what = `${kind(p)} from ${at(from)} to ${at(to)}`;
      return {
        from,
        to,
        move: ['move', m.path],
        label: shared ? `Take ${n}, ${route}` : undefined,
        ask: jumping ? 'Choose where to land' : undefined,
        a11y: {
          label: n ? `Jump ${what}${shared ? `, ${route}` : ''}` : `Move ${what}`,
          thing: n ? 'jump' : undefined,
          aliases: shared ? undefined : [`${at(from)} to ${at(to)}`, `${at(from)} ${at(to)}`],
          value: n || undefined,
          about: [
            n > 0 &&
              `captures ${pieces(n)}${kings ? `, ${kings} king${kings > 1 ? 's' : ''}` : ''}`,
            n > 1 && (n === 2 ? 'double jump' : n === 3 ? 'triple jump' : `${n} jumps in a row`),
            to === from && 'ends where it started',
            crowns(p, to) && 'becomes a king',
            next.over === 'win' ? 'wins the game' : next.over && 'ends in a draw',
          ],
        },
      };
    });

    const kingsOf = (seat: number) =>
      SQUARES.filter((i) => owner(board[i]) === seat && isKing(board[i])).length;
    const side = (seat: number) => {
      const k = kingsOf(seat);
      return `{${seat}} {${seat}:have|has} ${pieces(count(board, seat))}${k ? `, ${k} crowned` : ''}`;
    };
    const mover = s.over === 'win' ? s.turn : 1 - s.turn;
    const leapt =
      last.length > 1 && Math.abs(Math.floor(last[0] / 8) - Math.floor(last[1] / 8)) === 2;
    const news = last.length
      ? leapt
        ? `{${mover}} captured ${pieces(last.length - 1)}`
        : `{${mover}} moved to ${at(last[last.length - 1])}`
      : '';
    const quiet = QUIET_LIMIT - s.quiet;

    return {
      prompt: result
        ? s.over === 'win'
          ? count(board, 1 - s.turn)
            ? 'No moves left'
            : 'All captured'
          : ''
        : jumping
          ? 'You must jump'
          : quiet <= 20
            ? `Draw in ${quiet}`
            : '',
      a11y: {
        label: kingsOf(0) + kingsOf(1) ? `${side(me)}. ${side(1 - me)}` : 'No kings yet',
        about: [news, !result && quiet <= 20 && `draw after ${quiet} more moves without progress`],
      },
      parts: [
        {
          a11y: 'Board',
          ...miniGrid(
            8,
            8,
            (i) => {
              if (!G.dark(i)) return null;
              const p = board[i];
              return {
                piece: p
                  ? {
                      seat: owner(p),
                      crowned: isKing(p) || undefined,
                      a11y: { thing: isKing(p) ? 'king' : 'man' },
                    }
                  : undefined,
                tint: ready.has(i) ? 'hold' : undefined,
                last: last.includes(i),
                a11y: p
                  ? {
                      label: `{${owner(p)}'s} ${kind(p)} at ${at(i)}`,
                      about: [ready.has(i) && 'can capture'],
                    }
                  : { label: at(i) },
              };
            },
            { look: 'checkered', flip },
          ),
        },
      ],
      moves,
    };
  },
});
