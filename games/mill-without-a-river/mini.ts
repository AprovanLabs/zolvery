import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type Move,
  ORTHO,
  type Steps,
} from 'zolvery';
import {
  clueCount,
  crossed,
  divided,
  fitted,
  headOf,
  isSea,
  landed,
  options,
  pathOf,
  problem,
  shapeOf,
  turned,
  type Valley,
  wheelOf,
} from './valley';

const edit = (keep: number, more: number[] = []): Move => ['step', [[keep, more]]];
const WAYS = ['up', 'right', 'down', 'left'] as const;
const SIDES = ['top', 'right', 'bottom', 'left'];
const MARKS = ['circle', 'triangle', 'square', 'diamond'];
const LAND: MiniPaint[] = ['paper', 'tint', 'accent', 'muted', 'deep'];
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const S = 44;

export default defineMini<Valley & Steps<number>>({
  accent: 'sand',
  things: {
    spring: { label: 'spring', aliases: ['source', 'start'] },
    river: { label: 'river', aliases: ['stream', 'water'] },
    sea: { label: 'sea', aliases: ['ocean', 'end'] },
    bridge: { label: 'bridge', about: ['the river runs straight under it'] },
    mill: { label: 'mill', about: ['the river runs past its wheel'] },
    cottage: { label: 'cottage', aliases: ['house', 'home'] },
    flow: { icon: 'move', aliases: ['draw', 'go', 'move'] },
    hint: { about: ['draws a few squares for you'], aliases: ['help'], icon: 'choose' },
    reset: { about: ['clears the whole river'], aliases: ['reset', 'clear'], icon: 'undo' },
  },
  view(s, { result }) {
    const { rows, cols, heights, steps, spring } = s;
    const { g, all } = shapeOf(s);
    const n = steps.length;
    const path = pathOf(s);
    const head = headOf(s);
    const ended = landed(s);
    const ahead = result ? [] : options(s);
    const where = (i: number) => `row ${g.row(i) + 1}, column ${g.col(i) + 1}`;
    const side = (a: number, b: number) => WAYS[ORTHO.findIndex((d) => all.step(a, d) === b)];
    const shore = rows * S;
    const H = Math.max(shore + S, 6 * S);
    const mid = (i: number): [number, number] => [all.col(i) * S + S / 2, all.row(i) * S + S / 2];
    const state = (met: boolean) => (met ? 'fits' : ended ? 'missed' : 'not met yet');
    const tone = (met: boolean): MiniPaint => (met ? 'good' : ended ? 'bad' : 'paper');

    const shapes: MiniShape[] = [{ rect: [0, 0, cols * S, shore], fill: 'paper' }];
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; ) {
        const h = heights[g.at(r, c)];
        let e = c + 1;
        while (e < cols && heights[g.at(r, e)] === h) e++;
        if (h > 1) shapes.push({ rect: [c * S, r * S, (e - c) * S, S], fill: LAND[h - 1] });
        c = e;
      }
    // Contours where the land drops.
    for (const flat of [true, false]) {
      const lines = flat ? rows : cols;
      const len = flat ? cols : rows;
      for (let a = 1; a < lines; a++) {
        shapes.push({
          path: flat ? [0, a * S, cols * S, a * S] : [a * S, 0, a * S, shore],
          line: 'faint',
          width: 1,
        });
        let from = -1;
        for (let b = 0; b <= len; b++) {
          const on =
            b < len &&
            (flat
              ? heights[g.at(a - 1, b)] !== heights[g.at(a, b)]
              : heights[g.at(b, a - 1)] !== heights[g.at(b, a)]);
          if (on && from < 0) from = b;
          if (!on && from >= 0) {
            shapes.push({
              path: flat ? [from * S, a * S, b * S, a * S] : [a * S, from * S, a * S, b * S],
              line: 'muted',
              width: 3,
            });
            from = -1;
          }
        }
      }
    }
    shapes.push({ rect: [0, shore, cols * S, H - shore], fill: 0 });
    if (n) shapes.push({ path: path.flatMap(mid), line: 0, width: 16 });
    shapes.push({ circle: [...mid(spring), 13], fill: 0, line: 'ink', width: 2.5 });
    shapes.push({ circle: [...mid(spring), 5], fill: 'paper' });
    if (n && !ended) shapes.push({ circle: [...mid(head), 11], fill: 0, line: 'ink', width: 2.5 });
    for (const i of ahead)
      shapes.push({ circle: [...mid(i), 6], fill: isSea(s, i) ? 'paper' : 'ink' });

    const house = (x: number, y: number, fill: MiniPaint, k = 1) =>
      shapes.push({
        path: [
          x - 17 * k,
          y - 4 * k,
          x,
          y - 19 * k,
          x + 17 * k,
          y - 4 * k,
          x + 14 * k,
          y - 4 * k,
          x + 14 * k,
          y + 17 * k,
          x - 14 * k,
          y + 17 * k,
          x - 14 * k,
          y - 4 * k,
        ],
        closed: true,
        fill,
        line: 'ink',
        width: 2.5,
      });

    const said = new Map<number, { what: string; thing: string; about: string[] }>();
    said.set(spring, { what: 'spring', thing: 'spring', about: ['where the river starts'] });
    let missed = '';
    let todo = '';
    for (const b of s.bridges) {
      const met = crossed(s, b);
      const [x, y] = mid(b.at);
      const fill = tone(met);
      shapes.push({
        rect: b.down ? [x - 21, y - 9, 42, 18, 2] : [x - 9, y - 21, 18, 42, 2],
        fill,
        line: 'ink',
        width: 2.5,
      });
      for (const o of [-9, 0, 9])
        shapes.push({
          path: b.down ? [x + o, y - 9, x + o, y + 9] : [x - 9, y + o, x + 9, y + o],
          line: 'ink',
          width: 1.5,
        });
      said.set(b.at, {
        what: 'bridge',
        thing: 'bridge',
        about: [
          b.down ? 'for a river running up or down' : 'for a river running left or right',
          state(met),
        ],
      });
      if (!met) {
        missed ||= 'The river ran under every bridge';
        todo ||= 'Run straight under every bridge';
      }
    }
    for (const m of s.mills) {
      const met = turned(s, m);
      const [x, y] = mid(m.at);
      const [dr, dc] = ORTHO[m.side];
      house(x - dc * 6, y - dr * 6 + 1, tone(met), 0.72);
      const wx = x + dc * 20;
      const wy = y + dr * 20;
      shapes.push({ circle: [wx, wy, 9], fill: 'paper', line: 'ink', width: 3 });
      shapes.push({ path: [wx - 8, wy, wx + 8, wy], line: 'ink', width: 2 });
      shapes.push({ path: [wx, wy - 8, wx, wy + 8], line: 'ink', width: 2 });
      said.set(m.at, {
        what: 'mill',
        thing: 'mill',
        about: [`wheel on the ${SIDES[m.side]}, over ${where(wheelOf(s, m))}`, state(met)],
      });
      if (!met) {
        missed ||= 'The river ran past every mill wheel';
        todo ||= 'Run past the wheel side of every mill';
      }
    }
    s.pairs.forEach((p, k) => {
      const met = divided(s, p);
      p.forEach((i, j) => {
        const [x, y] = mid(i);
        house(x, y + 1, tone(met));
        const c = y + 7;
        const fill = 'ink';
        if (k === 0) shapes.push({ circle: [x, c, 7], fill });
        if (k === 1)
          shapes.push({ path: [x, c - 9, x + 9, c + 7, x - 9, c + 7], closed: true, fill });
        if (k === 2) shapes.push({ rect: [x - 7, c - 7, 14, 14], fill });
        if (k === 3)
          shapes.push({ path: [x, c - 9, x + 9, c, x, c + 9, x - 9, c], closed: true, fill });
        said.set(i, {
          what: `${MARKS[k]} cottage`,
          thing: 'cottage',
          about: [`on the other bank from its pair at ${where(p[1 - j])}`, state(met)],
        });
      });
      if (!met) {
        missed ||= `The ${MARKS[k]} cottages need opposite banks`;
        todo ||= 'Put matching cottages on opposite banks';
      }
    });
    shapes.push({
      path: [1, shore, 1, 1, cols * S - 1, 1, cols * S - 1, shore],
      line: 'muted',
      width: 2,
    });

    // Straight runs from the end of the river.
    const runs = new Map<number, number[]>();
    for (const first of ahead) {
      const d = ORTHO[WAYS.indexOf(side(head, first))];
      const run: number[] = [];
      for (
        let i = first;
        i >= 0 && !problem({ ...s, steps: [...steps, ...run] }, i);
        i = all.step(i, d)
      ) {
        run.push(i);
        runs.set(i, run.slice());
      }
    }
    const done = fitted(s);
    const total = clueCount(s);
    const wheels = new Set(s.mills.map((m) => wheelOf(s, m)));
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    const room = 76;
    const rank = (i: number) => (runs.has(i) ? 0 : said.has(i) ? 1 : path.includes(i) ? 2 : 3);
    const shown = new Set(
      g.cells
        .slice()
        .sort((a, b) => rank(a) - rank(b))
        .slice(0, room),
    );
    const flow = (to: string, run: number[]) => {
      const i = run[run.length - 1];
      const d = side(head, run[0]);
      const gain = fitted({ ...s, steps: [...steps, ...run] }) - done;
      moves.push({
        to,
        move: edit(n, run),
        a11y: {
          label: isSea(s, i)
            ? 'Flow into the sea'
            : run.length === 1
              ? `Flow ${d}`
              : `Flow ${d} ${run.length} squares`,
          thing: 'flow',
          icon: d,
          value: run.length,
          about: [
            run.length > 1 && isSea(s, i) && `${run.length} squares down`,
            !isSea(s, i) &&
              (heights[i] < heights[head]
                ? `downhill to height ${heights[i]}`
                : `level at height ${heights[i]}`),
            gain > 0 && `fits ${count(gain, 'more clue')}`,
            isSea(s, i) &&
              (done + gain === total
                ? 'solves the puzzle'
                : `leaves ${count(total - done - gain, 'clue')} unmet`),
          ],
        },
      });
    };
    for (const i of g.cells) {
      if (!shown.has(i)) continue;
      const k = path.indexOf(i);
      const b = said.get(i);
      const what = b?.what ?? (k >= 0 ? 'river' : 'land');
      const thing = b?.thing ?? (k >= 0 ? 'river' : undefined);
      const label = `${where(i).replace('r', 'R')}, ${what}`;
      spots.push({
        id: `c${i}`,
        r: [g.col(i) * S, g.row(i) * S, S, S],
        label,
        a11y: {
          label,
          ...(thing ? { thing } : {}),
          about: [
            `height ${heights[i]}`,
            ...(b?.about ?? []),
            wheels.has(i) && 'beside a mill wheel',
            k > 0 &&
              (i === head
                ? 'end of the river'
                : b
                  ? 'the river runs here'
                  : `square ${k} of the river`),
          ],
        },
      });
      const run = runs.get(i);
      if (run) flow(`scene:c${i}`, run);
      else if (k >= 0 && k < n && !result)
        moves.push({
          to: `scene:c${i}`,
          move: edit(k),
          a11y: {
            label: k ? `Cut the river back to ${where(i)}` : 'Cut the river back to the spring',
            icon: 'undo',
            about: [`removes ${count(n - k, 'square')}`],
          },
        });
    }
    const mouth = head + cols * (rows - all.row(head));
    const out = runs.get(mouth);
    spots.push({
      id: 'sea',
      r: [0, shore, cols * S, H - shore],
      label: 'Sea',
      a11y: {
        label: 'Sea',
        thing: 'sea',
        about: [ended ? `the river enters at column ${all.col(head) + 1}` : 'where the river ends'],
      },
    });
    if (out) flow('scene:sea', out);

    let width = cols * S;
    if (!result) {
      const bx = width + 14;
      const bw = 92;
      width = bx + bw + 3;
      shapes.push({ text: `${done} of ${total}`, at: [bx + bw / 2, 22], size: 22, fill: 'ink' });
      shapes.push({ text: 'clues fit', at: [bx + bw / 2, 46], size: 16, fill: 'muted' });
      const button = (
        k: number,
        id: string,
        label: string,
        move: Move | null,
        a11y: string | MiniA11y,
      ) => {
        const y = H - 2 - (3 - k) * 58 + 10;
        shapes.push({
          rect: [bx, y, bw, 48, 12],
          fill: move ? 'paper' : 'soft',
          line: move ? 'ink' : 'faint',
          width: 2.5,
        });
        shapes.push({
          text: label,
          at: [bx + bw / 2, y + 24],
          size: 18,
          fill: move ? 'ink' : 'faint',
        });
        if (!move) return;
        spots.push({ id, r: [bx, y, bw, 48], label });
        moves.push({ to: `scene:${id}`, move, a11y });
      };
      button(0, 'undo', 'Undo', n ? edit(n - 1) : null, 'Undo the last square');
      button(1, 'reset', 'Restart', n ? edit(0) : null, { label: 'Start over', thing: 'reset' });
      button(2, 'hint', 'Hint', ['hint'], { label: 'Get a hint', thing: 'hint' });
    }

    const prompt = result
      ? 'The water is back'
      : ended
        ? missed
        : !ahead.length
          ? 'Nowhere to flow from here. Undo'
          : !n
            ? 'Draw the river down to the sea'
            : done === total
              ? 'Every clue fits. Flow on to the sea'
              : n < 3
                ? 'Darker land is higher. Never go uphill'
                : todo;
    return {
      score: `${done}/${total}`,
      prompt,
      a11y: {
        label: result
          ? 'The water is back. Every clue fits'
          : `${done} of ${total} clues fit. ${ended ? `The river reached the sea. ${missed}` : `The river ends at ${where(head)}, height ${heights[head]}${ahead.length ? '' : ', with nowhere to flow'}`}`,
        about: result
          ? []
          : [
              'draw the river from the spring to the sea',
              'it never flows uphill',
              'it runs straight under bridges and past mill wheels',
              'matching cottages stand on opposite banks',
            ],
      },
      parts: [{ a11y: 'Valley', scene: { width, height: H, accent: 'sand', shapes, spots } }],
      moves,
    };
  },
});
