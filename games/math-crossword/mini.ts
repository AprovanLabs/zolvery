import {
  defineMini,
  type MiniPart,
  type MiniPlace,
  type MiniTap,
  type Move,
  miniSheet,
  type Sheet,
} from 'zolvery';
import { holds, type Puzzle, SAYS, type Sum, spare, TOP } from './sums';

const ART: Record<string, string> = { '+': 'plus', '-': 'minus', '*': 'times', '/': 'divide' };
const PLAIN: Record<string, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' };
const STEP = 1.5;

const said = (s: Sum, v: readonly number[]) => {
  const [a, b, c] = s.at.map((i) => v[i] || 'blank');
  return `${a} ${SAYS[s.op]} ${b} equals ${c}`;
};
const written = (s: Sum, v: readonly number[]) => {
  const [a, b, c] = s.at.map((i) => v[i]);
  return `${a} ${PLAIN[s.op]} ${b} = ${c}`;
};

export default defineMini<Puzzle & Sheet>({
  settings: { level: 'easy' },
  accent: 'sea',
  art: {
    plus: [{ d: 'M50 34V66M34 50H66', stroke: 6 }],
    minus: [{ d: 'M34 50H66', stroke: 6 }],
    times: [{ d: 'M38 38L62 62M62 38L38 62', stroke: 6 }],
    divide: [{ d: 'M34 50H66', stroke: 6 }, { circle: [50, 37, 4] }, { circle: [50, 63, 4] }],
    equals: [{ d: 'M35 43H65M35 57H65', stroke: 6 }],
  },
  things: {
    put: { icon: 'place', aliases: ['place', 'fill', 'enter'] },
    lift: { icon: 'undo', aliases: ['clear', 'remove', 'erase'] },
  },
  view(s, { result }) {
    const { rows, cols, sums, given, tiles, cells } = s;
    const through: Sum[][] = cells.map(() => []);
    for (const sum of sums) for (const i of sum.at) through[i].push(sum);
    const used = cells.flatMap((_, i) => (through[i].length ? [i] : []));
    const gaps = used.filter((i) => !given[i]);
    const wrong = new Set(s.wrong);
    const full = (sum: Sum) => sum.at.every((i) => cells[i]);
    const off = (sum: Sum) => full(sum) && !holds(sum, cells);
    const met = (sum: Sum) => full(sum) && holds(sum, cells);
    const spot = (i: number) => `row ${Math.floor(i / cols) + 1}, column ${(i % cols) + 1}`;
    const told = (i: number, v: readonly number[] = cells) =>
      through[i].map((sum) => `${said(sum, v)} ${sum.down ? 'down' : 'across'}`);
    const xy = (i: number): [number, number] => [
      0.5 + (i % cols) * STEP,
      0.5 + Math.floor(i / cols) * STEP,
    ];

    const at: [number, number][] = used.map(xy);
    const index = new Map(used.map((i, k) => [i, k]));
    const places: MiniPlace[] = used.map((i) => {
      const v = cells[i];
      const bad = !result && !!v && !given[i] && (wrong.has(i) || through[i].some(off));
      return {
        text: v ? String(v) : undefined,
        tint: given[i] ? undefined : through[i].every(met) ? 'good' : 'accent',
        alert: bad,
        a11y: {
          label: `${v || 'Empty gap'} in ${spot(i)}`,
          about: [given[i] ? 'given' : bad ? 'wrong' : v ? 'placed' : false, ...told(i)],
        },
      };
    });
    for (const sum of sums) {
      const [x, y] = xy(sum.at[0]);
      [ART[sum.op], 'equals'].forEach((art, k) => {
        if (at.length >= 120) return;
        const d = STEP * (k + 0.5);
        at.push(sum.down ? [x, y + d] : [x + d, y]);
        places.push({
          bare: true,
          piece: { art },
          a11y: k
            ? {
                label: `${said(sum, cells)} ${sum.down ? 'down' : 'across'}`,
                about: [!result && off(sum) && 'not true', !result && met(sum) && 'true'],
              }
            : { label: SAYS[sum.op] },
        });
      });
    }
    const parts: MiniPart[] = [
      {
        id: 'sums',
        a11y: 'Equations',
        track: {
          places: { width: 1 + (cols - 1) * STEP, height: 1 + (rows - 1) * STEP, at },
          cells: places,
          upright: true,
          marks: false,
        },
      },
    ];

    const left = spare(s, cells);
    const kinds = [...new Set(tiles)].slice(0, 40);

    const moves: MiniTap[] = [];
    const back: MiniTap[] = [];
    if (!result) {
      parts.push({
        id: 'tray',
        a11y: 'Tiles',
        keys: {
          layout: 'pad',
          bare: true,
          cols:
            kinds.length <= 7
              ? kinds.length
              : Math.ceil(kinds.length / Math.ceil(kinds.length / 8)),
          keys: kinds.map((v) => {
            const n = left.get(v) ?? 0;
            return {
              key: String(v),
              sub: n > 1 ? `x${n}` : undefined,
              off: !n,
              a11y: { label: `Tile ${v}`, value: v, about: [!n ? 'placed' : n > 1 && `${n} left`] },
            };
          }),
        },
      });
      const open = new Set(gaps);
      const fills = (v: number) =>
        (
          miniSheet(s, { most: TOP, open: (i) => open.has(i), next: () => v }).moves as MiniTap[]
        ).map((m) => [m.to as number, m.move as Move] as const);
      for (const [i, move] of fills(0))
        if (cells[i]) {
          const k = index.get(i)!;
          moves.push({
            from: k,
            to: k,
            move,
            ask: 'Pick a tile, or tap again to take it out',
            a11y: { label: `Take ${cells[i]} out of ${spot(i)}`, thing: 'lift', value: cells[i] },
          });
        }
      for (const v of kinds) {
        if (!left.get(v)) continue;
        for (const [i, move] of fills(v)) {
          const k = index.get(i)!;
          const key = `tray:${v}`;
          const after = cells.slice();
          after[i] = v;
          moves.push({
            from: k,
            to: key,
            move,
            ask: 'Pick a tile for this gap',
            a11y: {
              label: `Put ${v} in ${spot(i)}`,
              thing: 'put',
              value: v,
              about: [...told(i, after), cells[i] > 0 && `replaces ${cells[i]}`],
            },
          });
          back.push({
            from: key,
            to: k,
            move,
            ask: `Pick a gap for ${v}`,
            a11y: `Put ${v} in ${spot(i)}`,
          });
        }
      }
    }

    const filled = gaps.filter((i) => cells[i]).length;
    const miss = sums.find(off);
    return {
      score: `${filled}/${gaps.length}`,
      prompt: result
        ? ''
        : miss
          ? `${written(miss, cells)} isn't true`
          : filled === gaps.length
            ? 'Something is off'
            : 'Tap a gap, then a tile',
      a11y: {
        label: result ? 'Every equation is true' : `${filled} of ${gaps.length} tiles placed`,
        about: result
          ? []
          : [
              'place the tiles so every equation is true',
              'crossing equations share a number',
              filled < gaps.length &&
                `tiles left: ${kinds
                  .flatMap((v) => Array<number>(Math.max(0, left.get(v) ?? 0)).fill(v))
                  .slice(0, 22)
                  .join(', ')}`,
            ],
      },
      parts,
      moves: moves.concat(back).slice(0, 600),
      puzzle: miniSheet(s, { most: TOP, open: () => false, unit: { one: 'tile', many: 'tiles' } })
        .puzzle,
    };
  },
});
