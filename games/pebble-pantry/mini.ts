import { defineMini, type MiniPaint, type MiniShape, type MiniSpot, type MiniTap } from 'zolvery';
import {
  COMBO,
  drop,
  type Last,
  OTHER,
  pileOf,
  type Rack,
  rowHope,
  SAME,
  SIZE,
  type State,
  TURNS,
  total,
  turnOf,
  turnsLeft,
  VARIED,
  worthOf,
} from './rules';

const W = 296;
const H = 250;
const COLS = [0, 1, 2, 3];
const NAMES = ['circle', 'triangle', 'diamond'];
const PAINT: MiniPaint[] = ['ink', 'paper', 'accent'];
const count = (k: number, n: number) => `${n} ${NAMES[k]}${n === 1 ? '' : 's'}`;
const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
const earned = (l: Last) => worthOf(l.rows) - l.spilled;
const rowAt = (r: Rack, y: number) => r.flatMap((c) => (y < c.length ? [c[y]] : []));
const stack = (c: number[]) => (c.length ? c.map((k) => NAMES[k]).join(', ') : 'empty');
const rows = (n: number) => (n === 1 ? 'a row' : `${n} rows`);
const q = (v: number) => Math.round(v * 10) / 10;

function pebble(k: number, x: number, y: number, r: number): MiniShape {
  const look = { fill: PAINT[k], line: 'ink' as const, width: r > 7 ? 1.6 : 1 };
  const pts = (p: number[]) => p.map((v, i) => q((i % 2 ? y : x) + v * r));
  if (k === 0) return { circle: [q(x), q(y), q(r * 0.92)], ...look };
  if (k === 1) return { path: pts([0, -1, 1.05, 0.82, -1.05, 0.82]), closed: true, ...look };
  return { path: pts([0, -1.1, 1.1, 0, 0, 1.1, -1.1, 0]), closed: true, ...look };
}

function tell(l: Last) {
  const who = `{${l.seat}}`;
  const got = earned(l);
  if (l.rows.length) return `${who} cleared ${rows(l.rows.length)} for ${signed(got)}`;
  if (l.spilled) return `${who} spilled ${l.spilled} for ${signed(got)}`;
  return `${who} took ${count(l.shape, l.count)}`;
}

