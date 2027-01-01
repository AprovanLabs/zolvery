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
  type Course,
  choices,
  colOf,
  H,
  isFinish,
  LIMIT,
  reach,
  rowOf,
  spotAfter,
  TOP,
  W,
} from './course';

const edit = (keep: number, ...more: number[]): Move => ['step', [[keep, more]]];
const count = (n: number) => `${n} ${n === 1 ? 'move' : 'moves'}`;
const where = (i: number) => `row ${rowOf(i) + 1}, column ${colOf(i) + 1}`;
const DIRS = ['up left', 'up', 'up right', 'left', '', 'right', 'down left', 'down', 'down right'];
const S = 20;
const P = 54;
const mid = (i: number): [number, number] => [colOf(i) * S + S / 2, rowOf(i) * S + S / 2];
const speed = (dr: number, dc: number) =>
  [
    dr && `${Math.abs(dr)} ${dr < 0 ? 'up' : 'down'}`,
    dc && `${Math.abs(dc)} ${dc < 0 ? 'left' : 'right'}`,
  ]
    .filter(Boolean)
    .join(' and ') || 'standing still';

/** Stretches of road in a row. */
function stretches(map: string, r: number): [number, number][] {
  const out: [number, number][] = [];
  for (let c = 0; c < W; c++) {
    if (map[r * W + c] !== '.') continue;
    let e = c;
    while (e + 1 < W && map[r * W + e + 1] === '.') e++;
    out.push([c, e]);
    c = e;
  }
  return out;
}
const span = (map: string, r: number) =>
  stretches(map, r)
    .map(([a, b]) => (a === b ? `column ${a + 1}` : `columns ${a + 1} to ${b + 1}`))
    .join(' and ');

