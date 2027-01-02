import { defineMini, type MiniBoardPiece, miniGrid, miniTravel } from 'zolvery';
import type { State } from './game';
import {
  ATTACK,
  board,
  count,
  isCorner,
  isRestricted,
  N,
  play,
  sideOf,
  THRONE,
  targets,
} from './tafl';

const NAMES = ['', 'attacker', 'defender', 'king'];

export default defineMini<State>({
  voiceOnly: true,
  things: { attacker: 'attacker', defender: 'defender', king: 'king' },
  view(s, { myTurn, result, watching }) {
    const { cells, side, last } = s;
    const live = myTurn && !result && !watching;
    const seat = (p: number) => (sideOf(p) === ATTACK ? s.attacker : 1 - s.attacker);
    const pieces: MiniBoardPiece[] = [];
    const notes: [number, number, string][] = [];
    if (live)
      for (const at of board.cells) {
        if (sideOf(cells[at]) !== side) continue;
        const to = targets(cells, at);
        if (!to.length) continue;
        pieces.push({ at, to, name: NAMES[cells[at]] });
        for (const t of to) {
          const took = play(cells.slice(), at, t).length;
          if (took)
            notes.push([at, t, took === 1 ? 'captures a piece' : `captures ${took} pieces`]);
        }
      }
    const moves = miniTravel({
      rows: N,
      cols: N,
      names: 'squares',
      live,
      move: ['slide', { from: '$mini.0', to: '$mini.1' }],
      pieces,
      notes,
      spots: [{ at: THRONE, names: ['throne'] }],
      words: ['slide', 'capture', 'trap', 'warrior', 'soldier', 'man', 'viking'],
      cant: 'Pieces move in a straight line over empty squares',
      noTo: (i) => (isRestricted(i) && side === ATTACK ? 'Only the king may stop there' : ''),
    });
    const took = last?.taken.length ?? 0;
    return {
      prompt: live ? (side === ATTACK ? 'Trap the king' : 'Get the king to a corner') : '',
      a11y: {
        label: `${count(cells, ATTACK)} attackers and ${count(cells, 1)} defenders left`,
        about: [
          last && `last move: ${board.name(last.from)} to ${board.name(last.to)}`,
          took > 0 && `${took} taken by the last move`,
          'capture by trapping a piece between two of yours',
        ],
      },
      parts: [
        {
          a11y: 'Hnefatafl board',
          ...miniGrid(N, N, (i) => {
            const p = cells[i];
            const where = i === THRONE ? ', throne' : isCorner(i) ? ', corner' : '';
            return {
              a11y: `${board.name(i)}${where}, ${p ? NAMES[p] : 'empty'}`,
              ...(p ? { piece: { seat: seat(p), a11y: { thing: NAMES[p] } } } : {}),
            };
          }),
        },
      ],
      moves: moves.moves,
      cues: moves.cues,
    };
  },
});
