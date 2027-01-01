import {
  defineMini,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type Move,
  type Steps,
  sharedSteps,
} from 'zolvery';
import {
  arrange,
  arrangement,
  BRIDGE,
  cleared,
  DROWNED,
  differ,
  GRASS,
  g,
  history,
  type Kind,
  LAND,
  moved,
  ORCHARD,
  PLAY,
  played,
  RIVER,
  ROAD,
  SIZE,
  STUMPS,
  type Step,
  undoTo,
  type Valley,
  WOODS,
} from './valley';

const EVENTS: Record<
  Kind,
  { name: string; say: string; does: string[]; paint: MiniPaint; brief: string }
> = {
  woods: {
    name: 'Woods',
    say: 'the woods',
    does: ['woods grow on grass, stumps, and roads'],
    paint: 'deep',
    brief: 'Woods take grass, stumps, roads',
  },
  orchard: {
    name: 'Orchard',
    say: 'the orchard',
    does: ['an orchard replaces grass, woods, and stumps'],
    paint: 'bad',
    brief: 'Orchard takes grass, woods, stumps',
  },
  cutters: {
    name: 'Cutters',
    say: 'the woodcutters',
    does: ['woodcutters turn woods into stumps and an orchard into grass'],
    paint: 'muted',
    brief: 'Woods to stumps, orchard to grass',
  },
  road: {
    name: 'Road',
    say: 'the road',
    does: ['a road covers any land and makes a bridge over the river'],
    paint: 'ink',
    brief: 'Roads cover land and bridge rivers',
  },
  river: {
    name: 'River',
    say: 'the river',
    does: [
      'a river floods everything on land and washes out roads',
      'trees stay standing in the water',
    ],
    paint: 0,
    brief: 'Rivers flood land and drown trees',
  },
};

