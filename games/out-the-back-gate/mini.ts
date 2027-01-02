import {
  defineMini,
  type MiniMove,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  miniSteps,
  type Steps,
  sharedSteps,
} from 'zolvery';
import { type Bar, COLS, moves as count, g, MOST, now, ROWS, room, slide, type Yard } from './yard';

const S = 48;
const P = 8;
const TOP = 34;
const X = (c: number) => P + c * S;
const Y = (r: number) => TOP + r * S;
const W = X(COLS) + P;
const H = Y(ROWS) + P;

const box = (b: Bar, at: number): [number, number, number, number] => [
  X(g.col(at)),
  Y(g.row(at)),
  (b.across ? b.len : 1) * S,
  (b.across ? 1 : b.len) * S,
];
const nameOf = (b: Bar, i: number) => (!i ? 'Cart' : b.len === 3 ? 'Long crate' : 'Crate');
const span = (b: Bar, at: number) =>
  b.across
    ? `${g.name(at)} to ${g.name(at + b.len - 1)}`
    : `${g.name(at + (b.len - 1) * COLS)} to ${g.name(at)}`;

export default defineMini<Yard & Steps<number>>({
  accent: 'leaf',
  settings: { level: 'easy' },
  things: {
    cart: { aliases: ['green cart', 'wagon', 'green block'], about: ['slides up and down'] },
    crate: { aliases: ['box', 'block'] },
    gate: { label: 'Back gate', aliases: ['exit', 'way out', 'gate'] },
    slide: { aliases: ['move', 'push'] },
    finish: { about: ['ends the game with this many moves'], aliases: ['done'], icon: 'yes' },
  },
  view(s, { result }) {
    const { par, steps } = s;
    const r = room(s.board);
    const blocks = now(s, steps);
    const n = steps.length;
    const over = blocks[0].at < 0;
    const open = !result && !over && n < MOST;
    const lane = g.col(r.bars[0].at);
    const ahead = r.track.blocking(blocks.map((b) => b.at));
    const gx = X(lane);

    const shapes: MiniShape[] = [
      { rect: [X(0), Y(0), COLS * S, ROWS * S], fill: '#f6f1e7' },
      {
        rect: [gx + 4, Y(0) - 4, S - 8, (over ? ROWS : g.row(blocks[0].at) + 0.4) * S],
        fill: 'tint',
      },
      {
        path: [
          gx + S + 2,
          Y(0) - 3,
          X(COLS) + 3,
          Y(0) - 3,
          X(COLS) + 3,
          Y(ROWS) + 3,
          X(0) - 3,
          Y(ROWS) + 3,
          X(0) - 3,
          Y(0) - 3,
          gx - 2,
          Y(0) - 3,
        ],
        line: 'ink',
        width: 5,
      },
      { circle: [gx, Y(0) - 3, 5], fill: 'ink' },
      { circle: [gx + S, Y(0) - 3, 5], fill: 'ink' },
      { path: [gx + 14, 20, gx + 24, 10, gx + 34, 20], line: ahead ? 'deep' : 'ink', width: 5 },
    ];
    const spots: MiniSpot[] = [
      {
        id: 'gate',
        r: [gx, 0, S, TOP],
        label: 'Back gate',
        a11y: { label: 'Back gate', thing: 'gate', about: [`above ${g.name(lane)}`] },
      },
    ];
    const moves: MiniMove[] = [];
    const used = new Set<number>();

    r.bars.forEach((b, i) => {
      const at = blocks[i].at;
      if (at < 0) return;
      const [x, y, w, h] = box(b, at);
      shapes.push({
        rect: [x + 4, y + 4, w - 8, h - 8, 9],
        fill: i ? '#d9a877' : 'accent',
        line: 'ink',
        width: 2.5,
      });
      if (!i) shapes.push({ art: 'arrow', at: [x + w / 2, y + h / 2], size: 36 });
      else
        for (const o of [18, 30])
          shapes.push({
            path: b.across
              ? [x + 14, y + o, x + w - 14, y + o]
              : [x + o, y + 14, x + o, y + h - 14],
            line: '#9a6a3a',
            width: 3,
          });
      const ways = open ? r.layout.moves(blocks, i) : [];
      const label = i ? `${nameOf(b, i)} at ${g.name(at)}` : 'Cart';
      spots.push({
        id: `b${i}`,
        r: [x, y, w, h],
        label,
        a11y: {
          label,
          thing: i ? 'crate' : 'cart',
          about: [
            `covers ${span(b, at)}`,
            i > 0 && (b.across ? 'slides left and right' : 'slides up and down'),
            open && !ways.length && 'stuck for now',
          ],
        },
      });
      for (const m of ways) {
        const to = m[1];
        const next = slide(s, steps, m);
        const keep = sharedSteps(steps, next);
        const move: [string, any] = ['step', [[keep, next.slice(keep)]]];
        const ask = `Where should the ${i ? 'crate' : 'cart'} go?`;
        const ground = (c: number) => {
          if (!used.has(c)) {
            used.add(c);
            const label =
              c === lane ? `${g.name(c)}, inside the gate` : `Open ground at ${g.name(c)}`;
            spots.push({ id: `c${c}`, r: [X(g.col(c)), Y(g.row(c)), S, S], label, a11y: label });
          }
          return `scene:c${c}` as const;
        };
        if (to < 0) {
          moves.push({
            from: `scene:b${i}`,
            to: ground(lane),
            move,
            ask,
            a11y: { label: 'Slide the cart out through the gate', thing: 'slide', icon: 'up' },
          });
          continue;
        }
        const d = (to - at) / (b.across ? 1 : COLS);
        const far = Math.abs(d);
        const way = b.across ? (d < 0 ? 'left' : 'right') : d < 0 ? 'up' : 'down';
        const tip = d < 0 ? to : to + (b.len - 1) * (b.across ? 1 : COLS);
        moves.push({
          from: `scene:b${i}`,
          to: ground(tip),
          move,
          ask,
          a11y: {
            label: `Slide ${i ? `${nameOf(b, i).toLowerCase()} at ${g.name(at)}` : 'the cart'} ${way} ${far}`,
            thing: 'slide',
            icon: way,
            value: far,
            about: [`ends at ${span(b, to)}`, keep < n && 'counts as the same move'],
          },
        });
      }
    });

    const parts: MiniPart[] = [
      { a11y: 'Back yard', scene: { width: W, height: H, accent: 'leaf', shapes, spots } },
    ];
    if (!result)
      parts.push({
        id: 'tools',
        a11y: 'Controls',
        choices: {
          cols: 3,
          most: 3,
          look: 'chips',
          items: [
            { id: 'undo', label: 'Undo' },
            { id: 'clear', label: 'Start over' },
            over ? { id: 'finish', label: 'Finish', main: true } : { id: 'hint', label: 'Hint' },
          ],
        },
      });
    if (over && !result)
      moves.push({
        to: 'tools:finish',
        move: ['finish'],
        a11y: { label: `Finish in ${count(n)}`, thing: 'finish' },
      });

    const extra = `${count(n - par)} over par`;
    return {
      score: `${n}/${par}`,
      prompt: result
        ? n <= par
          ? 'Out in the fewest moves'
          : extra
        : over
          ? `${extra}. Finish or undo`
          : n >= MOST
            ? 'Too many moves. Undo or start over'
            : !ahead
              ? 'The way is clear. Slide the cart out'
              : n
                ? 'Tap a block, then where it goes'
                : `Get the cart out in ${par} moves`,
      brief: over && !result ? 'Finish or undo' : undefined,
      a11y: {
        label: over
          ? `The cart is out in ${count(n)}, par ${par}`
          : `${count(n)} taken, par ${par}. The cart is at ${span(r.bars[0], blocks[0].at)}, ${ahead ? `with ${ahead} crate${ahead === 1 ? '' : 's'} between it and the gate` : 'with a clear way to the gate'}`,
        about: [
          !over && 'slide blocks aside to free the cart',
          !over && 'each block slides only along its length',
        ],
      },
      parts,
      moves,
      ...miniSteps(s, {
        reset: true,
        at: { undo: 'tools:undo', clear: 'tools:clear', hint: 'tools:hint' },
        ...(over ? { without: ['hint'] } : {}),
      }),
    };
  },
});
