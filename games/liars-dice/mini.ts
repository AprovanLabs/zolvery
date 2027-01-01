import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
} from 'zolvery';
import { type Bid, countOf, counts, FACES, least, sum, top, type View } from './rules';

const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six'];
const many = (f: number) => (f === 6 ? 'sixes' : `${WORDS[f]}s`);
const say = (c: number, f: number) => `${c} ${c === 1 ? WORDS[f] : many(f)}`;
const short = (b: { count: number; face: number }) => `${b.count} × ${b.face}`;
const dice = (n: number) => `${n} ${n === 1 ? 'die' : 'dice'}`;
const RIVALS = ['You', 'Ada', 'Bo'];
/** The most choices a menu shows. */
const MENU = 8;

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
};

const art = Object.fromEntries(
  [1, 2, 3, 4, 5, 6].map((f) => [
    `die${f}`,
    [
      { rect: [6, 6, 88, 88, 18] as [number, number, number, number, number] },
      ...PIPS[f].map(([x, y]) => ({
        circle: [50 + x * 23, 50 + y * 23, 9] as [number, number, number],
        paint: 'detail' as const,
      })),
    ],
  ]),
);

const W = 300;

function canvas() {
  const shapes: MiniShape[] = [];
  const spots: MiniSpot[] = [];
  const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
    shapes.push({ text: t, at: [x, y], size, fill });
  const die = (f: number, x: number, y: number, size: number, held = false) =>
    shapes.push({ piece: { art: `die${f}`, tone: held ? 'hold' : 'light' }, at: [x, y], size });
  const box = (r: [number, number, number, number], fill: MiniPaint = 'paper', line?: MiniPaint) =>
    shapes.push({
      rect: [r[0] + 2, r[1] + 2, r[2] - 4, r[3] - 4, 8],
      fill,
      ...(line ? { line, width: 2 } : {}),
    });
  const spot = (id: string, r: [number, number, number, number], label: string, a11y?: MiniA11y) =>
    spots.push({ id, r, label, ...(a11y ? { a11y } : {}) });
  const part = (id: string, height: number, a11y: string | MiniA11y): MiniPart => ({
    id,
    a11y,
    scene: { width: W, height: Math.max(height, W / 4), shapes, spots },
  });
  return { shapes, text, die, box, spot, part };
}

const range = (a: number, b: number) =>
  Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