export default defineMini<Course & Steps<number>>({
  accent: 'clay',
  things: {
    racer: { label: 'your racer', aliases: ['car', 'you'] },
    go: { icon: 'move', aliases: ['go', 'drive', 'steer'] },
    hint: { about: ['makes one move for you'], aliases: ['help'], icon: 'choose' },
    reset: { about: ['goes back to the start'], aliases: ['reset'], icon: 'undo' },
    finish: { about: ['ends the run with this score'], aliases: ['done', 'accept'], icon: 'yes' },
  },
  view(s, { result }) {
    const { map, start, steps, par } = s;
    const n = steps.length;
    const here = spotAfter(start, steps);
    const over = n > 0 && isFinish(here.at);
    const driving = !result && !over && n < LIMIT;
    const nine = driving ? choices(map, here) : [];
    const path = [start, ...steps];

    const shapes: MiniShape[] = [{ rect: [0, 0, W * S, H * S, 6], fill: 'deep' }];
    // Join rows with the same road.
    for (let r = 0; r < H; ) {
      let e = r + 1;
      while (e < H && map.slice(e * W, e * W + W) === map.slice(r * W, r * W + W)) e++;
      for (const [a, b] of stretches(map, r))
        shapes.push({
          rect: [a * S, r * S, (b - a + 1) * S, (e - r) * S + (e < H ? 1 : 0)],
          fill: 'paper',
        });
      r = e;
    }
    for (const [a, b] of stretches(map, 0))
      for (let c = a * 2; c < (b + 1) * 2; c++)
        shapes.push({ rect: [c * 10, (c % 2) * 10, 10, 10], fill: 'ink' });

    const keep = nine[4];
    if (keep && keep.to >= 0)
      shapes.push({ path: [...mid(here.at), ...mid(keep.to)], line: 'faint', width: 3 });
    if (n) shapes.push({ path: path.flatMap(mid), line: 'muted', width: 3 });
    for (const i of new Set(path.slice(0, -1)))
      if (i !== here.at) shapes.push({ circle: [...mid(i), 4], fill: 'muted' });
    if (n) shapes.push({ path: path.slice(-2).flatMap(mid), line: 'ink', width: 4 });
    for (const c of nine)
      if (c.to < 0 && c.r >= 0 && c.r < H && c.c >= 0 && c.c < W && c.r * W + c.c !== here.at) {
        const [x, y] = mid(c.r * W + c.c);
        shapes.push({
          path: [x - 5, y - 5, x + 5, y + 5, x, y, x + 5, y - 5, x - 5, y + 5],
          line: map[c.r * W + c.c] === '.' ? 'bad' : 'paper',
          width: 3,
        });
      }
    for (const c of nine)
      if (c.to >= 0)
        shapes.push(
          c === keep
            ? { circle: [...mid(c.to), 7], fill: 'paper', line: 'ink', width: 3 }
            : { circle: [...mid(c.to), 6], fill: 'hold', line: 'ink', width: 2 },
        );
    shapes.push({ circle: [...mid(here.at), 9], fill: 'accent', line: 'ink', width: 3 });

    // The road ahead, in bands of alike rows.
    const ahead: string[] = [];
    for (let r = rowOf(here.at); r >= 0 && ahead.length < 3; ) {
      let e = r;
      while (e > 0 && span(map, e - 1) === span(map, r)) e--;
      ahead.push(
        `${e === r ? `row ${r + 1}` : `rows ${e + 1} to ${r + 1}`}: road in ${span(map, r)}`,
      );
      r = e - 1;
    }
    const spots: MiniSpot[] = [
      {
        id: 'racer',
        r: [colOf(here.at) * S, rowOf(here.at) * S, S, S],
        label: `Your racer at ${where(here.at)}`,
        a11y: {
          label: `Your racer at ${where(here.at)}`,
          thing: 'racer',
          about: [!over && `speed ${speed(here.dr, here.dc)}`, ...(over ? [] : ahead)],
        },
      },
    ];
    for (let r = 0; r < H; ) {
      let e = r;
      while (e + 1 < H && span(map, e + 1) === span(map, r)) e++;
      const band = e === r ? `Row ${r + 1}` : `Rows ${r + 1} to ${e + 1}`;
      const first = stretches(map, r)[0] ?? [0, W - 1];
      spots.push({
        id: `r${r}`,
        r: [first[0] * S, r * S, (first[1] - first[0] + 1) * S, (e - r + 1) * S],
        label: `${band} of road`,
        a11y: {
          label: `${band}: road in ${span(map, r)}`,
          about: [r === 0 && 'row 1 is the finish'],
        },
      });
      r = e + 1;
    }
    const moves: MiniMove[] = [];
    let width = W * S;
    if (!result) {
      const bx = width + 16;
      const bw = P * 3;
      width = bx + bw + 2;
      const pace = Math.max(Math.abs(here.dr), Math.abs(here.dc));
      shapes.push({
        text: `Speed ${over ? '–' : pace}`,
        at: [bx + bw / 2, 14],
        size: 20,
        fill: 'ink',
      });
      const py = 30;
      const used = new Set<number>();
      // The middle keeps its dot when two choices share a finish.
      if (keep && keep.to >= 0) used.add(keep.to);
      nine.forEach((c, k) => {
        const x = bx + (k % 3) * P;
        const y = py + Math.floor(k / 3) * P;
        const cx = x + P / 2;
        const cy = y + P / 2;
        const vr = here.dr + c.ar;
        const vc = here.dc + c.ac;
        const ok = c.to >= 0 && (k === 4 || !used.has(c.to));
        shapes.push({
          rect: [x + 3, y + 3, P - 6, P - 6, 10],
          fill: ok ? (k === 4 ? 'paper' : 'hold') : 'soft',
          line: ok ? 'ink' : 'faint',
          width: ok ? 2.5 : 1.5,
        });
        if (k === 4) {
          if (ok) shapes.push({ circle: [cx, cy, 10], line: 'ink', width: 4 });
          else shapes.push({ circle: [cx, cy, 4], fill: 'faint' });
        } else if (ok) {
          const len = Math.hypot(c.ar, c.ac);
          const dx = c.ac / len;
          const dy = c.ar / len;
          const at = (f: number, t: number) => [cx + dx * f - dy * t, cy + dy * f + dx * t];
          shapes.push({ path: [...at(-12, 0), ...at(4, 0)], line: 'ink', width: 4.5 });
          shapes.push({
            path: [...at(13, 0), ...at(1, 10), ...at(1, -10)],
            closed: true,
            fill: 'ink',
          });
        } else if (Math.abs(vr) <= TOP && Math.abs(vc) <= TOP && c.to < 0)
          shapes.push({
            path: [cx - 7, cy - 7, cx + 7, cy + 7, cx, cy, cx + 7, cy - 7, cx - 7, cy + 7],
            line: 'faint',
            width: 3,
          });
        if (!ok) return;
        used.add(c.to);
        const end = isFinish(c.to);
        const label = k === 4 ? 'Keep your speed' : `Move ${speed(vr, vc)}`;
        const next = end ? 0 : reach(map, { at: c.to, dr: vr, dc: vc }).length;
        const id = `go${k}`;
        spots.push({ id, r: [x, y, P, P], label });
        moves.push({
          to: `scene:${id}`,
          move: edit(n, c.to),
          a11y: {
            label,
            thing: 'go',
            ...(n ? {} : DIRS[k].includes(' ') ? {} : { icon: DIRS[k] as 'up' }),
            value: Math.max(Math.abs(vr), Math.abs(vc)),
            about: [
              k === 4 ? `moves ${speed(vr, vc)}` : n > 0 && `steers ${DIRS[k]}`,
              end
                ? `crosses the finish in ${count(n + 1)}${n + 1 <= par ? ', a perfect run' : ''}`
                : `to ${where(c.to)}`,
              !end && `road there in ${span(map, rowOf(c.to))}`,
              !end && (next ? `${next} choices from there` : 'nowhere to go from there'),
            ],
          },
        });
      });
      if (!driving) {
        shapes.push({ rect: [bx + 3, py + 3, bw - 6, bw - 6, 10], fill: 'soft' });
        shapes.push({
          text: over ? count(n) : 'Too long',
          at: [bx + bw / 2, py + bw / 2 - 12],
          size: 22,
          fill: 'ink',
        });
        shapes.push({
          text: `Par ${par}`,
          at: [bx + bw / 2, py + bw / 2 + 16],
          size: 18,
          fill: 'muted',
        });
      }
      const button = (
        x: number,
        y: number,
        w: number,
        id: string,
        label: string,
        move: Move | null,
        a11y: string | MiniA11y,
        main = false,
      ) => {
        shapes.push({
          rect: [x + 3, y, w - 6, 44, 10],
          fill: main ? 'ink' : move ? 'paper' : 'soft',
          line: move ? 'ink' : 'faint',
          width: 2.5,
        });
        shapes.push({
          text: label,
          at: [x + w / 2, y + 22],
          size: 17,
          fill: main ? 'paper' : move ? 'ink' : 'faint',
        });
        if (!move) return;
        spots.push({ id, r: [x, y, w, 44], label });
        moves.push({ to: `scene:${id}`, move, a11y });
      };
      button(bx, 202, bw / 2, 'undo', 'Undo', n ? edit(n - 1) : null, 'Undo the last move');
      button(bx + bw / 2, 202, bw / 2, 'reset', 'Restart', n ? edit(0) : null, {
        label: 'Start over',
        thing: 'reset',
      });
      if (over)
        button(
          bx,
          254,
          bw,
          'finish',
          'Finish',
          ['finish'],
          { label: `Finish in ${count(n)}`, thing: 'finish' },
          true,
        );
      else button(bx, 254, bw, 'hint', 'Hint', ['hint'], { label: 'Get a hint', thing: 'hint' });
    }
    const stuck = driving && !nine.some((c) => c.to >= 0);
    const prompt = result
      ? n <= par
        ? 'A perfect run'
        : `${n - par} over par`
      : over
        ? `${n - par} over par. Finish or go back`
        : n >= LIMIT
          ? 'That run is too long. Go back'
          : stuck
            ? 'Nowhere to go. Undo and brake sooner'
            : !n
              ? 'Pick an arrow to race to the top'
              : n === 1
                ? 'The ring keeps your speed'
                : n >= par
                  ? `Par is ${par}. Keep going or undo`
                  : 'Speed carries over. Brake for bends';
    return {
      score: `${n}/${par}`,
      prompt,
      a11y: {
        label: `${count(n)} made, par ${par}. ${over ? (n <= par ? 'A perfect run' : `${n - par} over par`) : `Your racer is at ${where(here.at)}, speed ${speed(here.dr, here.dc)}${stuck ? ', with nowhere to go' : ''}`}`,
        about: result
          ? []
          : [
              `reach row 1, in ${span(map, 0)}, in the fewest moves`,
              'each move repeats the last, changed by up to one dot each way',
              `top speed is ${TOP} dots each way`,
              'stay on the road',
            ],
      },
      parts: [
        { a11y: 'Race course', scene: { width, height: H * S, accent: 'clay', shapes, spots } },
      ],
      moves,
    };
  },
});
