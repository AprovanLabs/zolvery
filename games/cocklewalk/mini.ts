import {
  defineMini,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type Move,
  ORTHO,
  type Steps,
} from 'zolvery';
import { ahead, EVERY, g, N, type Sandbar, stepsLeft, untilRise, walk } from './sandbar';

type Seen = Sandbar & Steps<number> & { par: number; best: number[] | null };

const W = 60;
const H = 44;
const WAYS = ['up', 'right', 'down', 'left'] as const;
const edit = (keep: number, ...more: number[]): Move => ['step', [[keep, more]]];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default defineMini<Seen>({
  accent: 'sea',
  art: {
    crabArt: [
      { d: 'M30 60L12 70M30 68L16 84M70 60L88 70M70 68L84 84M34 50L22 34M66 50L78 34', stroke: 7 },
      { circle: [20, 28, 11] },
      { circle: [80, 28, 11] },
      { d: 'M24 62C24 40 76 40 76 62C76 82 24 82 24 62Z' },
      { circle: [42, 60, 5], paint: 'detail' },
      { circle: [58, 60, 5], paint: 'detail' },
    ],
  },
  things: {
    crab: { label: 'your crab', aliases: ['crab', 'you'] },
    shell: { label: 'shell', aliases: ['cockle', 'seashell'] },
    sea: { label: 'under water', about: ['the tide has covered it'], aliases: ['sea', 'flooded'] },
    reset: { icon: 'undo', about: ['lets you pick a new start'], aliases: ['reset', 'clear'] },
    finish: { icon: 'score', about: ['ends the walk with this score'], aliases: ['done', 'stop'] },
  },
  view(s, { result }) {
    const w = walk(s, s.steps);
    const n = s.steps.length;
    const open = result ? [] : ahead(s, s.steps);
    const stuck = n > 0 && !ahead(s, s.steps).length;
    const rise = untilRise(w.taken);
    const done = !!result;
    const leftAt = (i: number) => stepsLeft(s.heights[i], done ? 0 : w.taken);
    const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const mid = (i: number): [number, number] => [g.col(i) * W + W / 2, g.row(i) * H + H / 2];

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    for (const i of g.cells) {
      const left = leftAt(i);
      const here = i === w.at;
      const can = n > 0 && open.includes(i);
      const soon = !done && left > 0 && left <= rise;
      const fill: MiniPaint = here
        ? 'hold'
        : !left
          ? 'accent'
          : soon
            ? 'tint'
            : left > 9
              ? 'paper'
              : 'soft';
      shapes.push({
        rect: [g.col(i) * W + 1.5, g.row(i) * H + 1.5, W - 3, H - 3, 7],
        fill,
        line: can ? 'deep' : here ? 'ink' : soon ? 'accent' : 'faint',
        width: can ? 3.5 : 1.5,
      });
    }
    if (done && n > 1) shapes.push({ path: s.steps.flatMap(mid), line: 'deep', width: 5 });
    for (const i of g.cells) {
      const left = leftAt(i);
      const here = i === w.at;
      const worth = w.left[i];
      const soon = !done && left > 0 && left <= rise;
      const [x, y] = mid(i);
      const cx = done || !left ? x : x - 11;
      if (here) shapes.push({ piece: { art: 'crabArt', tone: 'dark' }, at: [cx, y], size: 34 });
      else if (worth && left) {
        shapes.push({ circle: [cx, y, 13], fill: 'hold', line: 'ink', width: 2 });
        shapes.push({ text: String(worth), at: [cx, y], size: 18, fill: 'ink' });
      } else if (worth) shapes.push({ text: String(worth), at: [cx, y], size: 15, fill: 'deep' });
      else if (!left)
        shapes.push({
          path: [x - 12, y + 2, x - 6, y - 3, x, y + 2, x + 6, y - 3, x + 12, y + 2],
          line: 'deep',
          width: 2.5,
        });
      else if (n && open.includes(i)) shapes.push({ circle: [cx, y, 5], fill: 'deep' });
      if (left && !done)
        shapes.push({
          text: String(left),
          at: [x + 16, y],
          size: 15,
          fill: soon ? 'deep' : 'muted',
        });

      const what = here
        ? 'your crab'
        : worth
          ? `${left ? '' : 'lost '}shell worth ${worth}`
          : left
            ? 'sand'
            : 'under water';
      const label = `${where(i).replace('r', 'R')}, ${what}`;
      spots.push({
        r: [g.col(i) * W, g.row(i) * H, W, H],
        label,
        a11y: {
          label,
          thing: here ? 'crab' : worth ? 'shell' : left ? undefined : 'sea',
          value: worth && left ? worth : undefined,
          about: [
            !done &&
              (left ? `floods in ${plural(left, 'step')}` : (here || worth > 0) && 'under water'),
            soon && 'floods at the next rise',
            i === s.steps[0] && !here && 'where you started',
          ],
        },
      });
    }

    const moves: MiniMove[] = open.map((to) => {
      const v = w.left[to];
      const left = leftAt(to);
      if (!n)
        return {
          to,
          move: edit(0, to),
          a11y: {
            label: `Start at ${where(to)}${v ? ` on shell ${v}` : ''}`,
            icon: 'place',
            value: v,
            about: [v > 0 && `gathers ${plural(v, 'point')}`],
          },
        };
      const d = WAYS[ORTHO.findIndex((o) => g.step(w.at, o) === to)];
      const next = [...s.steps, to];
      return {
        to,
        move: edit(n, to),
        a11y: {
          label: `Go ${d}${v ? ` to shell ${v}` : ''}`,
          icon: d,
          value: v,
          about: [
            v > 0 && `brings you to ${w.score + v}`,
            rise === 1 && 'the tide rises after this step',
            rise === 1 && left === 1 && 'this square floods under you',
            !ahead(s, next).length && 'leaves you cut off',
          ],
        },
      };
    });
    if (n) {
      moves.push({ to: 'choices:undo', move: edit(n - 1), a11y: 'Undo the last step' });
      moves.push({
        to: 'choices:reset',
        move: edit(0),
        a11y: { label: 'Start over', thing: 'reset' },
      });
      moves.push({
        to: 'choices:finish',
        move: ['finish'],
        a11y: { label: `Finish with ${plural(w.score, 'point')}`, thing: 'finish' },
      });
    }
    const top = s.best ? walk(s, s.best).score : null;
    return {
      score: `${w.score}/${s.par}`,
      prompt:
        top !== null
          ? w.score >= top
            ? 'Nobody could gather more here!'
            : `The best walk gathers ${top}`
          : !n
            ? 'Pick a start. Grey numbers count down'
            : stuck
              ? 'Cut off by the tide. Finish or undo'
              : rise === 1
                ? 'Next step floods the blue sand'
                : `Tide rises in ${rise} steps`,
      a11y: {
        label: `${plural(w.score, 'point')} from ${plural(w.found, 'shell')}, par ${s.par}${n ? `. Crab at ${where(w.at)}` : ''}${!done && !stuck ? `. The tide rises in ${plural(rise, 'step')}` : ''}`,
        about: [
          !done && !n && 'pick any square to start on',
          !done && `the tide rises every ${EVERY} steps and covers the lowest sand`,
          !done && 'walk to a dry square beside you to gather its shell',
        ],
      },
      parts: [
        { a11y: 'Sandbar', scene: { width: W * N, height: H * N, accent: 'sea', shapes, spots } },
        ...(done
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
                    { id: 'finish', label: 'Finish', main: stuck },
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});
