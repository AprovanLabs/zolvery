import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniShape,
  type MiniSpot,
  type Move,
  ORTHO,
  type Steps,
} from 'zolvery';
import { boardOf, cuts, type Hedge, LIMIT } from './hedge';

const SIDES = ['up', 'right', 'down', 'left'] as const;
const edit = (keep: number, more: number[] = []): Move => ['step', [[keep, more]]];
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const S = 40;
const P = 5;

export default defineMini<Hedge & Steps<number>>({
  accent: 'leaf',
  settings: { level: 'easy' },
  things: {
    gardener: { label: 'you', aliases: ['gardener'] },
    gate: { label: 'gate', about: ['the way out'], aliases: ['exit', 'flag', 'finish'] },
    walked: { label: 'your path', aliases: ['trail'] },
    snip: { icon: 'attack', aliases: ['cut', 'clip', 'trim', 'cut through'] },
    walk: { icon: 'move', aliases: ['go', 'move'] },
    hint: {
      about: ['walks you further along the shortest way'],
      aliases: ['help'],
      icon: 'choose',
    },
    reset: { about: ['goes back to the start'], aliases: ['reset'], icon: 'undo' },
    finish: { about: ['ends the game with this walk'], aliases: ['done'], icon: 'yes' },
  },
  view(s, { result }) {
    const { rows, cols, start, exit, snips, par, steps } = s;
    const m = boardOf(s);
    const g = m.grid;
    const n = steps.length;
    const path = [start, ...steps];
    const here = path[n];
    const cut = cuts(m, start, steps);
    const left = snips - cut.length;
    const over = n > 0 && here === exit;
    const walking = !result && !over && n < LIMIT;
    const order = new Map(path.map((c, k) => [c, k]));
    const ways = m.routes(here, { open: (i) => !order.has(i), most: LIMIT - n });
    const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const side = (a: number, b: number) => SIDES[ORTHO.findIndex((d) => g.step(a, d) === b)];
    const open = (i: number) =>
      g
        .sides(i)
        .flatMap((e, d) => ((s.walls[e] && !cut.includes(e)) || g.rim(e) ? [] : [SIDES[d]]));
    const X = (c: number) => P + c * S;
    const mid = (i: number): [number, number] => [X(g.col(i)) + S / 2, X(g.row(i)) + S / 2];
    const seg = (e: number) => {
      const [r, c] = g.edgeAt(e);
      return g.flat(e) ? [X(c), X(r), X(c + 1), X(r)] : [X(c), X(r), X(c), X(r + 1)];
    };

    const shapes: MiniShape[] = [{ rect: [P, P, cols * S, rows * S], fill: 'tint' }];
    const snippable =
      walking && left > 0
        ? g.neighbors(here).filter((i) => m.walled(here, i) && !order.has(i))
        : [];
    for (const i of snippable)
      shapes.push({ rect: [X(g.col(i)), X(g.row(i)), S, S], fill: 'hold' });
    if (n) shapes.push({ path: path.flatMap(mid), line: result ? 'good' : 'accent', width: 14 });
    else shapes.push({ circle: [...mid(start), 8], fill: 'accent' });

    // Join hedges that run on in one line.
    for (const flat of [true, false]) {
      const lines = flat ? rows : cols;
      const len = flat ? cols : rows;
      for (let a = 1; a < lines; a++) {
        let from = -1;
        for (let b = 0; b <= len; b++) {
          const e =
            b < len
              ? flat
                ? g.between(g.at(a - 1, b), g.at(a, b))
                : g.between(g.at(b, a - 1), g.at(b, a))
              : -1;
          const on = e >= 0 && !!s.walls[e] && !cut.includes(e);
          if (on && from < 0) from = b;
          if (!on && from >= 0) {
            shapes.push({
              path: flat ? [X(from), X(a), X(b), X(a)] : [X(a), X(from), X(a), X(b)],
              line: 'deep',
              width: 7,
            });
            from = -1;
          }
        }
      }
    }
    shapes.push({
      path: [P, P, X(cols), P, X(cols), X(rows), P, X(rows), P, P],
      line: 'deep',
      width: 7,
    });
    for (const i of snippable) {
      const [x1, y1, x2, y2] = seg(g.between(here, i));
      shapes.push({
        path: [
          x1 + (x2 - x1) * 0.25,
          y1 + (y2 - y1) * 0.25,
          x1 + (x2 - x1) * 0.75,
          y1 + (y2 - y1) * 0.75,
        ],
        line: 'hold',
        width: 4,
      });
      if (i !== exit) shapes.push({ piece: { mark: 'cross' }, at: mid(i), size: 20 });
    }
    if (here !== exit) shapes.push({ piece: { mark: 'flag' }, at: mid(exit), size: 32 });
    shapes.push({ piece: { tone: 'dark' }, at: mid(here), size: 26 });

    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    const spot = (i: number, what: string, thing?: string, about: (string | false)[] = []) => {
      const label = `${where(i).replace('r', 'R')}, ${what}`;
      const sides = open(i);
      spots.push({
        id: `c${i}`,
        r: [X(g.col(i)), X(g.row(i)), S, S],
        label,
        a11y: { label, thing, about: [...about, `open ${sides.join(', ') || 'nowhere'}`] },
      });
      return `scene:c${i}`;
    };
    spot(here, here === exit ? 'you at the gate' : 'you', 'gardener');
    for (const i of snippable)
      moves.push({
        to: spot(i, i === exit ? 'gate' : 'path', i === exit ? 'gate' : undefined, [
          'behind a hedge you can snip',
        ]),
        move: edit(n, [i]),
        a11y: {
          label: `Snip ${side(here, i)} through the hedge`,
          thing: 'snip',
          about: [`leaves ${count(left - 1, 'snip')}`, i === exit && 'reaches the gate'],
        },
      });
    if (here !== exit && !snippable.includes(exit) && !(walking && ways.steps[exit] > 0))
      spot(exit, 'gate', 'gate');
    const room = 76;
    const backs = path.slice(0, -1).reverse();
    const keepBack = Math.min(backs.length, 20);
    if (walking)
      for (const i of ways.reached) {
        if (snippable.includes(i)) continue;
        if (spots.length >= room - keepBack - 1 && i !== exit) continue;
        const way = ways.path(i)!.reverse().slice(1);
        const gate = way.indexOf(exit);
        if (gate >= 0 && gate < way.length - 1) continue;
        const d = side(here, way[0]);
        moves.push({
          to: spot(i, i === exit ? 'gate' : 'path', i === exit ? 'gate' : undefined),
          move: edit(n, way),
          a11y: {
            label:
              way.length === 1
                ? `Go ${d}${i === exit ? ' to the gate' : ''}`
                : i === exit
                  ? 'Walk to the gate'
                  : `Walk to ${where(i)}`,
            thing: 'walk',
            icon: way.length === 1 ? d : 'move',
            value: way.length,
            about: [
              `${count(way.length, 'step')}, ${n + way.length} in all`,
              way.length > 1 && `sets off ${d}`,
            ],
          },
        });
      }
    if (!result)
      for (const i of backs.slice(0, room - spots.length)) {
        const k = order.get(i)!;
        moves.push({
          to: spot(i, i === start ? 'start' : `step ${k} of your path`, 'walked'),
          move: edit(k),
          a11y: {
            label: i === start ? 'Go back to the start' : `Go back to ${where(i)}`,
            icon: 'undo',
            about: [`takes back ${count(n - k, 'step')}`],
          },
        });
      }

    const bx = X(cols) + 18;
    const H = X(rows) + P;
    const bw = 104;
    let width = X(cols) + P;
    if (!result) {
      width = bx + bw + 4;
      shapes.push({ text: `${left} of ${snips}`, at: [bx + bw / 2, 24], size: 24, fill: 'ink' });
      shapes.push({
        text: snips === 1 ? 'snip left' : 'snips left',
        at: [bx + bw / 2, 50],
        size: 17,
        fill: 'muted',
      });
      shapes.push({ text: `Par ${par}`, at: [bx + bw / 2, 92], size: 19, fill: 'muted' });
      const button = (
        k: number,
        id: string,
        label: string,
        move: Move | null,
        a11y: string | MiniA11y,
        main = false,
      ) => {
        const y = H - P - (3 - k) * 62 + 10;
        shapes.push({
          rect: [bx, y, bw, 50, 12],
          fill: main ? 'ink' : move ? 'paper' : 'soft',
          line: move ? 'ink' : 'faint',
          width: 2.5,
        });
        shapes.push({
          text: label,
          at: [bx + bw / 2, y + 25],
          size: 19,
          fill: main ? 'paper' : move ? 'ink' : 'faint',
        });
        if (!move) return;
        spots.push({ id, r: [bx, y, bw, 50], label });
        moves.push({ to: `scene:${id}`, move, a11y });
      };
      button(0, 'undo', 'Undo', n ? edit(n - 1) : null, 'Undo the last step');
      button(1, 'reset', 'Restart', n ? edit(0) : null, { label: 'Start over', thing: 'reset' });
      if (over)
        button(
          2,
          'finish',
          'Finish',
          ['finish'],
          { label: `Finish in ${count(n, 'step')}`, thing: 'finish' },
          true,
        );
      else button(2, 'hint', 'Hint', ['hint'], { label: 'Get a hint', thing: 'hint' });
    }

    return {
      score: `${n}/${par}`,
      prompt: result
        ? n <= par
          ? 'The shortest way out'
          : `${count(n - par, 'step')} over par`
        : over
          ? `${count(n - par, 'step')} over par. Finish or go back`
          : n >= LIMIT
            ? 'That walk is too long. Go back'
            : !n
              ? `Reach the flag in ${par} steps`
              : left
                ? 'Tap a yellow square to snip through'
                : 'No snips left. Follow the paths',
      a11y: {
        label: `${count(n, 'step')} taken, par ${par}. ${count(left, 'snip')} left. You are at ${where(here)}, open ${open(here).join(', ')}. The gate is at ${where(exit)}`,
        about: [
          !result && 'find the shortest way to the gate',
          !result && 'snipping through a hedge beside you uses one snip',
        ],
      },
      parts: [{ a11y: 'Hedge maze', scene: { width, height: H, accent: 'leaf', shapes, spots } }],
      moves,
    };
  },
});