export default defineMini<State>({
  accent: 'sea',
  watch: false,
  things: {
    drop: { icon: 'place' },
    score: { icon: 'score' },
  },
  view(s, { me, myTurn, result, watching }) {
    const n = s.racks.length;
    const pile = pileOf(s);
    const last = s.last;
    const now = turnOf(s);
    const home = watching ? (result ? (last?.seat ?? 0) : now) : me;
    const rack = s.racks[home];
    const live = myTurn && !result && !watching;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [q(x), q(y)], size, fill });
    const source = (b: number) => (b === pile ? 'the pile' : `bowl ${b + 1}`);
    const heap = (b: number, skip = -1) =>
      s.bowls[b].flatMap((c, k) => (c && k !== skip ? [count(k, c)] : [])).join(' and ');

    // Bowls and the pile down the left.
    const bw = 126;
    const bh = 36;
    const gw = 40;
    s.bowls.forEach((bowl, b) => {
      const y = 1 + b * (bh + 2) + (b === pile ? 4 : 0);
      const used = !result && last && last.from === b && !last.refilled;
      shapes.push({
        rect: [1, y, bw, bh, b === pile ? 6 : 14],
        fill: b === pile ? 'tint' : total(bowl) ? 'paper' : 'soft',
        line: used ? last.seat : total(bowl) || b === pile ? 'ink' : 'faint',
        width: used ? 3 : 1.5,
      });
      if (!total(bowl)) {
        if (b === pile) text('Pile', 1 + bw / 2, y + bh / 2, 12, 'muted');
        return;
      }
      const kinds = bowl.flatMap((c, k) => (c ? [k] : []));
      const x0 = 1 + (bw - kinds.length * gw) / 2;
      kinds.forEach((k, j) => {
        const c = bowl[k];
        const x = x0 + j * gw;
        const cx = x + gw / 2;
        const cy = y + bh / 2;
        const at =
          c === 1
            ? [[0, 0]]
            : c === 2
              ? [
                  [-8, 0],
                  [8, 0],
                ]
              : [
                  [0, -7],
                  [-8.5, 7],
                  [8.5, 7],
                ];
        for (const [dx, dy] of at) shapes.push(pebble(k, cx + dx, cy + dy, c === 1 ? 10 : 7.4));
        spots.push({
          id: `b${b}${k}`,
          r: [x, y, gw, bh],
          label: `${count(k, c)} from ${source(b)}`,
          a11y: {
            value: c,
            about: [b === pile ? 'shared pile' : `the rest spills into the pile: ${heap(b, k)}`],
          },
        });
      });
    });

    // The rack on the right.
    const cell = 35;
    const rx = 136;
    const ry = 22;
    for (const x of COLS) {
      const c = rack[x];
      const cx = rx + x * cell;
      shapes.push({ rect: [cx + 1.5, ry, cell - 3, cell * SIZE, 6], fill: 'soft' });
      text(String(x + 1), cx + cell / 2, 11, 12, 'muted');
      c.forEach((k, y) => {
        const cy = ry + (SIZE - 1 - y) * cell + cell / 2;
        if (last && !result && last.seat === home && last.col === x) {
          const top = last.filled[x].length;
          const was = y + last.rows.length;
          if (was >= top - (last.count - last.spilled))
            shapes.push({ rect: [cx + 3, cy - cell / 2 + 2, cell - 6, cell - 4, 5], fill: 'tint' });
        }
        shapes.push(pebble(k, cx + cell / 2, cy, 12));
      });
      spots.push({
        id: `c${x}`,
        r: [cx, ry, cell, cell * SIZE],
        label: `Column ${x + 1}`,
        a11y: {
          label: `Column ${x + 1}, ${stack(c)}`,
          about: [
            c.length >= SIZE ? 'full' : `room for ${SIZE - c.length}`,
            c.length > 1 && 'listed from the bottom up',
          ],
        },
      });
    }
    const hopes: string[] = [];
    for (const y of COLS) {
      const row = rowAt(rack, y);
      if (!row.length) continue;
      text(
        String(rowHope(row)),
        rx + cell * SIZE + 10,
        ry + (SIZE - 1 - y) * cell + cell / 2,
        14,
        'muted',
      );
      hopes.push(String(rowHope(row)));
    }
    shapes.push({ rect: [rx + 2, ry + cell * SIZE + 4, cell * SIZE - 4, 5, 2.5], fill: home });
    const turnNo = Math.min(TURNS, Math.floor(s.moves / n) + 1);
    text(result ? 'Done' : `Turn ${turnNo}/${TURNS}`, rx + cell * 2, ry + cell * SIZE + 22, 13);

    // Scoring key and the other racks along the bottom.
    const by = 200;
    const key: [string, string][] = [
      ['1 shape', String(SAME)],
      ['3 shapes', String(VARIED)],
      ['2 shapes', String(OTHER)],
      ['2+ rows', `+${COMBO}`],
    ];
    key.forEach(([name, worth], i) => {
      const x = 33.5 + (i % 2) * 67;
      const y = by + 2 + Math.floor(i / 2) * 25;
      shapes.push({ rect: [x - 32.5, y, 65, 22, 6], fill: 'soft' });
      text(`${name}: ${worth}`, x, y + 11, 10.5, 'muted');
    });
    const rivals = s.racks.map((_, i) => i).filter((i) => i !== home);
    const small = 11;
    const span = small * SIZE;
    const each = (W - rx) / rivals.length;
    rivals.forEach((seat, j) => {
      const x0 = rx + j * each + (each - span) / 2;
      const y0 = by + 4;
      shapes.push({
        rect: [q(x0 - 1), y0 - 1, span + 2, span + 2, 3],
        fill: 'soft',
        line: seat,
        width: !result && now === seat ? 3 : 2,
      });
      s.racks[seat].forEach((c, x) => {
        c.forEach((k, y) => {
          shapes.push(
            pebble(k, x0 + x * small + small / 2, y0 + (SIZE - 1 - y) * small + small / 2, 4.3),
          );
        });
      });
      spots.push({
        r: [q(x0), y0, span, span],
        label: 'Another rack',
        a11y: {
          label: `{${seat}'s} rack`,
          about: s.racks[seat].some((c) => c.length)
            ? s.racks[seat].map((c, x) => `column ${x + 1}: ${stack(c)}`)
            : ['empty'],
        },
      });
    });

    const moves: MiniTap[] = [];
    if (live) {
      const open = COLS.filter((x) => rack[x].length < SIZE);
      s.bowls.forEach((bowl, b) => {
        bowl.forEach((c, k) => {
          if (!c) return;
          const tries = open.map((x) => drop(rack, x, k, c));
          const news = tries.flatMap((d, j) =>
            d.rows.length || d.spilled ? [`${open[j] + 1}: ${signed(d.gain)}`] : [],
          );
          const ask = news.length
            ? `Pick a column. ${news.join(', ')}`
            : `Drop ${count(k, c)} in a column`;
          open.forEach((x, j) => {
            const d = tries[j];
            const scored = d.rows.length > 0 || d.spilled > 0;
            moves.push({
              from: `scene:b${b}${k}`,
              to: `scene:c${x}`,
              move: ['take', { from: b, shape: k, col: x }],
              ask,
              a11y: {
                label: `Take ${count(k, c)} from ${source(b)} into column ${x + 1}`,
                thing: d.rows.length ? 'score' : 'drop',
                value: d.gain,
                about: [
                  d.rows.length > 0 &&
                    `clears ${rows(d.rows.length)}${d.rows.length > 1 ? ` with a ${COMBO} point bonus` : ''}`,
                  d.spilled > 0 && `spills ${d.spilled}`,
                  scored &&
                    `${d.gain < 0 ? 'costs' : 'scores'} ${Math.abs(d.gain)} point${Math.abs(d.gain) === 1 ? '' : 's'}`,
                ],
              },
            });
          });
        });
      });
    }

    const news = last ? tell(last) : '';
    const final = live && turnsLeft(s, now) === 1;
    return {
      prompt: result
        ? 'The pantry is closed'
        : final
          ? 'Last turn. Pick pebbles'
          : news || (live ? 'Pick pebbles to take' : ''),
      a11y: {
        label: result
          ? 'The pantry is closed'
          : `${last?.refilled ? 'Bowls refilled. ' : ''}Turn ${turnNo} of ${TURNS}${live ? '. Take pebbles of one shape and drop them in a column' : ''}`,
        about: [
          `full row: one shape ${SAME}, all three ${VARIED}, two shapes ${OTHER}`,
          `two or more rows at once earn ${COMBO} extra; each spilled pebble costs 1`,
          hopes.length > 0 && `most each row can score, from the bottom: ${hopes.join(', ')}`,
        ],
      },
      scores: s.scores,
      unit: 'points',
      parts: [
        { a11y: 'Pebble Pantry', scene: { width: W, height: H, accent: 'sea', shapes, spots } },
      ],
      moves,
    };
  },
});
