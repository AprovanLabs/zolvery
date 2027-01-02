import {
  defineMini,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  miniSheet,
  type Sheet,
} from 'zolvery';
import { received, routeOf, routes, type Town } from './post';

const WAYS = ['up', 'right', 'down', 'left'] as const;
const STEP = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const U = 40;
const miles = (n: number) => `${n} ${n === 1 ? 'mile' : 'miles'}`;

export default defineMini<Town & Sheet>({
  settings: { level: 'easy' },
  accent: 'clay',
  watch: false,
  things: {
    send: { icon: 'move', aliases: ['deliver', 'post', 'mail', 'ship'] },
    back: { icon: 'undo', aliases: ['take back', 'cancel'] },
  },
  view(s, { result }) {
    const { size, houses, clues, cells } = s;
    const all = routes(s);
    const sent = houses.map((c, h) => routeOf(all, h, cells[c]));
    const got = received(s, all, cells);
    const done = sent.filter(Boolean).length;
    const full = done === houses.length;
    const wrong = new Set(result ? [] : s.wrong);
    const over = (h: number) =>
      !result && clues[h] >= 0 && (got[h] > clues[h] || (full && got[h] !== clues[h]));
    const row = (h: number) => Math.floor(houses[h] / size);
    const col = (h: number) => houses[h] % size;
    const spot = (h: number) => `row ${row(h) + 1}, column ${col(h) + 1}`;
    const name = (h: number) => (clues[h] >= 0 ? `house ${clues[h]}` : 'house');
    const mid = (h: number) => [col(h) * U + U / 2, row(h) * U + U / 2];

    const side = size * U;
    const shapes: MiniShape[] = [{ rect: [0, 0, side, side, 8], fill: 'soft' }];
    const lines: number[] = [];
    for (let k = 1; k < size; k++) lines.push(k * U, 0, k * U, side, k * U + U, side, k * U + U, 0);
    shapes.push({ path: lines.slice(0, -4), line: 'faint', width: 1 });
    const flat: number[] = [];
    for (let k = 1; k < size; k++) flat.push(0, k * U, side, k * U, side, k * U + U, 0, k * U + U);
    shapes.push({ path: flat.slice(0, -4), line: 'faint', width: 1 });

    sent.forEach((r, h) => {
      if (!r) return;
      const [dx, dy] = STEP[r.dir];
      const off = sent[r.to]?.to === h ? 5 : 0;
      const [x, y] = mid(h);
      const [ex, ey] = mid(r.to);
      const inset = 15;
      const ax = x + dx * inset - dy * off;
      const ay = y + dy * inset + dx * off;
      const bx = ex - dx * inset - dy * off;
      const by = ey - dy * inset + dx * off;
      const paint: MiniPaint = wrong.has(houses[h]) || over(r.to) ? 'bad' : 'deep';
      const tip = Math.min(7, r.far * U - 2 * inset);
      const hx = bx - dx * tip;
      const hy = by - dy * tip;
      shapes.push({ path: [ax, ay, hx, hy], line: paint, width: 3 });
      shapes.push({
        path: [bx, by, hx - dy * 5, hy + dx * 5, hx + dy * 5, hy - dx * 5],
        closed: true,
        fill: paint,
      });
    });

    const spots: MiniSpot[] = houses.map((c, h) => {
      const [x, y] = mid(h);
      const clue = clues[h];
      const r = sent[h];
      const bad = wrong.has(c) || over(h);
      const good = !!result || (clue >= 0 && got[h] === clue);
      shapes.push({
        rect: [x - 15, y - 15, 30, 30, 7],
        fill: bad ? 'bad' : good ? 'good' : r ? 'tint' : 'paper',
        line: bad || good ? undefined : 'deep',
        width: 2,
      });
      if (clue >= 0) {
        const part = !result && !good && clue > 0 && got[h] > 0;
        shapes.push({
          text: String(clue),
          at: [x, part ? y - 4 : y],
          size: 16,
          fill: bad || good ? 'paper' : 'ink',
        });
        if (part)
          shapes.push({
            text: String(got[h]),
            at: [x, y + 9],
            size: 9,
            fill: bad ? 'paper' : 'muted',
          });
      } else shapes.push({ art: 'house', at: [x, y], size: 22 });
      const label = `${name(h)[0].toUpperCase()}${name(h).slice(1)} in ${spot(h)}`;
      return {
        r: [x - U / 2, y - U / 2, U, U],
        label,
        a11y: {
          label,
          value: clue >= 0 ? clue : undefined,
          about: [
            r ? `sends ${WAYS[r.dir]} ${miles(r.far)}` : 'has sent nothing',
            clue >= 0 && !result && `gets ${got[h]} of ${miles(clue)}`,
            wrong.has(c) && 'wrong',
          ],
        },
      };
    });

    const moves: MiniTap[] = [];
    if (!result)
      houses.forEach((c, h) => {
        const now = sent[h];
        const ask = now ? 'Pick another house, or the same to take it back' : 'Pick a house';
        for (const r of all[h]) {
          const way = WAYS[r.dir];
          if (r === now) {
            moves.push({
              from: h,
              to: r.to,
              move: ['fill', [[c, 0]]],
              ask,
              a11y: { label: `Remove the parcel from ${spot(h)}`, thing: 'back' },
            });
            continue;
          }
          moves.push({
            from: h,
            to: r.to,
            move: ['fill', [[c, r.dir + 1]]],
            ask,
            a11y: {
              label: `Send ${way} from ${spot(h)}`,
              thing: 'send',
              value: r.far,
              about: [
                clues[h] >= 0 && `from the ${clues[h]}`,
                `${miles(r.far)} to ${clues[r.to] >= 0 ? `the ${clues[r.to]}` : 'a house without a number'}`,
                now && `now sends ${WAYS[now.dir]}`,
              ],
            },
          });
        }
      });

    const bad = houses.findIndex((_, h) => over(h));
    return {
      score: `${done}/${houses.length}`,
      prompt: result
        ? ''
        : bad >= 0
          ? `The ${clues[bad]} gets ${miles(got[bad])}`
          : done
            ? 'Numbers add up miles received'
            : 'Send one parcel from each house',
      a11y: {
        label: result ? 'Every parcel arrived' : `${done} of ${houses.length} parcels sent`,
        about: result
          ? []
          : [
              'each house sends one parcel straight to the first house that way',
              "a house's number is the total miles of the parcels it receives",
            ],
      },
      parts: [
        {
          a11y: 'Town',
          scene: { width: side, height: side, accent: 'clay', label: 'Town', shapes, spots },
        },
      ],
      moves,
      puzzle: miniSheet(s, {
        most: 4,
        open: () => false,
        unit: { one: 'parcel', many: 'parcels' },
      }).puzzle,
    };
  },
});
