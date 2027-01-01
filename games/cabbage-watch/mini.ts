import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniShape,
  type MiniSpot,
  type Move,
  type Steps,
} from 'zolvery';
import {
  charge,
  eaten,
  type Garden,
  g,
  nudgeable,
  nudged,
  reach,
  SIZE,
  type Step,
  stand,
  toward,
  WALK,
  WAYS,
  went,
} from './garden';

const edit = (keep: number, ...more: Step[]): Move => ['step', [[keep, more]]];
const cabbages = (n: number) => `${n} ${n === 1 ? 'cabbage' : 'cabbages'}`;
const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
const W = 60;
const H = 46;
const mid = (i: number): [number, number] => [g.col(i) * W + W / 2, g.row(i) * H + H / 2];

export default defineMini<Garden & Steps<Step>>({
  accent: 'leaf',
  things: {
    gardener: { label: 'gardener', aliases: ['farmer', 'person'] },
    goat: { label: 'goat' },
    cabbage: { label: 'cabbage', aliases: ['lettuce', 'vegetable'] },
    nudge: { icon: 'attack', aliases: ['push', 'shove'] },
    walk: { icon: 'move', aliases: ['move'] },
    go: {
      icon: 'yes',
      about: ['lets the goats charge'],
      aliases: ['charge', 'start', 'release the goats'],
    },
    hint: { about: ['moves one gardener for you'], icon: 'choose' },
    reset: { about: ['puts everyone back'], aliases: ['reset'], icon: 'undo' },
  },
  view(s, { result }) {
    const { steps } = s;
    const n = steps.length;
    const now = stand(s, steps);
    const run = charge(s, now);
    const charged = went(steps);
    const lost = eaten(run);
    const goats = run.map((c) => (charged ? c.to : c.from));
    const left = now.acted.filter((a) => !a).length;

    const shapes: MiniShape[] = [];
    for (const i of g.cells) {
      const danger = run.some((c) => c.ate === i);
      const safe = s.cabbages.includes(i);
      shapes.push({
        rect: [g.col(i) * W + 1.5, g.row(i) * H + 1.5, W - 3, H - 3, 7],
        fill: danger ? '#ffb6b1' : safe ? 'tint' : 'paper',
        line: 'faint',
        width: 1.5,
      });
    }
    for (const c of run) {
      if (c.from === c.to) continue;
      const d = s.faces[c.goat];
      const shared = run.some(
        (o) =>
          o.goat !== c.goat &&
          o.from !== o.to &&
          s.faces[o.goat] % 2 === d % 2 &&
          g.line(o.from, o.to)!.filter((x) => g.line(c.from, c.to)!.includes(x)).length > 1,
      );
      const off = shared ? (c.goat % 2 ? 5 : -5) : 0;
      const [ox, oy] = d % 2 ? [0, off] : [off, 0];
      const [x1, y1] = mid(c.from);
      const [x2, y2] = mid(c.to);
      const line = c.ate >= 0 ? 'ink' : charged ? 'accent' : 'muted';
      shapes.push({
        path: [x1 + ox, y1 + oy, x2 + ox, y2 + oy],
        line,
        width: c.ate >= 0 ? 4 : charged ? 10 : 2,
      });
      if (!charged && c.ate < 0 && !goats.includes(c.to))
        shapes.push(
          { circle: [x2, y2, 11], fill: 'paper', line: 'muted', width: 1.5 },
          { text: String(c.goat + 1), at: [x2, y2], size: 14, fill: 'muted' },
        );
    }

    const spots: MiniSpot[] = [];
    for (const i of g.cells) {
      const [x, y] = mid(i);
      const w = now.gardeners.indexOf(i);
      const k = goats.indexOf(i);
      const stop = charged ? undefined : run.find((c) => c.to === i && c.from !== i);
      let what = 'grass';
      const a: MiniA11y = { about: [] };
      if (w >= 0) {
        const spent = now.acted[w] && now.open !== w;
        shapes.push({ art: spent ? 'gardener-spent' : 'gardener', at: [x, y], size: 42 });
        what = `gardener ${w + 1}`;
        a.thing = 'gardener';
        a.about!.push(
          spent ? 'has moved' : now.open === w ? 'has walked and may still nudge' : 'ready to move',
        );
      } else if (k >= 0) {
        const c = run[k];
        const [bx, by] = [x + (s.faces[k] === 3 ? 19 : -19), y + (s.faces[k] ? -12 : 12)];
        shapes.push(
          { art: `goat-${WAYS[s.faces[k]]}`, at: [x, y], size: 44 },
          {
            circle: [bx, by, 9],
            fill: c.ate >= 0 ? '#d42a2a' : 'ink',
            line: 'paper',
            width: 1.5,
          },
          { text: String(k + 1), at: [bx, by], size: 13, fill: 'paper' },
        );
        what = `goat ${k + 1}`;
        a.thing = 'goat';
        a.about!.push(
          `facing ${WAYS[s.faces[k]]}`,
          charged
            ? c.ate >= 0
              ? 'ate a cabbage'
              : 'stopped'
            : c.ate >= 0
              ? `will eat the cabbage at ${where(c.ate)}`
              : c.from === c.to
                ? 'stays put'
                : `will stop at ${where(c.to)}`,
        );
      } else if (s.cabbages.includes(i)) {
        shapes.push({ art: 'cabbage', at: [x, y], size: 38 });
        what = 'cabbage';
        a.thing = 'cabbage';
        a.about!.push(stop ? `in danger from goat ${stop.goat + 1}` : 'safe');
      } else if (stop) a.about!.push(`goat ${stop.goat + 1} stops here`);
      const label = `${where(i).replace('r', 'R')}, ${what}`;
      spots.push({ r: [g.col(i) * W, g.row(i) * H, W, H], label, a11y: { ...a, label } });
    }

    const moves: MiniMove[] = [];
    const outcome = (keep: number, act: Step) => {
      const after = eaten(charge(s, stand(s, [...steps.slice(0, keep), act])));
      return after ? `leaves ${cabbages(after)} in danger` : 'saves every cabbage';
    };
    if (!charged && !result) {
      now.gardeners.forEach((at, w) => {
        const again = now.open === w;
        if (now.acted[w] && !again) return;
        const keep = again ? n - 1 : n;
        const base = again ? stand(s, steps.slice(0, keep)) : now;
        const nudges = nudgeable(s, now, w);
        const ask = nudges.length
          ? 'Pick a square, or a goat to nudge'
          : `Walk up to ${WALK} squares`;
        for (const k of nudges) {
          const act: Step = [w, at, k];
          const d = WAYS[toward(at, now.goats[k])];
          moves.push({
            from: at,
            to: now.goats[k],
            move: edit(n, act),
            ask,
            a11y: {
              label: `Nudge goat ${k + 1} ${d}`,
              thing: 'nudge',
              about: [
                `gardener ${w + 1} pushes it to ${where(nudged(s, now, at, k))}`,
                outcome(n, act),
              ],
            },
          });
        }
        for (const to of reach(s, base, w).keys()) {
          if (to === at) continue;
          const act: Step = [w, to, -1];
          const home = to === base.gardeners[w];
          const near = nudgeable(s, base, w, to);
          moves.push({
            from: at,
            to,
            move: home ? edit(keep) : edit(keep, act),
            ask,
            a11y: {
              label: `Walk gardener ${w + 1} to ${where(to)}`,
              thing: 'walk',
              about: [
                home ? 'back where they started' : outcome(keep, act),
                near.length > 0 &&
                  `beside goat ${near.map((k) => k + 1).join(' and ')}, ready to nudge`,
              ],
            },
          });
        }
      });
    }
    if (n) {
      moves.push({
        to: 'choices:undo',
        move: edit(n - 1),
        a11y: charged
          ? { label: 'Go back and try again', icon: 'undo', aliases: ['undo'] }
          : 'Undo the last move',
      });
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
    if (!charged)
      moves.push({
        to: 'choices:go',
        move: edit(n, 'go'),
        a11y: {
          label: 'Let the goats charge',
          thing: 'go',
          about: [lost ? `${cabbages(lost)} will be eaten` : 'every cabbage is safe'],
        },
      });

    const ready = !charged && now.open >= 0 && nudgeable(s, now, now.open).length > 0;
    const all = s.cabbages.length;
    return {
      score: `${all - lost}/${all}`,
      prompt: result
        ? 'Every cabbage is safe'
        : charged
          ? `The goats ate ${cabbages(lost)}`
          : !lost
            ? 'Every cabbage is safe. Press Go'
            : ready
              ? 'Pick that gardener again to nudge'
              : !left
                ? `${cabbages(lost)} in danger. Undo a move`
                : n
                  ? `${cabbages(lost)} in danger. Pick a gardener`
                  : 'Goats charge in order. Block them',
      a11y: {
        label: charged
          ? lost
            ? `The goats ate ${cabbages(lost)}`
            : 'The goats charged and every cabbage is safe'
          : `${lost ? `${cabbages(lost)} of ${all} in danger` : 'Every cabbage is safe'}. ${left} ${left === 1 ? 'gardener' : 'gardeners'} left to move`,
        about: [
          !charged && 'goats charge straight ahead in number order until something stops them',
          !charged && `each gardener walks up to ${WALK} squares once`,
          !charged && 'a gardener beside a goat can nudge it one square',
        ],
      },
      parts: [
        {
          a11y: 'Garden',
          scene: { width: W * SIZE, height: H * SIZE, accent: 'leaf', shapes, spots },
        },
        ...(result
          ? []
          : [
              {
                a11y: 'Controls',
                choices: {
                  look: 'chips' as const,
                  cols: charged ? 3 : 4,
                  items: [
                    { id: 'undo', label: charged ? 'Go back' : 'Undo', main: charged },
                    { id: 'reset', label: 'Restart' },
                    { id: 'hint', label: 'Hint' },
                    ...(charged ? [] : [{ id: 'go', label: 'Go', main: !lost }]),
                  ],
                },
              },
            ]),
      ],
      moves,
    };
  },
});
