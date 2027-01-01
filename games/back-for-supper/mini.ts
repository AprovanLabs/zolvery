import {
  defineMini,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type Point,
  type Steps,
} from 'zolvery';
import { across, BOG, BRIDGE, type Ground, groundOf, inBog, RIVER, SIZE } from './land';
import { between, type Day, FLAGS, open, walk } from './walk';

interface Seen extends Day, Steps<number> {
  best: number[] | null;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const flat = (ps: readonly Point[]) => ps.flatMap(([x, y]) => [Math.round(x), Math.round(y)]);
const gap = (a: Point, b: Point) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2);

/** Bends a straight stretch around the stops it passes, so it never seems to visit them. */
function skirt(a: Point, b: Point, others: readonly Point[], out: Point[]) {
  const l = gap(a, b) || 1;
  const ux = (b[0] - a[0]) / l;
  const uy = (b[1] - a[1]) / l;
  const bends: [number, Point][] = [];
  for (const [x, y] of others) {
    const t = (x - a[0]) * ux + (y - a[1]) * uy;
    const off = (y - a[1]) * ux - (x - a[0]) * uy;
    if (t < 20 || t > l - 20 || Math.abs(off) > 36) continue;
    const push = off + (off > 0 ? -42 : 42);
    bends.push([t, [a[0] + ux * t - uy * push, a[1] + uy * t + ux * push]]);
  }
  bends.sort((p, q) => p[0] - q[0]);
  for (const [, p] of bends) out.push(p);
  out.push(b);
}

/** A sketch of the way between two stops, over the nearest bridge when the river lies between. */
function way(g: Ground, stops: readonly Point[], i: number, j: number): Point[] {
  const a = stops[i];
  const b = stops[j];
  const others = stops.filter((_, k) => k !== i && k !== j);
  const out: Point[] = [a];
  if (!across(g, a, b) || !g.bridges.length) {
    skirt(a, b, others, out);
    return out;
  }
  let best = g.bridges[0];
  for (const c of g.bridges)
    if (gap(a, c.at) + gap(c.at, b) < gap(a, best.at) + gap(best.at, b)) best = c;
  const [nx, ny] = [-best.along[1], best.along[0]];
  const d = ((a[0] - best.at[0]) * nx + (a[1] - best.at[1]) * ny < 0 ? -1 : 1) * (RIVER / 2 + 12);
  const far: Point = [best.at[0] - nx * d, best.at[1] - ny * d];
  skirt(a, [best.at[0] + nx * d, best.at[1] + ny * d], others, out);
  out.push(far);
  skirt(far, b, others, out);
  return out;
}

/** Where a place lies on the map, in the words the kit uses. */
function area([x, y]: Point) {
  const v = y < SIZE / 3 ? 'top' : y > (SIZE * 2) / 3 ? 'bottom' : 'middle';
  const h = x < SIZE / 3 ? 'left' : x > (SIZE * 2) / 3 ? 'right' : 'center';
  return v === 'middle' && h === 'center' ? 'center' : `${v} ${h}`;
}

/** A different name for every flag. */
function names(d: Day): string[] {
  const base = d.stops.map((p, i) => `${d.worth[i]}-point flag, ${area(p)}`);
  return base.map((t, i) => {
    const same = base.flatMap((u, j) => (j && u === t ? [j] : []));
    if (same.length < 2) return t;
    const xs = same.map((j) => d.stops[j][0]);
    const ys = same.map((j) => d.stops[j][1]);
    const k = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) ? 0 : 1;
    same.sort((a, b) => d.stops[a][k] - d.stops[b][k] || a - b);
    const n = same.indexOf(i);
    if (same.length === 2) return `${(k ? ['upper', 'lower'] : ['left', 'right'])[n]} ${t}`;
    return `${t}, ${n + 1} from the ${k ? 'top' : 'left'}`;
  });
}

