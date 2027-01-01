import {
  defineMini,
  type MiniPaint,
  type MiniPiece,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type PieceArt,
} from 'zolvery';
import { cellOf, choices, gain, lineup, SET, SIZES, type State, sets } from './rules';

const FINDS = [
  { id: 'coffee', one: 'coffee', many: 'coffees' },
  { id: 'book', one: 'book', many: 'books' },
  { id: 'icecream', one: 'ice cream', many: 'ice creams' },
];

const ART: Record<string, PieceArt> = {
  coffee: [
    { d: 'M66 46C92 44 92 72 64 70', stroke: 9 },
    { d: 'M14 38H70V60C70 74 60 82 48 82H36C24 82 14 74 14 60Z' },
    { d: 'M10 92H76', stroke: 8 },
    { d: 'M32 28C26 22 38 18 32 10M52 28C46 22 58 18 52 10', stroke: 7 },
  ],
  book: [
    { d: 'M45 28C35 20 21 18 8 21V77C21 74 35 76 45 84Z' },
    { d: 'M55 28C65 20 79 18 92 21V77C79 74 65 76 55 84Z' },
  ],
  icecream: [
    { d: 'M27 56H73L50 96Z' },
    { d: 'M40 66L58 74M36 60L54 82', paint: 'detail', stroke: 5 },
    { rect: [16, 38, 68, 14, 7] },
    { d: 'M18 42C14 30 24 22 32 22C34 10 44 6 50 6C58 6 66 10 68 22C76 22 86 30 82 42Z' },
  ],
};

const pts = (n: number) => (n === 1 ? '1 point' : `${n} points`);
const stops = (n: number) => (n === 1 ? '1 stop' : `${n} stops`);
const many = (k: number, n: number) => `${n} ${n === 1 ? FINDS[k].one : FINDS[k].many}`;
const loose = (f: number[]) => f.map((n) => n - sets(f));
const held = (f: number[]) =>
  loose(f)
    .map((n, k) => many(k, n))
    .join(', ');
const icon = (k: number): MiniPiece => ({ art: FINDS[k].id, tone: 'dark' });

const W = 296;
const BAR = 28;
const r1 = (v: number) => Math.round(v * 10) / 10;