const GROUND: MiniPaint[] = ['tint', 'deep', 'soft', 'hold', 'faint', 0, 0, 0];
const NTH = ['first', 'second', 'third', 'fourth', 'fifth'];
const W = 296;
const clip = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 3).trimEnd()}...` : t);
const r1 = (v: number) => Math.round(v * 10) / 10;

/** One closed outline that fills every listed polygon, joined by lines that enclose nothing. */
function joined(polys: number[][]): number[] {
  if (!polys.length) return [];
  const out: number[] = [polys[0][0], polys[0][1]];
  for (const p of polys) {
    out.push(...p, p[0], p[1], polys[0][0], polys[0][1]);
  }
  return out.map(r1);
}
const box = (x: number, y: number, w: number, h: number) => [
  x,
  y,
  x + w,
  y,
  x + w,
  y + h,
  x,
  y + h,
];
const disc = (x: number, y: number, r: number) => {
  const k = r * 0.7;
  return [
    x,
    y - r,
    x + k,
    y - k,
    x + r,
    y,
    x + k,
    y + k,
    x,
    y + r,
    x - k,
    y + k,
    x - r,
    y,
    x - k,
    y - k,
  ];
};

/** Rectangles covering the squares `on` accepts. */
function runs(on: (i: number) => boolean, x0: number, y0: number, c: number): number[][] {
  const out: number[][] = [];
  for (let r = 0; r < SIZE; r++)
    for (let k = 0; k < SIZE; k++) {
      if (!on(g.at(r, k))) continue;
      let e = k;
      while (e + 1 < SIZE && on(g.at(r, e + 1))) e++;
      out.push(box(x0 + k * c, y0 + r * c, (e - k + 1) * c, c));
      k = e;
    }
  return out;
}

function glyph(v: number, x: number, y: number, c: number, into: Record<string, number[][]>) {
  const u = c / 20;
  const put = (k: string, p: number[]) => {
    into[k] ??= [];
    into[k].push(p);
  };
  const cx = x + c / 2;
  const cy = y + c / 2;
  if (v === WOODS) put('pine', [cx, y + 3 * u, x + 16 * u, y + 16 * u, x + 4 * u, y + 16 * u]);
  else if (v === ORCHARD) put('fruit', disc(cx, cy, 5.5 * u));
  else if (v === STUMPS) put('stump', box(cx - 4.5 * u, cy - 3 * u, 9 * u, 7 * u));
  else if (v === DROWNED)
    put('snag', [
      cx - 1.5 * u,
      y + 3 * u,
      cx + 1.5 * u,
      y + 3 * u,
      cx + 1.5 * u,
      y + 17 * u,
      cx - 1.5 * u,
      y + 17 * u,
    ]);
  else if (v === BRIDGE) {
    put('deck', box(x + 3 * u, y + 3 * u, 14 * u, 14 * u));
    put('rail', box(x + 3 * u, y + 9 * u, 14 * u, 2.5 * u));
  }
}
const INKS: Record<string, MiniPaint> = {
  pine: 'accent',
  fruit: 'bad',
  stump: 'muted',
  snag: 'ink',
  deck: 'faint',
  rail: 'muted',
};

function paintMap(shapes: MiniShape[], land: readonly number[], x0: number, y0: number, c: number) {
  const side = c * SIZE;
  shapes.push({ rect: [x0, y0, side, side], fill: GROUND[GRASS] });
  for (const p of ['deep', 'soft', 'hold', 'faint', 0] as MiniPaint[]) {
    const rs = runs((i) => GROUND[land[i]] === p, x0, y0, c);
    if (rs.length) shapes.push({ path: joined(rs), closed: true, fill: p });
  }
  const marks: Record<string, number[][]> = {};
  for (const i of g.cells) glyph(land[i], x0 + g.col(i) * c, y0 + g.row(i) * c, c, marks);
  for (const k in marks) shapes.push({ path: joined(marks[k]), closed: true, fill: INKS[k] });
  // Faint grid lines, drawn as one zigzag.
  const lines: number[] = [];
  for (let k = 1; k < SIZE; k++) {
    const a = k % 2 ? y0 : y0 + side;
    const b = k % 2 ? y0 + side : y0;
    lines.push(x0 + k * c, a, x0 + k * c, b);
  }
  shapes.push({ path: lines, line: 'paper', width: 0.6 });
  const across: number[] = [];
  for (let k = 1; k < SIZE; k++) {
    const a = k % 2 ? x0 : x0 + side;
    const b = k % 2 ? x0 + side : x0;
    across.push(a, y0 + k * c, b, y0 + k * c);
  }
  shapes.push({ path: across, line: 'paper', width: 0.6 });
  shapes.push({ rect: [x0, y0, side, side], line: 'ink', width: 1.5 });
}

const SHORT = ['grass', 'woods', 'stumps', 'orchard', 'road', 'river', 'drowned', 'bridge'];

/** "3 grass, 2 woods" for one row. */
function rowWords(land: readonly number[], r: number) {
  const out: string[] = [];
  for (let k = 0; k < SIZE; k++) {
    let e = k;
    while (e + 1 < SIZE && land[g.at(r, e + 1)] === land[g.at(r, k)]) e++;
    const v = land[g.at(r, k)];
    out.push(`${e - k + 1} ${SHORT[v]}`);
    k = e;
  }
  return out.join(', ');
}

/** Which columns of each row an event covers. */
function coverWords(cells: readonly number[]): string[] {
  const set = new Set(cells);
  const rows: string[] = [];
  for (let r = 0; r < SIZE; r++) {
    const parts: string[] = [];
    for (let k = 0; k < SIZE; k++) {
      if (!set.has(g.at(r, k))) continue;
      let e = k;
      while (e + 1 < SIZE && set.has(g.at(r, e + 1))) e++;
      parts.push(e === k ? `${k + 1}` : `${k + 1}-${e + 1}`);
      k = e;
    }
    if (parts.length) rows.push(`row ${r + 1}: ${parts.join(', ')}`);
  }
  const out: string[] = [];
  let now = 'columns covered,';
  for (const t of rows) {
    if (now.length + t.length + 2 > 100) {
      out.push(now);
      now = t;
    } else now += `${now.endsWith(',') ? ' ' : '; '}${t}`;
  }
  out.push(now);
  return out;
}

export default defineMini<Valley & Steps<Step>>({
  accent: 'leaf',
  lines: 0,
  watch: false,
  things: {
    play: { icon: 'yes', aliases: ['check', 'run history', 'submit'] },
    hint: {
      icon: 'choose',
      aliases: ['clue', 'help'],
      about: ['puts the next event in its place'],
    },
  },
  view(s, { result, myTurn, watching }) {
    const { events, today, steps } = s;
    const n = events.length;
    const { order, sure } = arrangement(s);
    const ran = played(steps);
    const mine = history(events, order);
    const misses = ran ? differ(mine, today) : [];
    const over = !!result || (ran && !misses.length);
    const live = myTurn && !over && !watching;
    const missed = ran && !over;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniTap[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: clip(t, 60), at: [x, y], size, fill });
    const set = (next: Step[]): Move => {
      const k = sharedSteps(steps, next);
      return ['step', [[k, next.slice(k)]]];
    };
    const ev = (i: number) => EVENTS[events[order[i]].kind];
    const full = (i: number) => (events[order[i]].kind === 'cutters' ? 'Woodcutters' : ev(i).name);
    const story = order.map((_, i) => full(i)).join(', ');
    const button = (
      id: string,
      label: string,
      r: [number, number, number, number],
      m: Omit<MiniTap, 'to'> | null,
      main = false,
    ) => {
      const [x, y, w, h] = r;
      shapes.push({
        rect: [x + 1, y + 1, w - 2, h - 2, 10],
        fill: !m ? 'soft' : main ? 'ink' : 'paper',
        line: m ? 'ink' : undefined,
        width: 2,
      });
      text(label, x + w / 2, y + h / 2, 14, !m ? 'faint' : main ? 'paper' : 'ink');
      if (!m) return;
      spots.push({ id, r, label });
      moves.push({ to: `scene:${id}`, ...m });
    };
    const hint: Omit<MiniTap, 'to'> = {
      move: ['hint'],
      a11y: {
        label: 'Get a hint',
        thing: 'hint',
        about: [s.level === null && 'a solve with hints stays off the daily board'],
      },
    };
    const back = undoTo(s);
    const fresh = cleared(s);
    const reset: Omit<MiniTap, 'to'> | null =
      order.join() !== fresh.join()
        ? {
            move: set(sure ? arrange(s, fresh) : []),
            a11y: { label: 'Reset to the first order', icon: 'undo' },
          }
        : null;

    const mapSpots = (land: readonly number[], x0: number, y0: number, c: number, who: string) => {
      for (let r = 0; r < SIZE; r++) {
        const words = rowWords(land, r);
        const off = who
          ? misses
              .filter((i) => g.row(i) === r)
              .map((i) => `column ${g.col(i) + 1} is ${LAND[today[i]]} today`)
          : [];
        spots.push({
          r: [x0, y0 + r * c, c * SIZE, c],
          label: clip(`${who}Row ${r + 1}`, 48),
          a11y: {
            label: clip(`${who ? `${who}row` : 'Row'} ${r + 1}: ${words}`, 80),
            about: off.length > 5 ? [...off.slice(0, 4), `${off.length - 4} more differ`] : off,
          },
        });
      }
    };

    let H: number;
    if (missed) {
      const c = 20;
      const side = c * SIZE;
      const x2 = W - side - 2;
      text('Your history', 2 + side / 2, 9, 13);
      text('Today', x2 + side / 2, 9, 13);
      paintMap(shapes, mine, 2, 22, c);
      paintMap(shapes, today, x2, 22, c);
      for (const x0 of [2, x2]) {
        const frame: number[][] = [];
        for (const i of misses) {
          const x = x0 + g.col(i) * c;
          const y = 22 + g.row(i) * c;
          const e = 3;
          frame.push([
            x,
            y,
            x + c,
            y,
            x + c,
            y + c,
            x,
            y + c,
            x,
            y + e,
            x + e,
            y + e,
            x + e,
            y + c - e,
            x + c - e,
            y + c - e,
            x + c - e,
            y + e,
            x,
            y + e,
          ]);
        }
        shapes.push({ path: joined(frame), closed: true, fill: 'ink' });
      }
      mapSpots(mine, 2, 22, c, 'Your history, ');
      H = 22 + side + 10;
      if (live) {
        button(
          'back',
          'Go back',
          [0, H, 130, 38],
          {
            move: ['step', [[back, []]]],
            a11y: { label: 'Go back to change the order', icon: 'undo' },
          },
          true,
        );
        button('reset', 'Reset', [136, H, 78, 38], reset);
        button('hint', 'Hint', [220, H, 76, 38], hint);
        H += 40;
      }
    } else {
      const c = 21;
      const side = c * SIZE;
      paintMap(shapes, today, 2, 2, c);
      mapSpots(today, 2, 2, c, '');
      // Key to the map.
      const seen = [WOODS, ORCHARD, STUMPS, ROAD, RIVER, DROWNED, BRIDGE].filter((v) =>
        today.includes(v),
      );
      const lx = side + 14;
      const step = Math.min(21, side / Math.max(1, seen.length));
      seen.forEach((v, k) => {
        const y = 2 + k * step;
        const q = Math.min(17, step - 3);
        shapes.push({ rect: [lx, y, q, q, 3], fill: GROUND[v] });
        const marks: Record<string, number[][]> = {};
        glyph(v, lx, y, q, marks);
        for (const m in marks)
          shapes.push({ path: marks[m][0].map(r1), closed: true, fill: INKS[m] });
        const label = v === DROWNED ? 'Drowned trees' : LAND[v][0].toUpperCase() + LAND[v].slice(1);
        text(label, lx + q + 8 + label.length * 3.1, y + q / 2, 12, 'muted');
      });

      // Events, earliest on the left.
      const top = side + 10;
      const gap = 4;
      const tw = Math.min(72, (W - gap * (n - 1)) / n);
      const x0 = (W - (tw * n + gap * (n - 1))) / 2;
      const th = 74;
      const tc = 7;
      const ts = tc * SIZE;
      const free = live && sure < n - 1;
      order.forEach((k, i) => {
        const e = events[k];
        const x = x0 + i * (tw + gap);
        const fixed = i < sure && !over;
        shapes.push({
          rect: [x + 1, top, tw - 2, th, 9],
          fill: fixed ? 'tint' : 'paper',
          line: free && !fixed ? 'ink' : 'faint',
          width: 1.5,
        });
        const mx = x + (tw - ts) / 2;
        const my = top + 4;
        shapes.push({ rect: [mx, my, ts, ts], fill: 'soft' });
        const inside = new Set(e.cells);
        shapes.push({
          path: joined(runs((j) => inside.has(j), mx, my, tc)),
          closed: true,
          fill: EVENTS[e.kind].paint,
        });
        shapes.push({ rect: [mx, my, ts, ts], line: 'faint', width: 1 });
        text(ev(i).name, x + tw / 2, top + th - 10, 12);
        spots.push({
          id: `e${i}`,
          r: [x, top, tw, th],
          label: `${i + 1}. ${full(i)}`,
          a11y: {
            label: `${full(i)}, ${NTH[i]}${fixed ? ', settled by a hint' : ''}`,
            about: [...EVENTS[e.kind].does, ...coverWords(e.cells)].slice(0, 5),
          },
        });
      });
      if (free)
        for (const later of [false, true])
          for (let i = sure; i < n; i++)
            for (let j = sure; j < n; j++) {
              if (i === j || j > i !== later) continue;
              const next = moved(order, i, j);
              moves.push({
                from: `scene:e${i}`,
                to: `scene:e${j}`,
                move: set(arrange(s, next)),
                ask: ev(i).brief,
                a11y: {
                  label: `Put ${ev(i).say} ${NTH[j]}`,
                  icon: j < i ? 'left' : 'right',
                  about: [`order becomes ${next.map((k) => full(order.indexOf(k))).join(', ')}`],
                },
              });
            }
      H = top + th + 2;
      if (live) {
        H += 6;
        button(
          'play',
          'Play',
          [0, H, 84, 34],
          {
            move: ['step', [[steps.length, [PLAY]]]],
            a11y: { label: 'Play this history', thing: 'play', about: [clip(story, 100)] },
          },
          true,
        );
        button(
          'undo',
          'Undo',
          [90, H, 66, 34],
          back >= 0
            ? {
                move: ['step', [[back, []]]],
                a11y: { label: 'Undo the last change', icon: 'undo' },
              }
            : null,
        );
        button('reset', 'Reset', [162, H, 66, 34], reset);
        button('hint', 'Hint', [234, H, 62, 34], hint);
        H += 35;
      }
    }

    const diff = `${misses.length} ${misses.length === 1 ? 'square differs' : 'squares differ'}`;
    return {
      prompt: over
        ? "Your history made today's valley"
        : missed
          ? `${diff} from today`
          : sure >= n
            ? 'Every event is in place. Press Play'
            : 'Earliest event goes left',
      a11y: {
        label: over
          ? `Solved. ${story}`
          : missed
            ? `${diff} from today's valley. Your order: ${story}`
            : `Today's valley came from ${n} events. Your order, earliest first: ${story}`,
        about: over || missed ? [] : ['the valley starts as open grass', 'only one order works'],
      },
      parts: [
        {
          a11y: missed ? 'Your history beside today' : "Today's valley and its events",
          scene: { width: W, height: H, accent: 'leaf', shapes, spots },
        },
      ],
      moves,
    };
  },
});