export default defineMini<Seen>({
  accent: 'sea',
  lines: 0,
  watch: false,
  things: {
    flag: { aliases: ['stop', 'banner'], icon: 'move' },
    home: { aliases: ['finish', 'head home', 'supper'], icon: 'score', about: ['ends the walk'] },
  },
  view(s, { result, myTurn, watching }) {
    const { steps, stops } = s;
    const over = !!result || !!s.best;
    const live = myTurn && !over && !watching;
    const w = walk(s, steps);
    const reach = over ? [] : open(s, steps);
    const g = groundOf(s.land);
    const called = names(s);
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniTap[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });

    shapes.push({ rect: [0, 0, SIZE, SIZE, 16], fill: 'tint' });
    for (const b of g.bogs)
      shapes.push({ path: flat(b), closed: true, fill: 'faint', line: 'muted', width: 2 });
    // The river stops at the map's edge, with square ends.
    const line = g.river.slice(1, -1);
    const r = RIVER / 2;
    const inner = ([x, y]: Point): Point => [
      Math.max(r, Math.min(SIZE - r, x)),
      Math.max(r, Math.min(SIZE - r, y)),
    ];
    for (const [x, y] of [line[0], line[line.length - 1]]) {
      const side = x <= 0 || x >= SIZE;
      shapes.push({
        rect: side
          ? [x <= 0 ? 0 : SIZE - r - 2, y - r, r + 2, RIVER]
          : [x - r, y <= 0 ? 0 : SIZE - r - 2, RIVER, r + 2],
        fill: 'accent',
      });
    }
    shapes.push({
      path: flat([inner(line[0]), ...line.slice(1, -1), inner(line[line.length - 1])]),
      line: 'accent',
      width: RIVER,
    });
    for (const { at, along } of g.bridges) {
      const [ux, uy] = along;
      const a = BRIDGE / 2;
      const b = RIVER / 2 + 9;
      const c = (i: number, j: number): Point => [at[0] + ux * i - uy * j, at[1] + uy * i + ux * j];
      shapes.push({
        path: flat([c(-a, -b), c(a, -b), c(a, b), c(-a, b)]),
        closed: true,
        fill: 'hold',
        line: 'ink',
        width: 3,
      });
    }

    const top = s.best ? walk(s, s.best).score : 0;
    const trail = (list: readonly number[], home: boolean) => {
      const ps: Point[] = [stops[0]];
      let at = 0;
      for (const k of home ? [...list, 0] : list) {
        ps.push(...way(g, stops, at, k).slice(1));
        at = k;
      }
      return flat(ps);
    };
    const beaten = over && !!s.best && top > w.score;
    if (beaten) shapes.push({ path: trail(s.best ?? [], true), line: 'good', width: 16 });
    if (w.at) {
      if (!over) shapes.push({ path: flat(way(g, stops, w.at, 0)), line: 'muted', width: 3 });
      const t = trail(steps, over);
      shapes.push({ path: t, line: 'paper', width: 11 });
      shapes.push({ path: t, line: 'ink', width: 6 });
    }

    // Home.
    const [hx, hy] = stops[0];
    const here = over ? 0 : w.at;
    if (!here) shapes.push({ circle: [hx, hy, 32], fill: 'hold', line: 'ink', width: 3 });
    shapes.push({ rect: [hx - 15, hy - 4, 30, 22, 2], fill: 'paper', line: 'ink', width: 3.5 });
    shapes.push({
      path: [hx - 22, hy - 2, hx, hy - 22, hx + 22, hy - 2],
      closed: true,
      fill: 'ink',
      line: 'ink',
      width: 3,
    });
    shapes.push({ rect: [hx - 5, hy + 5, 10, 13], fill: 'ink' });
    spots.push({
      id: 'house',
      r: [hx - 30, hy - 30, 60, 60],
      label: 'Home',
      a11y: {
        label: 'Home',
        about: [!here ? 'you are here' : `${plural(w.home, 'minute')} away`],
      },
    });

    for (let k = 1; k <= FLAGS; k++) {
      const [x, y] = stops[k];
      const order = steps.indexOf(k);
      const been = order >= 0;
      const can = reach.includes(k);
      const cost = between(s, w.at, k);
      const back = between(s, k, 0);
      const spare = w.left - cost - back;
      const timed = !been && !over;
      const cy = timed ? y - 12 : y;
      const lit = can || over;
      const ideal = beaten && !!s.best?.includes(k);
      const fill: MiniPaint =
        k === here ? 'hold' : been ? 'ink' : ideal ? 'good' : lit ? 'paper' : 'soft';
      const ink: MiniPaint = k === here ? 'ink' : been ? 'paper' : lit ? 'ink' : 'muted';
      shapes.push({
        path: [x - 24, cy - 19, x + 26, cy - 19, x + 19, cy, x + 26, cy + 19, x - 24, cy + 19],
        closed: true,
        fill,
        line: ideal && !been ? 'good' : been || lit ? 'ink' : 'muted',
        width: 3.5,
      });
      text(String(s.worth[k]), x - 2, cy, 28, ink);
      if (timed) {
        shapes.push({ rect: [x - 30, y + 12, 60, 24, 12], fill: can ? 'deep' : 'soft' });
        text(`${cost}m`, x, y + 24, 19, can ? 'paper' : 'muted');
      }
      const name = called[k];
      const where = [
        inBog(g, stops[k]) && 'in the bog',
        across(g, stops[0], stops[k]) && 'across the river from home',
      ];
      spots.push({
        id: `f${k}`,
        r: [x - 34, y - 37, 68, 74],
        label: name,
        a11y: {
          label: name,
          thing: 'flag',
          value: s.worth[k],
          about: [
            been
              ? k === here
                ? `stop ${order + 1}, you are here`
                : `visited, stop ${order + 1}`
              : over
                ? 'not visited'
                : can
                  ? `${plural(cost, 'minute')} away`
                  : `${plural(cost, 'minute')} away, too far`,
            ...where,
            ideal && 'on the best walk',
          ],
        },
      });
      if (!live) continue;
      if (can)
        moves.push({
          to: `scene:f${k}`,
          move: ['step', [[steps.length, [k]]]],
          a11y: {
            label: `Walk to the ${name}`,
            thing: 'flag',
            value: s.worth[k],
            about: [
              `${plural(cost, 'minute')} there, ${back} home`,
              `${plural(spare, 'minute')} to spare`,
            ],
          },
        });
      else if (been) {
        const keep = k === here ? order : order + 1;
        const then = walk(s, steps.slice(0, keep));
        moves.push({
          to: `scene:f${k}`,
          move: ['step', [[keep, []]]],
          a11y: {
            label: k === here ? `Take back the ${name}` : `Go back to the ${name}`,
            icon: 'undo',
            value: then.score,
            about: [`leaves ${plural(then.score, 'point')} and ${plural(then.left, 'minute')}`],
          },
        });
      }
    }

    const end = beaten ? `Best walk scored ${top}` : 'A perfect walk';
    const parts: MiniPart[] = [
      {
        a11y: `Map with ${plural(g.bridges.length, 'bridge')} and ${plural(g.bogs.length, 'bog')}`,
        scene: { width: SIZE, height: SIZE, accent: 'sea', shapes, spots },
      },
    ];
    if (live) {
      const any = steps.length > 0;
      parts.push({
        id: 'act',
        a11y: 'Walk controls',
        choices: {
          look: 'buttons',
          cols: 2,
          most: 2,
          items: [
            { id: 'undo', label: 'Undo', a11y: 'Undo' },
            { id: 'home', label: 'Go home', main: true, a11y: 'Go home' },
          ],
        },
      });
      if (any)
        moves.unshift(
          {
            to: 'act:undo',
            move: ['step', [[steps.length - 1, []]]],
            a11y: { label: 'Undo the last stop', icon: 'undo' },
          },
          {
            to: 'act:home',
            move: ['finish'],
            a11y: {
              label: `Go home with ${plural(w.score, 'point')}`,
              thing: 'home',
              value: w.score,
              about: [`walk home takes ${plural(w.home, 'minute')}`],
            },
          },
        );
    } else if (over)
      parts.push({
        optional: true,
        a11y: 'Result of the walk',
        stats: [
          {
            label: beaten ? 'Best, in green' : 'Best walk',
            value: top,
            tone: beaten ? 'good' : undefined,
            a11y: { label: `Best walk scored ${top}`, value: top },
          },
          {
            label: 'Minutes out',
            value: w.spent + w.home,
            a11y: { label: 'Minutes out', value: w.spent + w.home },
          },
        ],
      });

    return {
      score: over ? undefined : `${w.score} pts`,
      prompt: over
        ? end
        : !steps.length
          ? `${w.left} min of daylight`
          : !reach.length
            ? 'Time to head home'
            : `${w.left} min left, ${w.home} to home`,
      a11y: over
        ? {
            label: `Home with ${plural(w.score, 'point')} from ${plural(steps.length, 'flag')}. ${w.score >= top ? 'A perfect walk' : `The best walk scored ${top}`}`,
          }
        : {
            label: steps.length
              ? `${plural(w.left, 'minute')} of daylight left, ${w.home} needed to walk home. ${plural(w.score, 'point')} from ${plural(steps.length, 'flag')}`
              : `At home with ${plural(w.left, 'minute')} of daylight`,
            about: [
              `${plural(reach.length, 'flag')} in reach`,
              `bog takes ${BOG} times as long to cross as meadow`,
              'the river can be crossed only at a bridge',
            ],
          },
      parts,
      moves,
    };
  },
});
