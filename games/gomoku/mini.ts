import { defineMini, MINI_INPUT, type MiniMove, miniGrid, miniPut } from 'zolvery';
import { BLACK, mover, OPENING, type State, seatOf, stone, WHITE } from './board';

const named = (color: number) => (color === BLACK ? 'black' : 'white');

export default defineMini<State>({
  voiceOnly: true,
  things: { black: 'black stone', white: 'white stone' },
  view(s, { myTurn, result, watching }) {
    const { size, board, swap } = s;
    const live = myTurn && !result && !watching;
    const color = named(stone(s));
    const play = miniPut({
      rows: size,
      cols: size,
      names: 'squares',
      live: live && swap !== 'pick',
      move: ['place', MINI_INPUT],
      open: (i) => !board[i],
      label: 'Place a stone',
      does: `Place ${swap === 'set' ? `a ${color}` : 'a'} stone on`,
      words: ['stone', 'stones', 'point', 'intersection'],
      cant: 'That point is taken',
    });
    const moves: MiniMove[] = [...play.moves];
    if (live && swap === 'pick')
      for (const c of [BLACK, WHITE])
        moves.push({
          to: `choices:${named(c)}`,
          move: ['take', c],
          a11y: {
            label: `Play ${named(c)}`,
            icon: 'choose',
            aliases: [named(c), `take ${named(c)}`, `choose ${named(c)}`, `${named(c)} stones`],
            about: [c === WHITE ? 'you move next' : 'white moves next'],
          },
        });
    const prompt = result
      ? ''
      : swap === 'pick'
        ? live
          ? 'Choose a color. White moves next'
          : `{${mover(s)}} {${mover(s)}:are|is} choosing a color`
        : swap === 'set'
          ? `Place ${color} stone ${s.moves + 1} of ${OPENING} for the opening`
          : live
            ? `Place a ${color} stone`
            : '';
    return {
      prompt,
      a11y: {
        label: `${size} by ${size} board, ${s.moves} stones placed`,
        about: [
          'five in a row wins',
          s.last >= 0 && `last move: ${named(board[s.last])} on ${play.name(s.last).toLowerCase()}`,
        ],
      },
      parts: [
        {
          a11y: 'Board',
          ...miniGrid(size, size, (i) => ({
            a11y: `${play.name(i).toLowerCase()}, ${board[i] ? `${named(board[i])} stone` : 'empty'}`,
            ...(board[i]
              ? {
                  piece: {
                    ...(swap ? {} : { seat: seatOf(s, board[i]) }),
                    a11y: { thing: named(board[i]) },
                  },
                }
              : {}),
          })),
        },
        ...(moves.length > play.moves.length
          ? [
              {
                choices: {
                  items: [BLACK, WHITE].map((c) => ({ id: named(c), label: `Play ${named(c)}` })),
                },
              },
            ]
          : []),
      ],
      moves,
      cues: play.cues,
    };
  },
});