export default defineMini<State>({
  scored: true,
  accent: 'sand',
  // A whole lane is too much to page through on a wrist.
  watch: false,
  art: ART,
  things: {
    coffee: { label: 'coffee', aliases: ['cup', 'cafe', 'espresso'] },
    book: { label: 'book', aliases: ['novel', 'bookshop'] },
    icecream: { label: 'ice cream', aliases: ['cone', 'gelato', 'scoop'] },
    set: {
      about: [`completes a set for ${SET} more`],
      aliases: ['complete the set', 'finish a set', 'bonus'],
      icon: 'score',
    },
    walker: { label: 'walker', aliases: ['stroller', 'piece'] },
  },
  view(s, ctx) {
    const { me, result } = ctx;
    const { walkers, last } = s;
    const n = s.worth.length;
    const { cols } = SIZES[s.points.length];
    const rows = n / cols;
    const mover = s.mover >= 0 && !result ? walkers[s.mover] : null;
    const open = ctx.myTurn && mover ? choices(s) : [];
    const order = result ? [] : lineup(s);

    const cw = W / cols;
    const ch = Math.min(48, 196 / rows);
    const top = BAR;
    const H = top + rows * ch + BAR;
    const mid = (i: number): [number, number] => {
      const c = cellOf(i, cols);
      return [r1(((c % cols) + 0.5) * cw), r1(top + (Math.floor(c / cols) + 0.5) * ch)];
    };
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];

    // The order of play, first to go on the left.
    const gap = 26;
    const x0 = W / 2 - ((order.length - 1) * gap) / 2;
    order.forEach((w, k) => {
      const at: [number, number] = [x0 + k * gap, 13];
      if (!k) shapes.push({ circle: [at[0], at[1], 12], fill: 'hold', line: 'ink', width: 1.5 });
      shapes.push({ piece: { seat: walkers[w].seat }, at, size: 21 });
    });

    // The lane winds under the stops.
    const along = (a: number, b: number) => {
      const out: number[] = [];
      for (let i = Math.max(0, a); i <= b; i++) out.push(...mid(i));
      return out;
    };
    shapes.push({ path: along(0, n - 1), line: 'faint', width: 12 });
    if (last && !result) {
      const path = along(last.from, last.to);
      if (path.length > 2) shapes.push({ path, line: walkers[last.walker].seat, width: 12 });
    }

    const standing = new Map<number, number>();
    walkers.forEach((w, i) => {
      if (w.at >= 0) standing.set(w.at, i);
    });
    const size = Math.min(cw, ch);
    s.worth.forEach((worth, i) => {
      const [x, y] = mid(i);
      const by = s.taken[i];
      const k = s.kinds[i];
      const f = FINDS[k];
      const w = standing.get(i);
      const r: [number, number, number, number] = [
        r1(x - cw / 2 + 4),
        r1(y - ch / 2 + 4),
        r1(cw - 8),
        r1(ch - 8),
      ];
      const where = `Stop ${i + 1}`;
      const box = (fill: MiniPaint, line?: MiniPaint, width?: number) =>
        shapes.push({ rect: [...r, 8], fill, line, width });
      if (w !== undefined) {
        const { left } = walkers[w];
        const now = w === s.mover && !!mover;
        const won = !!result && result.forfeit === undefined && result.winners.includes(by);
        const lit = now || won;
        box(lit ? 'hold' : 'soft', lit ? 'ink' : by, lit ? 2.2 : 3);
        shapes.push({
          piece: left ? { seat: by, label: String(left) } : { seat: by, shape: 'ring' },
          at: [x, y],
          size: size - 8,
        });
        spots.push({
          r,
          label: where,
          a11y: {
            label: `${where}, {${by}'s} walker`,
            thing: 'walker',
            about: [left ? `${stops(left)} left` : 'done', now && 'moves now'],
            value: left,
          },
        });
      } else if (by >= 0) {
        box(by);
        shapes.push({ rect: [r[0] + 5, r[1] + 5, r[2] - 10, r[3] - 10, 5], fill: 'paper' });
        shapes.push({ piece: icon(k), at: [x, y], size: size * 0.5 });
        spots.push({ r, label: where, a11y: `${where}, ${f.one} taken by {${by}}` });
      } else if (!mover || i < mover.at) {
        box('soft');
        shapes.push({ text: String(worth), at: [x, y], size: size * 0.36, fill: 'faint' });
        spots.push({
          r,
          label: where,
          a11y: {
            label: `${where}, ${f.one}, ${pts(worth)}`,
            thing: f.id,
            about: ['left behind'],
            value: worth,
          },
        });
      } else {
        const bonus = open.includes(i) && gain(s, me, i) > worth;
        box(bonus ? 'accent' : 'paper', 'ink', bonus ? 2.2 : 1.6);
        shapes.push({ piece: icon(k), at: [r1(x - r[2] * 0.2), y], size: r1(size * 0.52) });
        shapes.push({ text: String(worth), at: [r1(x + r[2] * 0.25), y], size: r1(size * 0.4) });
        spots.push({
          r,
          label: where,
          a11y: {
            label: `${where}, ${f.one}, ${pts(worth)}`,
            thing: f.id,
            about: [bonus && 'completes a set'],
            value: worth,
          },
        });
      }
    });

    // The player's finds toward the next set.
    const fy = H - 12;
    shapes.push({ piece: { seat: me }, at: [W / 2 - 96, fy], size: 20 });
    loose(s.finds[me]).forEach((v, k) => {
      const x = W / 2 - 58 + k * 66;
      shapes.push({ piece: icon(k), at: [x, fy], size: 22 });
      shapes.push({ text: String(v), at: [x + 20, fy], size: 16, fill: v ? 'ink' : 'faint' });
    });
    spots.push({
      r: [W / 2 - 110, fy - 11, 220, 22],
      label: 'Finds toward the next set',
      a11y: `{${me}'s} finds toward the next set: ${held(s.finds[me])}`,
    });

    const moves = open.map((to): MiniTap => {
      const f = FINDS[s.kinds[to]];
      const got = gain(s, me, to);
      const set = got > s.worth[to];
      const next = lineup(s, to)[0];
      return {
        to,
        move: ['walk', to],
        a11y: {
          label: `Take ${f.one} at stop ${to + 1}`,
          thing: set ? 'set' : f.id,
          icon: set ? 'score' : 'move',
          value: got,
          about: [
            `scores ${pts(got)}`,
            `${stops(to - Math.max(-1, mover!.at))} ahead`,
            next === undefined
              ? 'ends the stroll'
              : next === s.mover
                ? 'this walker goes again'
                : walkers[next].seat === me
                  ? 'your other walker goes next'
                  : `{${walkers[next].seat}} goes next`,
          ],
        },
      };
    });

    let news = '';
    if (last) {
      const by = walkers[last.walker].seat;
      const got = s.worth[last.to] + (last.set ? SET : 0);
      news = last.set
        ? `{${by}} made a set for +${got}.`
        : `{${by}} took ${FINDS[s.kinds[last.to]].one} for +${got}.`;
    }
    const final = mover?.left === 1;
    const ask = news
      ? `${news} ${final ? 'Last stop' : 'Pick a stop'}`
      : final
        ? 'Last stop for this walker'
        : 'Pick a stop ahead';
    return {
      prompt: result ? undefined : open.length ? ask : news,
      moves,
      parts: [{ a11y: 'Lane', scene: { width: W, height: H, accent: 'sand', shapes, spots } }],
      sides: s.points.map((_, seat) => ({
        seat,
        a11y: { about: [`${held(s.finds[seat])} toward the next set`] },
      })),
      a11y: {
        label: mover
          ? `{${mover.seat}'s} walker has ${stops(mover.left)} left.`
          : news || 'The stroll is over.',
        about: [
          !!last?.stranded.length && !!mover && 'a walker ran out of lane',
          `toward your next set: ${held(s.finds[me])}`,
          order.length > 1 &&
            `order of play: ${order
              .slice(0, 6)
              .map((w) => `{${walkers[w].seat}}`)
              .join(', ')}`,
          !result && `one of each find is worth ${SET} more`,
        ],
      },
    };
  },
});