export default defineMini<View>({
  order: 16,
  scored: true,
  accent: 'stone',
  watch: false,
  art,
  things: {
    call: {
      icon: 'challenge',
      aliases: ['liar', 'call', 'challenge', 'doubt it', 'I doubt it', 'bluff'],
    },
    bid: { icon: 'bid', aliases: ['bet'] },
    raise: { icon: 'bid', aliases: ['raise', 'bet'] },
    next: { aliases: ['ready', 'continue'] },
  },
  view(v, { me, myTurn, result, watching }) {
    const who = (i: number) => (v.solo && i > 0 ? RIVALS[i] : `{${i}}`);
    const whose = (i: number) => (v.solo && i > 0 ? `${RIVALS[i]}'s` : `{${i}'s}`);
    const does = (i: number, mine: string, theirs: string) =>
      v.solo && i > 0 ? `${RIVALS[i]} ${theirs}` : `{${i}} {${i}:${mine}|${theirs}}`;
    const all = sum(v.left);
    const now = top(v);
    const seated = !watching;
    const bar = v.solo ? { score: dice(v.left[0]) } : {};
    // Everyone in turn order, ending with this player.
    const order = v.left.map((_, k) => (seated ? (me + 1 + k) % v.left.length : k));
    const mark = (c: ReturnType<typeof canvas>, i: number, x: number, y: number) => {
      if (v.solo) c.text(RIVALS[i], x + 10, y, 14);
      else c.shapes.push({ piece: { seat: i }, at: [x, y], size: 28 });
    };

    const sh = v.shown;
    if (sh) {
      const { bid, found, loser, caller } = sh;
      const holds = found >= bid.count;
      const gone = !v.left[loser];
      const loss = gone
        ? does(loser, 'are out', 'is out')
        : does(loser, 'lose a die', 'loses a die');
      const there = `There ${found === 1 ? 'was' : 'were'} ${found}`;
      const rows = order.filter((i) => sh.dice[i].length);
      const c = canvas();
      const H = rows.length > 3 ? 32 : 40;
      const T = 44;
      c.text(`${bid.count} ×`, 70, 20, 22);
      c.die(bid.face, 112, 20, 42);
      c.box([150, 4, 112, 32], holds ? 'good' : 'bad', 'ink');
      c.text(`Found ${found}`, 206, 20, 16);
      const step = H + 2;
      const lead = v.solo ? 52 : 36;
      const wide = lead + v.start * step + 36;
      const left = (W - wide) / 2;
      const x0 = left + lead;
      rows.forEach((i, k) => {
        const y = T + k * H + H / 2;
        const d = sh.dice[i];
        mark(c, i, left + 14, y);
        d.forEach((f, j) => {
          const x = x0 + j * step + step / 2;
          const size = Math.min(H, step) + 2;
          c.die(f, x, y, size, counts(f, bid.face));
        });
        const n = countOf(d, bid.face);
        c.text(String(n), left + wide - 14, y, 17);
        c.spot(`p${i}`, [left, y - H / 2, wide, H], `${n} found`, {
          label: `${whose(i)} dice: ${d.join(', ')}`,
          about: [`${n} count${n === 1 ? 's' : ''}`, i === loser && (gone ? 'out' : 'loses a die')],
          value: n,
        });
      });
      const parts: MiniPart[] = [
        c.part('shown', T + rows.length * H, {
          label: `${who(caller)} called ${whose(bid.seat)} bluff. Bid ${say(bid.count, bid.face)}, found ${found}`,
        }),
      ];
      const moves: MiniMove[] = [];
      if (!result) {
        parts.push({
          id: 'act',
          a11y: 'Actions',
          choices: {
            items: [
              { id: 'next', label: myTurn ? 'Next round' : 'Waiting for others', main: true },
            ],
          },
        });
        if (myTurn) moves.push({ to: 'act:next', move: ['next'], a11y: 'Start the next round' });
      }
      return {
        ...bar,
        prompt: `${there}. ${loss}.`,
        a11y: {
          label: `${who(caller)} called ${whose(bid.seat)} bid of ${say(bid.count, bid.face)}. ${there}, so ${loss}`,
          about: [`${dice(all)} left in play`],
        },
        parts,
        moves,
      };
    }

    const mine = seated ? v.dice : [];
    const held = (f: number) => countOf(mine, f);
    const hand: MiniPart[] = mine.length
      ? [
          {
            a11y: {
              label: 'Your dice',
              about: [
                mine.includes(1) && 'ones are wild',
                now && `${held(now.face)} count as ${many(now.face)}`,
              ],
            },
            dice: {
              dice: mine,
              most: v.start,
              kept: now ? mine.flatMap((d, i) => (counts(d, now.face) ? [i] : [])) : undefined,
            },
          },
        ]
      : [];
    const earlier = v.bids.slice(-4, -1).map((b) => `${who(b.seat)} bid ${say(b.count, b.face)}`);
    const standing: MiniA11y = {
      label: `Round ${v.round}, ${dice(all)} in play. ${now ? `${who(now.seat)} bid ${say(now.count, now.face)}` : 'No bids yet'}`,
      about: [
        now && mine.length > 0 && `you hold ${held(now.face)}`,
        earlier.length > 0 && `before that: ${earlier.join(', ')}`,
        v.solo && `Ada has ${dice(v.left[1])}, Bo has ${dice(v.left[2])}`,
      ],
    };

    if (!myTurn || result) {
      const c = canvas();
      const lastBy = (i: number): Bid | undefined =>
        [...v.bids].reverse().find((b) => b.seat === i);
      const rows = order.filter((i) => v.left[i] && lastBy(i));
      const H = 32;
      const T = 56;
      if (now) {
        c.text(`${now.count} ×`, 124, 26, 30);
        c.die(now.face, 184, 26, 52);
      } else c.text('No bids yet', W / 2, 30, 18, 'muted');
      rows.forEach((i, k) => {
        const b = lastBy(i)!;
        const y = T + k * H + H / 2;
        c.box([50, y - H / 2, 200, H], b === now ? 'hold' : 'soft');
        mark(c, i, 80, y);
        c.text(short(b), 160, y, 16);
        c.spot(`p${i}`, [50, y - H / 2, 200, H], short(b), {
          label: `${who(i)} bid ${say(b.count, b.face)}`,
        });
      });
      return {
        ...bar,
        private: mine.length > 0,
        prompt: result
          ? 'The game ended early'
          : seated && !v.left[me]
            ? `You're out. ${who(v.turn)} is bidding`
            : now
              ? `${who(now.seat)} bid ${say(now.count, now.face)}`
              : `${does(v.turn, 'open', 'opens')} the bidding`,
        a11y: standing,
        parts: [
          ...hand,
          c.part(
            'table',
            T + rows.length * H,
            now ? `Current bid: ${say(now.count, now.face)}` : 'No bids yet',
          ),
        ],
      };
    }

    const open = FACES.filter((f) => least(now, f) <= all);
    const moves: MiniMove[] = [];
    const bidMove = (
      n: number,
      f: number,
      path: string[],
      more: Partial<MiniTap> = {},
    ): MiniTap => {
      const h = held(f);
      const need = n - h;
      return {
        ...(path.length === 1 ? { to: path[0] } : { path }),
        move: ['bid', [n, f]],
        ...more,
        a11y: {
          label: `Bid ${say(n, f)}`,
          thing: now ? 'raise' : 'bid',
          value: n,
          about: [
            `you hold ${h}`,
            need <= 0
              ? 'your own dice cover it'
              : need > all - mine.length
                ? `needs ${need} more, but only ${all - mine.length} are hidden`
                : `needs ${need} of the ${all - mine.length} hidden dice`,
            n === all && 'every die in play',
          ],
        },
      };
    };
    const menu = (ns: number[], f: number, path: string[], ask?: string) => {
      for (const n of ns)
        moves.push(
          bidMove(n, f, path, {
            ...(ns.length > 1 ? { label: `${n} × ${f}` } : {}),
            ...(ask ? { ask } : {}),
          }),
        );
    };

    const parts: MiniPart[] = [...hand];
    const c = canvas();
    const CW = W / 5;
    const H = 38;
    const T = 36;
    // Open near the count the full game suggests, keeping lower bids in reach.
    const base = now || all <= MENU + 2 ? 1 : Math.floor(all / 5);
    const from = (f: number) => Math.max(least(now, f), base);
    const rest = (f: number) => {
      const lo = least(now, f);
      const s = from(f);
      return [...range(s + 2, all), ...range(lo, s - 1).reverse()];
    };
    const shared = open.some((f) => rest(f).length > MENU);
    const cell = (i: number, k: number): [number, number, number, number] => [
      i * CW,
      T + k * H,
      CW,
      H,
    ];
    const button = (r: [number, number, number, number], t: string) => {
      c.box(r, 'paper', 'ink');
      c.text(t, r[0] + r[2] / 2, r[1] + r[3] / 2, 15);
    };
    FACES.forEach((f, i) => {
      const x = i * CW;
      if (shared && open.includes(f)) {
        c.box([x, 0, CW, T], 'soft');
        c.spot(`f${f}`, [x, 0, CW, T], many(f), { label: `Bid on ${many(f)}` });
      }
      c.die(f, x + CW / 2, T / 2, T);
      for (let k = 0; k < (shared ? 2 : 3); k++) {
        const n = from(f) + k;
        const r = cell(i, k);
        if (n > all) {
          c.box(r, 'soft');
          continue;
        }
        const id = `b${f}x${k}`;
        const more = k === 2 ? rest(f) : [n];
        if (more.length === 1) {
          button(r, `${more[0]}×${f}`);
          c.spot(id, r, `${more[0]} × ${f}`, { label: say(more[0], f) });
          moves.push(bidMove(more[0], f, [`bids:${id}`]));
        } else {
          const t = base > 1 ? 'More' : `${n}×${f}+`;
          button(r, t);
          c.spot(id, r, t, { label: `More bids on ${many(f)}` });
          menu(more, f, [`bids:${id}`]);
        }
      }
    });
    if (shared) {
      // Too many bids for one menu: choose a span of counts, then a face.
      const every = [...new Set(open.flatMap(rest))].sort((p, q) => p - q);
      const split = (ns: number[]) => {
        const k = Math.ceil(ns.length / MENU);
        const size = Math.ceil(ns.length / Math.max(1, k));
        return range(0, k - 1).map((g) => ns.slice(g * size, (g + 1) * size));
      };
      const spans = [
        ...split(every.filter((n) => n < base)),
        ...split(every.filter((n) => n >= base)),
      ];
      const gw = W / spans.length;
      spans.forEach((span, g) => {
        const a = span[0];
        const z = span[span.length - 1];
        const t = a === z ? `${a}` : `${a}–${z}`;
        const r: [number, number, number, number] = [g * gw, T + 2 * H, gw, H];
        button(r, spans.length > 3 ? t : `${t} dice`);
        c.spot(`g${g}`, r, `${t} dice`, {
          label: a === z ? `Bids of ${dice(a)}` : `Bids of ${a} to ${z} dice`,
        });
        for (const f of open) {
          const ns = rest(f)
            .filter((n) => n >= a && n <= z)
            .sort((p, q) => p - q);
          if (ns.length) menu(ns, f, [`bids:g${g}`, `bids:f${f}`], `Which face for ${t}?`);
        }
      });
    }
    const y = T + 3 * H + 4;
    const x = v.solo ? 150 : 0;
    const r: [number, number, number, number] = [x, y, W - x, 40];
    if (v.solo)
      [1, 2].forEach((i, k) => {
        const q: [number, number, number, number] = [k * 75, y, 75, 40];
        c.box(q, 'soft');
        c.text(RIVALS[i], q[0] + 37, y + 13, 11, 'muted');
        c.text(
          v.left[i] ? dice(v.left[i]) : 'Out',
          q[0] + 37,
          y + 27,
          14,
          v.left[i] ? 'ink' : 'muted',
        );
        c.spot(`p${i}`, q, `${RIVALS[i]} ${v.left[i]}`, {
          label: v.left[i] ? `${RIVALS[i]} has ${dice(v.left[i])} left` : `${RIVALS[i]} is out`,
        });
      });
    c.box(r, now ? 'ink' : 'soft');
    c.text('Call bluff', x + r[2] / 2, y + 20, 16, now ? 'paper' : 'muted');
    if (now) c.spot('call', r, 'Call bluff', { label: 'Call bluff' });
    parts.push(c.part('bids', y + 40, 'Bids'));
    if (now) {
      const h = held(now.face);
      moves.push({
        to: 'bids:call',
        move: ['call'],
        a11y: {
          label: `Call ${whose(now.seat)} bluff`,
          thing: 'call',
          about: [
            `they bid ${say(now.count, now.face)}`,
            `you hold ${h}`,
            `you lose a die if there are ${now.count} or more`,
          ],
        },
      });
    }

    return {
      ...bar,
      private: true,
      prompt: !now
        ? 'Open with a bid. Ones are wild'
        : open.length
          ? `${who(now.seat)} bid ${say(now.count, now.face)}`
          : `${who(now.seat)} bid ${say(now.count, now.face)}. No higher bid`,
      a11y: standing,
      parts,
      moves,
    };
  },
});
