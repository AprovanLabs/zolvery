import { defineMini, type MiniBoardPiece, miniTravel } from 'zolvery';
import { CORNER, G, home, opposite, piecesOf, ROUNDS, rulesOf, type State } from './board';

/** Where each hole is drawn with corner `k` at the bottom, as `<Grid turn>` draws it. */
const turned = new Map<number, [number, number][]>();
function layout(k: number) {
  let at = turned.get(k);
  if (!at) {
    const raw = G.cells.map((i) => {
      let r = G.row(i);
      let c = G.col(i);
      for (let n = 0; n < (6 - k) % 6; n++) [r, c] = [r + c, -r];
      return [c + r / 2, r * 0.87];
    });
    const x0 = Math.min(...raw.map((p) => p[0])) - 0.5;
    const y0 = Math.min(...raw.map((p) => p[1])) - 0.5;
    at = raw.map(([x, y]) => [Math.round((x - x0) * 100) / 100, Math.round((y - y0) * 100) / 100]);
    turned.set(k, at);
  }
  return at;
}

export default defineMini<State>({
  voiceOnly: true,
  scored: true,
  things: { marble: 'marble' },
  view(s, { me, myTurn, result, watching }) {
    const live = myTurn && !result && !watching;
    const at = layout(s.corners[me] ?? 0);
    const goal = opposite(s.corners[me] ?? 0);
    const pieces: MiniBoardPiece[] = [];
    const notes: [number, number, string][] = [];
    if (live) {
      const j = rulesOf(s, me);
      for (const from of piecesOf(s.board, me)) {
        const all = j.moves(s.board, from);
        if (!all.length) continue;
        pieces.push({
          at: from,
          to: all.map((m) => m.to),
          ...(CORNER[from] === goal ? { about: ['already in your goal'] } : {}),
        });
        for (const m of all) {
          if (m.path.length > 2) notes.push([from, m.to, `${m.path.length - 1} jumps`]);
          else if (CORNER[m.to] === goal && CORNER[from] !== goal)
            notes.push([from, m.to, 'enters your goal']);
        }
      }
    }
    const play = miniTravel({
      at,
      live,
      move: ['move', { from: '$mini.0', to: '$mini.1' }],
      pieces,
      notes,
      noun: 'marble',
      words: ['jump', 'hop', 'leap', 'peg', 'checker', 'hole', 'ball', 'marbles'],
      cant: "That marble can't get there",
    });
    const numbered = new Set(play.cues.board.numbered ?? []);
    const left = ROUNDS - Math.floor(s.turns / s.corners.length);
    return {
      prompt: live ? 'Choose a marble by its number' : '',
      a11y: {
        label: `${home(s, me)} of your ${s.each} marbles are home`,
        about: ['race to the far corner', left <= 10 && `${left} rounds left`],
      },
      parts: [
        {
          a11y: 'Board',
          track: {
            places: { width: 13, height: 15, at },
            upright: true,
            cells: G.cells.map((i) => {
              const owner = s.board[i] - 1;
              const what = owner < 0 ? 'empty' : `{${owner}'s} marble`;
              return {
                a11y: numbered.has(i) ? `Hole ${play.name(i)}, ${what}` : what,
                ...(owner < 0 ? {} : { piece: { seat: owner, a11y: { thing: 'marble' } } }),
              };
            }),
          },
        },
      ],
      moves: play.moves,
      cues: play.cues,
    };
  },
});
