import {
  defineMini,
  type MiniLeg,
  type MiniResolved,
  type MiniRouteSaid,
  type MiniSide,
  type Move,
  miniGrid,
  miniHeads,
  miniPlace,
  miniRouteAnswer,
  miniRouteName,
  miniSteps,
  miniWalk,
  refuse,
  type Steps,
} from 'zolvery';
import {
  endAt,
  endsOf,
  finished,
  isJoined,
  lay,
  MOST_STEPS,
  type Pairs,
  type Path,
  pathsOf,
  problem,
  shapeOf,
} from './paths';

const SIDE: Record<MiniSide, string> = { up: 'top', down: 'bottom', left: 'left', right: 'right' };

export default defineMini<Pairs & Steps<Path>>({
  voiceOnly: true,
  accent: 'sea',
  view(s, { result }) {
    const { map, steps } = s;
    const g = shapeOf(map);
    const ends = endsOf(map);
    const paths = pathsOf(s);
    const n = steps.length;
    const place = (i: number) => miniPlace(i, g.cols);
    const add = (p: Path): Move => ['step', [[n, [p]]]];
    const joined = (p: Path) => isJoined(map, p);
    const count = paths.filter(joined).length;
    const owner = g.fill(0);
    paths.forEach((p, k) => {
      for (const i of p) owner[i] = k + 1;
    });
    const over = !!result || finished(s);

    // The latest path still unfinished, which bare directions carry on.
    let going = 0;
    for (let k = n - 1; k >= 0 && !going; k--) {
      const pair = endAt(map, steps[k][0]);
      const p = paths[pair - 1];
      if (p.length > 1 && !joined(p)) going = pair;
    }

    const rules = (pair: number) => ({
      ends: joined,
      blocked(p: readonly number[], i: number) {
        if (p.includes(i)) return "A path can't cross itself";
        const e = endAt(map, i);
        return e && e !== pair ? 'Another number is in the way' : '';
      },
    });

    /** Which of a pair's two ends `i` is, in a word. */
    const sideOf = (pair: number, i: number) => {
      const [a, b] = ends[pair - 1];
      const o = i === a ? b : a;
      const dr = Math.abs(g.row(i) - g.row(o));
      const dc = Math.abs(g.col(i) - g.col(o));
      const side: MiniSide =
        dr >= dc ? (i < o ? 'up' : 'down') : g.col(i) < g.col(o) ? 'left' : 'right';
      return SIDE[side];
    };

    const drawn = (base: Path, p: Path, many: boolean): MiniResolved => {
      const pair = endAt(map, p[0]);
      const after = lay(map, paths, p);
      const cut = paths.flatMap((o, k) =>
        k !== pair - 1 && after[k].length < o.length ? [k + 1] : [],
      );
      const kept = base.length <= p.length && base.every((i, k) => p[k] === i);
      const fresh = kept ? p.slice(base.length - 1) : p;
      const head = p[p.length - 1];
      const name = many ? `the ${sideOf(pair, p[0])} ${pair}` : `${pair}`;
      let label: string;
      if (fresh.length < 2) label = `Shorten ${pair} to ${place(head)}`;
      else {
        label = `Draw ${name} ${miniRouteName(g, fresh)}`;
        if (label.length > 80) label = `Draw ${name} to ${place(head)}`;
      }
      return {
        move: add(p),
        targets: many ? [p[0]] : fresh.length > 1 ? fresh : [head],
        a11y: {
          label,
          ...(many
            ? {
                aliases: [
                  sideOf(pair, p[0]),
                  `the ${sideOf(pair, p[0])} one`,
                  `${sideOf(pair, p[0])} ${pair}`,
                ],
              }
            : {}),
          about: [
            joined(p) ? `joins ${pair}` : `ends in ${place(head)}`,
            many && `starts in ${place(p[0])}`,
            cut.length > 0 && `cuts path ${cut.join(' and ')}`,
          ],
          icon: 'move',
        },
      };
    };

    const resolve = (r: MiniRouteSaid): MiniResolved | MiniResolved[] => {
      let pair = r.pair ?? 0;
      if (r.from !== undefined) {
        const there = endAt(map, r.from) || owner[r.from];
        if (!there) refuse('Start on a number');
        if (pair && pair !== there) refuse(`There is no ${pair} in ${place(r.from)}`);
        pair = there;
      }
      pair ||= going;
      if (!pair) refuse('Say which number to start from, like "1 right 2"');
      const had = paths[pair - 1];
      const [a, b] = ends[pair - 1];

      if (r.erase) {
        if (had.length < 2) refuse(`${pair} has no path to erase`);
        return {
          move: add([had[0]]),
          targets: had,
          a11y: { label: `Erase path ${pair}`, icon: 'discard' },
        };
      }
      if (n >= MOST_STEPS) refuse('Too many strokes. Undo a few or clear the board');

      let bases: Path[];
      let again: Path[] = [];
      const open = had.length > 1 && !joined(had);
      if (r.from !== undefined) {
        const k = had.indexOf(r.from);
        if (k > 0 && !endAt(map, r.from)) bases = [had.slice(0, k + 1)];
        else if (k > 0) bases = [had.slice().reverse()];
        else bases = [k === 0 && open ? had : [r.from]];
      } else {
        let starts = [a, b];
        if (r.side) {
          const side = r.side;
          starts = starts.filter((i) => miniHeads(i === a ? b : a, i, g.cols, side));
          if (!starts.length)
            refuse(
              `Both ${pair}s are in the same ${side === 'up' || side === 'down' ? 'row' : 'column'}`,
            );
        }
        if (open && starts.includes(had[0])) {
          bases = [had];
          if (r.pair) again = starts.map((i) => [i]);
        } else bases = starts.map((i) => [i]);
      }

      const walk = (base: Path): Path | string => {
        const legs: MiniLeg[] = r.legs.slice();
        if (r.join) {
          const mid = miniWalk(g, base, legs, rules(pair));
          if (typeof mid === 'string') return mid;
          if (joined(mid)) return mid;
          const to = mid[0] === a ? b : a;
          const h = mid[mid.length - 1];
          if (g.row(h) !== g.row(to) && g.col(h) !== g.col(to))
            return `Say the way to join ${pair}, like "${pair} right 2, down 1"`;
          return miniWalk(g, mid, [{ to }], rules(pair));
        }
        return miniWalk(g, base, legs, rules(pair));
      };
      const tries = (list: Path[]) => list.map((base) => ({ base, p: walk(base) }));
      let all = tries(bases);
      if (again.length && all.every((t) => typeof t.p === 'string')) {
        const more = tries(again);
        if (more.some((t) => typeof t.p !== 'string')) all = more;
      }
      const good: { base: Path; p: Path }[] = [];
      for (const { base, p } of all) {
        if (typeof p === 'string') continue;
        // The same joining drawn from either end is one path.
        if (good.some((o) => joined(p) && o.p.join() === p.slice().reverse().join())) continue;
        good.push({ base, p });
      }
      if (!good.length) refuse(all[0].p as string);
      const fresh = good.filter(
        ({ p }) =>
          !(p.length < 2 && had.length < 2) &&
          p.join() !== had.join() &&
          !(joined(p) && p.join() === had.slice().reverse().join()),
      );
      if (!fresh.length) refuse(`Path ${pair} already runs that way`);
      const why = problem(s, fresh[0].p);
      if (why) refuse(why);
      return fresh.map(({ base, p }) => drawn(base, p, fresh.length > 1));
    };

    // Some single step, for tests.
    let sample: MiniRouteSaid | undefined;
    if (!over)
      for (let k = 0; k < ends.length && !sample; k++)
        for (const go of ['right', 'down', 'left', 'up'] as MiniSide[]) {
          const r: MiniRouteSaid = { pair: k + 1, from: ends[k][0], legs: [{ go, n: 1 }] };
          const p = miniWalk(g, [ends[k][0]], r.legs, rules(k + 1));
          if (typeof p !== 'string' && paths[k].length < 2) {
            sample = r;
            break;
          }
        }

    const left = ends.flatMap((_, k) => (joined(paths[k]) ? [] : [k + 1]));
    return {
      score: `${count}/${ends.length}`,
      prompt: over
        ? 'Every pair is joined'
        : count === ends.length
          ? 'Every pair is joined. Reroute a path to fill the empty squares'
          : 'Say a number and the way to draw, like "1 right 2, down 3"',
      a11y: {
        label: `${count} of ${ends.length} pairs joined`,
        about: [
          left.length > 0 && `still to join: ${left.join(', ')}`,
          going > 0 &&
            `path ${going} ends in ${place(paths[going - 1][paths[going - 1].length - 1])}`,
        ],
      },
      parts: [
        {
          a11y: 'Pairs board',
          ...miniGrid(g.rows, g.cols, (i) => {
            const e = endAt(map, i);
            const k = e || owner[i];
            const where = `R${place(i).slice(1)}`;
            if (e)
              return {
                text: `${e}`,
                a11y: `${where}, number ${e}${joined(paths[e - 1]) ? ', joined' : ''}`,
              };
            return { a11y: `${where}, ${k ? `path ${k}` : 'empty'}` };
          }),
        },
      ],
      moves: over
        ? []
        : [
            miniRouteAnswer({
              label: 'Draw a path',
              about: ['a number, then directions such as "right 2, down 1"'],
              rows: g.rows,
              cols: g.cols,
              starts: ends,
              going,
              resolve,
              sample,
            }),
          ],
      cues: { path: { cells: g.size, cols: g.cols } },
      ...(over ? {} : miniSteps(s)),
    };
  },
});
