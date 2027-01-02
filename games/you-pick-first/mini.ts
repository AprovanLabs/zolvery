import {
  defineMini,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type Move,
  miniGrid,
} from 'zolvery';
import {
  DRAW,
  KINDS,
  over,
  PRIZE,
  plus,
  ROUNDS,
  rows,
  SIZE,
  type State,
  score,
  splits,
  splitter,
  worth,
} from './rules';

const NAMES = ['circle', 'triangle', 'square', 'star'];
const SIDES = ['left', 'right'];

const count = (n: number, k: number) => `${n} ${NAMES[k]}${n === 1 ? '' : 's'}`;
const pts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`;
function list(t: readonly number[]) {
  const c = plus([0, 0, 0, 0], t);
  const parts = KINDS.flatMap((k) => (c[k] ? [count(c[k], k)] : []));
  return parts.length > 1
    ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
    : parts[0];
}
const gain = (held: number[], t: number[]) => score(plus(held, t)) - score(held);
const rest = (draw: number[], at: number[]) => draw.filter((_, i) => !at.includes(i));

const star = (x: number, y: number, r: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = (i * Math.PI) / 5 - Math.PI / 2;
    const d = i % 2 ? r * 0.48 : r;
    return [
      Math.round((x + d * Math.cos(a)) * 10) / 10,
      Math.round((y + r * 0.08 + d * Math.sin(a)) * 10) / 10,
    ];
  }).flat();

/** One shape of a kind, drawn in a scene. */
function figure(
  k: number,
  x: number,
  y: number,
  r: number,
  fill: MiniPaint,
  line: MiniPaint = 'ink',
): MiniShape {
  const look = { fill, line, width: r > 10 ? 2 : line === 'muted' ? 1 : 1.3 };
  if (k === 0) return { circle: [x, y, r * 0.9], ...look };
  if (k === 1)
    return { path: [x, y - r, x + r, y + r * 0.8, x - r, y + r * 0.8], closed: true, ...look };
  if (k === 2) return { rect: [x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7, r * 0.2], ...look };
  return { path: star(x, y, r * 1.1), closed: true, ...look };
}

const W = 296;
const ROW = 28;

export default defineMini<State>({
  scored: true,
  watch: false,
  art: {
    circle: [{ circle: [50, 50, 34] }],
    triangle: [{ d: 'M50 14L88 82H12Z' }],
    square: [{ rect: [18, 18, 64, 64, 8] }],
    star: [
      {
        d: `M${star(50, 50, 42)
          .join(' ')
          .replace(/^(\S+ \S+) /, '$1L')}Z`,
      },
    ],
  },
  things: {
    ...Object.fromEntries(
      KINDS.map((k) => [
        NAMES[k],
        { label: NAMES[k], about: [`${SIZE[k]} ${NAMES[k]}s score ${PRIZE[k]}`] },
      ]),
    ),
    take: { icon: 'choose', aliases: ['pick', 'choose', 'keep'] },
    split: { icon: 'build', aliases: ['divide', 'offer', 'separate'] },
  },
  view(s, { me, myTurn, result }) {
    const { held, draw, piles, next, last, round } = s;
    const them = 1 - me;
    const by = splitter(round);
    const done = over(s);

    // One row per kind, as in the full game: yours on the left, theirs on the right.
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const fresh = [0, 1].map((seat) =>
      last
        ? plus([0, 0, 0, 0], last.piles[seat === last.by ? 1 - last.took : last.took])
        : [0, 0, 0, 0],
    );
    for (const k of KINDS) {
      const y = k * ROW + ROW / 2;
      shapes.push({ rect: [W / 2 - 17, y - 11, 34, 22, 7], fill: 'soft' });
      shapes.push({ text: String(PRIZE[k]), at: [W / 2, y], size: 15, fill: 'ink' });
      spots.push({
        r: [W / 2 - 17, y - 13, 34, 26],
        label: `${SIZE[k]} ${NAMES[k]}s score ${PRIZE[k]}`,
        a11y: { label: `${SIZE[k]} ${NAMES[k]}s score ${PRIZE[k]} points`, value: PRIZE[k] },
      });
      for (const [seat, d] of [
        [me, -1],
        [them, 1],
      ]) {
        const n = held[seat][k];
        const size = SIZE[k];
        const full = rows(n, k);
        const got = worth(n, k);
        // A set just filled stays on show.
        const shown = n > 0 && n % size === 0 && (result || fresh[seat][k]) ? size : n % size;
        for (let j = 0; j < size; j++) {
          const x = W / 2 + d * (32 + j * 17);
          const on = j < shown;
          shapes.push(figure(k, x, y, 7.5, on ? seat : 'paper', on ? 'ink' : 'muted'));
        }
        if (got)
          shapes.push({ text: String(got), at: [W / 2 + d * 132, y], size: 15, fill: 'ink' });
        const part = n % size;
        spots.push({
          r: [d < 0 ? 0 : W / 2 + 20, y - 13, W / 2 - 20, 26],
          label: `${NAMES[k]}s: ${part} of ${size}`,
          a11y: {
            label: `{${seat}'s} ${NAMES[k]}s: ${part} of ${size} toward a set`,
            about: [full > 0 && `${full} full, worth ${pts(got)}`],
            value: n,
          },
        });
      }
    }
    let height = ROW * 4;
    if (!result) {
      const y = height + 14;
      shapes.push({ path: [8, height + 1, W - 8, height + 1], line: 'faint', width: 1 });
      shapes.push({ text: `Split ${round + 1}/${ROUNDS}`, at: [44, y], size: 13, fill: 'muted' });
      if (next.length) {
        shapes.push({ text: 'Next', at: [W - 112, y], size: 13, fill: 'muted' });
        next.forEach((k, i) => {
          shapes.push(figure(k, W - 80 + i * 21, y, 8, 'paper'));
        });
      } else shapes.push({ text: 'Last one', at: [W - 40, y], size: 13, fill: 'muted' });
      spots.push({
        r: [0, height, W, 26],
        label: `Split ${round + 1} of ${ROUNDS}`,
        a11y: {
          label: `Split ${round + 1} of ${ROUNDS}`,
          about: [next.length ? `next split: ${list(next)}` : 'this is the last split'],
        },
      });
      height += 26;
    }
    const sets: MiniPart = { id: 'sets', a11y: 'Sets', scene: { width: W, height, shapes, spots } };

    let news = '';
    let short = '';
    if (last) {
      const who = 1 - last.by;
      const got = last.piles[last.took];
      const before = held[who].slice();
      for (const k of got) before[k]--;
      const won = gain(before, got);
      news = `{${who}} took ${list(got)}${won ? ` for ${pts(won)}` : ''}. `;
      short = won ? `{${who}} scored ${won}. ` : '';
    }

    if (result)
      return {
        prompt: '',
        a11y: `${news}${done ? `All ${ROUNDS} splits played` : 'The match ended early'}`,
        parts: [sets],
      };

    const parts: MiniPart[] = [sets];
    const moves: MiniMove[] = [];
    let prompt = '';
    let now: string;

    if (piles) {
      const offer: MiniShape[] = [];
      const picks: MiniSpot[] = [];
      for (const p of [0, 1]) {
        const x = p * 152;
        const c = x + 72;
        offer.push({
          rect: [x + 2, 2, 140, 80, 12],
          fill: myTurn ? 'paper' : 'soft',
          line: myTurn ? 'ink' : 'faint',
          width: 2,
        });
        const t = piles[p];
        t.forEach((k, j) => {
          offer.push(figure(k, c + (j - (t.length - 1) / 2) * 40, 30, 15, 'paper'));
        });
        const gains = [me, them].filter((seat) => gain(held[seat], t));
        gains.forEach((seat, j) => {
          const gx = c + (j - (gains.length - 1) / 2) * 52;
          offer.push({ rect: [gx - 22, 54, 44, 21, 10], fill: seat, line: 'ink', width: 1.3 });
          offer.push({ text: `+${gain(held[seat], t)}`, at: [gx, 65], size: 14, fill: 'ink' });
        });
        if (!gains.length && myTurn)
          offer.push({ text: 'Take', at: [c, 65], size: 14, fill: 'muted' });
        picks.push({
          id: SIDES[p],
          r: [x + 2, 2, 140, 80],
          label: `${SIDES[p]} pile`,
          a11y: {
            label: `${SIDES[p]} pile: ${list(t)}`,
            about: [me, them].map((seat) => {
              const g = gain(held[seat], t);
              return g > 0 && `scores ${pts(g)} for {${seat}}`;
            }),
          },
        });
      }
      parts.push({
        id: 'piles',
        a11y: 'Piles',
        scene: { width: W, height: 84, shapes: offer, spots: picks },
      });
      const gains = piles.map((t) => gain(held[me], t));
      now = `Left pile: ${list(piles[0])}. Right pile: ${list(piles[1])}`;
      if (myTurn) {
        prompt = 'Pick a pile to keep';
        for (const p of [0, 1]) {
          const gift = gain(held[them], piles[1 - p]);
          moves.push({
            to: `piles:${SIDES[p]}`,
            move: ['take', p] as Move,
            a11y: {
              label: `Take the ${SIDES[p]} pile: ${list(piles[p])}`,
              thing: 'take',
              value: gains[p],
              about: [
                gains[p] ? `scores ${pts(gains[p])} now` : 'fills no set now',
                `{${them}} {${them}:get|gets} ${list(piles[1 - p])}${gift ? ` for ${pts(gift)}` : ''}`,
              ],
            },
          });
        }
      } else prompt = `{${them}} {${them}:are|is} picking`;
    } else {
      parts.push({
        id: 'draw',
        a11y: 'Shapes to split',
        ...miniGrid(1, DRAW, (i) => ({
          piece: { art: NAMES[draw[i]] },
          a11y: { label: NAMES[draw[i]], thing: NAMES[draw[i]] },
        })),
      });
      now = `Shapes to split: ${list(draw)}`;
      if (myTurn) {
        prompt = `${short}Pick shapes for one pile`;
        // Either side of a split may be the one picked, unless both are alike.
        const ways = splits(draw).flatMap((a) =>
          list(a.map((i) => draw[i])) === list(rest(draw, a))
            ? [a]
            : [a, draw.map((_, i) => i).filter((i) => !a.includes(i))],
        );
        moves.push({
          pick: {
            submit: 'offer:split',
            min: 1,
            max: DRAW - 1,
            a11y: { label: 'Split into two piles', thing: 'split' },
            alike: KINDS.map((k) => draw.flatMap((v, i) => (v === k ? [`draw:${i}`] : []))).filter(
              (l) => l.length > 1,
            ),
            sets: ways.map((at) => {
              const [a, b] = [at.map((i) => draw[i]), rest(draw, at)];
              const [x, y] = [gain(held[me], a), gain(held[me], b)];
              const [u, v] = [gain(held[them], a), gain(held[them], b)];
              return {
                set: at.map((i) => `draw:${i}`),
                move: ['split', at] as Move,
                a11y: {
                  label: `Split off ${list(a)}`,
                  about: [
                    `other pile: ${list(b)}`,
                    (x || y) > 0 && `you would score ${x} or ${y}`,
                    (u || v) > 0 && `{${them}} would score ${u} or ${v}`,
                  ],
                },
              };
            }),
          },
        });
      } else prompt = `{${by}} {${by}:are|is} splitting`;
      parts.push({
        id: 'offer',
        choices: { items: [{ id: 'split', label: 'Offer piles', main: true }] },
      });
    }

    return {
      prompt,
      a11y: {
        label: `${piles ? '' : news}Split ${round + 1} of ${ROUNDS}. ${now}`,
        about: [next.length ? `next split: ${list(next)}` : 'this is the last split'],
      },
      parts,
      moves,
    };
  },
});
