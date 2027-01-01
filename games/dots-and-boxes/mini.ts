import { defineMini, type MiniShape, type MiniSpot, type MiniTap } from 'zolvery';
import { boardOf, finished, latestTurn, type State } from './board';

const boxes = (n: number) => `${n} ${n === 1 ? 'box' : 'boxes'}`;
const U = 60;
const PAD = 20;

export default defineMini<State>({
  scored: true,
  accent: 'stone',
  lines: 0,
  things: {
    close: {
      about: ['you go again'],
      aliases: ['take the box', 'complete the box', 'finish the box', 'claim the box'],
      icon: 'score',
    },
    line: { aliases: ['draw', 'edge', 'wall', 'join the dots', 'connect'], icon: 'build' },
    box: { label: 'box', aliases: ['square'] },
  },
  view(s, { myTurn, result }) {
    const g = boardOf(s.size);
    const n = s.size;
    const side = n * U + PAD * 2;
    const turn = latestTurn(s);
    const over = finished(s);
    const live = !result && !over;
    const lastLine = live ? s.order[s.order.length - 1] : -1;
    const where = (b: number) => `row ${g.row(b) + 1}, column ${g.col(b) + 1}`;
    const name = (e: number) => {
      const [r, c] = g.edgeAt(e);
      if (g.flat(e))
        return r < n ? `top of ${where(g.at(r, c))}` : `bottom of ${where(g.at(r - 1, c))}`;
      return c < n ? `left of ${where(g.at(r, c))}` : `right of ${where(g.at(r, c - 1))}`;
    };
    const ends = (e: number) => {
      const [r, c] = g.edgeAt(e);
      const x = PAD + c * U;
      const y = PAD + r * U;
      return g.flat(e) ? [x, y, x + U, y] : [x, y, x, y + U];
    };

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniTap[] = [];

    for (const b of g.cells) {
      const by = s.boxes[b] - 1;
      if (by < 0) continue;
      shapes.push({ rect: [PAD + g.col(b) * U, PAD + g.row(b) * U, U, U], fill: by });
    }
    const w = n === 3 ? 4 : 5;
    for (const e of g.edges)
      if (!s.lines[e]) shapes.push({ path: ends(e), line: 'faint', width: 2 });
    for (const e of s.order) {
      const recent = live && turn.lines.includes(e);
      shapes.push({
        path: ends(e),
        line: e === lastLine ? 'hold' : 'ink',
        width: e === lastLine ? w + 9 : recent ? w + 2 : w,
      });
      if (e === lastLine) shapes.push({ path: ends(e), line: 'ink', width: w });
    }
    for (const b of g.cells) {
      const by = s.boxes[b] - 1;
      if (by < 0) continue;
      shapes.push({
        piece: { seat: by },
        at: [PAD + (g.col(b) + 0.5) * U, PAD + (g.row(b) + 0.5) * U],
        size: U * 0.62,
      });
    }
    for (let r = 0; r <= n; r++)
      for (let c = 0; c <= n; c++)
        shapes.push({ circle: [PAD + c * U, PAD + r * U, w * 1.1], fill: 'ink' });

    if (myTurn && live) {
      const t = U * 0.64;
      const l = U - 8;
      for (const e of g.edges) {
        if (s.lines[e]) continue;
        const [x0, y0, x1, y1] = ends(e);
        const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
        const [rw, rh] = g.flat(e) ? [l, t] : [t, l];
        const closed = g.closes(s.lines, e);
        const third = g.beside(e).filter((b) => g.drawn(s.lines, b) === 2).length;
        const [r, c] = g.edgeAt(e);
        const other =
          g.beside(e).length > 1
            ? `${g.flat(e) ? 'bottom' : 'right'} of ${where(g.at(g.flat(e) ? r - 1 : r, g.flat(e) ? c : c - 1))}`
            : '';
        moves.push({
          to: spots.length,
          move: ['draw', e],
          a11y: {
            label: closed.length
              ? `Close ${closed.length > 1 ? '2 boxes' : 'the box'} with a line on the ${name(e)}`
              : `Add a line on the ${name(e)}`,
            thing: closed.length ? 'close' : 'line',
            value: closed.length || undefined,
            about: [
              closed.length > 0 && `scores ${boxes(closed.length)}`,
              third > 0 &&
                (third > 1 ? 'draws the third side of 2 boxes' : 'draws the third side of a box'),
              other ? `also the ${other}` : 'on the edge of the board',
            ],
          },
        });
        spots.push({ r: [mx - rw / 2, my - rh / 2, rw, rh], label: name(e) });
      }
    }
    for (const b of g.cells) {
      const by = s.boxes[b] - 1;
      if (by < 0) continue;
      spots.push({
        r: [PAD + g.col(b) * U + 18, PAD + g.row(b) * U + 18, U - 36, U - 36],
        label: `Box in ${where(b)}`,
        a11y: { label: `{${by}'s} box in ${where(b)}`, thing: 'box' },
      });
    }

    const took = turn.took.length;
    const again = live && took > 0 && turn.seat === s.turn;
    const ready = live ? g.cells.filter((b) => g.drawn(s.lines, b) === 3).length : 0;
    const left = s.lines.length - s.order.length;
    const news = took ? `{${turn.seat}} took ${boxes(took)}.` : '';
    return {
      prompt: !live
        ? undefined
        : !myTurn
          ? ''
          : again
            ? 'Go again'
            : took && s.scores.length > 2
              ? `${news} Draw a line`
              : 'Draw a line',
      parts: [
        { a11y: 'Board', scene: { width: side, height: side, accent: 'stone', shapes, spots } },
      ],
      moves,
      a11y: {
        label: over
          ? 'Every line is drawn.'
          : !live
            ? 'The game ended early.'
            : again
              ? `${news} {${turn.seat}} {${turn.seat}:go|goes} again.`
              : news || `${left} lines left to draw.`,
        about: [
          live && !!news && `${left} lines left to draw`,
          ready > 0 && `${boxes(ready)} with three sides drawn`,
        ],
      },
    };
  },
});
