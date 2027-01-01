import {
  cardName,
  defineMini,
  isRed,
  MINI_SUITS,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type PlayingCard,
  rankLabel,
  rankValue,
  type Suit,
  suitName,
  suitOf,
} from 'zolvery';
import {
  after,
  LIMIT,
  left,
  ORDER,
  over,
  type Pick,
  points,
  ROUNDS,
  type State,
  suitIndex,
  totals,
} from './rules';

const low = (c: PlayingCard) => cardName(c).toLowerCase();
const ink = (s: Suit): MiniPaint => (isRed(s) ? 'deep' : 'ink');
const r1 = (n: number) => Math.round(n * 10) / 10;

const HEART = [
  0, 1, -0.55, 0.45, -0.95, 0, -1, -0.45, -0.75, -0.85, -0.35, -0.9, 0, -0.5, 0.35, -0.9, 0.75,
  -0.85, 1, -0.45, 0.95, 0, 0.55, 0.45,
];
const DIAMOND = [0, -1.05, 0.8, 0, 0, 1.05, -0.8, 0];

function suit(s: Suit, x: number, y: number, r: number, fill = ink(s)): MiniShape {
  if (!isRed(s)) return { piece: { mark: MINI_SUITS[s] }, at: [x, y], size: r1(r * 3.4) };
  const path = (s === 'H' ? HEART : DIAMOND).map((v, i) => r1((i % 2 ? y : x) + v * r));
  return { path, closed: true, smooth: s === 'H', fill };
}

// Places around a 6 by 4 frame, clockwise from the top left.
const [W, H, CW, CH] = [6, 4, 50, 60];
const FRAME: [number, number, number][] = [];
for (let c = 0; c < W - 1; c++) FRAME.push([c, 0, 0]);
for (let r = 0; r < H - 1; r++) FRAME.push([W - 1, r, 1]);
for (let c = W - 1; c > 0; c--) FRAME.push([c, H - 1, 2]);
for (let r = H - 1; r > 0; r--) FRAME.push([0, r, 3]);
const DIRS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

function effect(who: string, before: number, c: PlayingCard) {
  const now = before + rankValue(c);
  const s = suitName(suitOf(c));
  if (before > LIMIT) return `${who} ${s} are already bust`;
  if (now > LIMIT) return `busts ${who} ${s}, losing ${before}`;
  return `${who} ${s} go to ${now}`;
}

export default defineMini<State>({
  scored: true,
  accent: 'rose',
  watch: false,
  things: {
    take: { icon: 'draw', aliases: ['pick', 'grab', 'collect'] },
  },
  view(s, { me, myTurn, result, watching }) {
    const them = 1 - me;
    const open = left(s);
    const sums = totals(s);
    const closed = over(s);
    const last: Pick | undefined = s.picks[s.picks.length - 1];
    const can = myTurn && !closed && !result;

    const move = (at: number, to: string): MiniMove => {
      const c = s.ring[at];
      const g = s.ring[after(open, at)];
      return {
        to,
        move: ['take', c],
        a11y: {
          label: `Take the ${low(c)}`,
          thing: 'take',
          value: rankValue(c),
          about: [
            effect('your', sums[me][suitIndex(c)], c),
            `gives them the ${low(g)}`,
            effect('their', sums[them][suitIndex(g)], g),
            open.length === 2 && 'ends the round',
          ],
        },
      };
    };

    const busts = last
      ? [last.seat, 1 - last.seat].flatMap((seat) => {
          const c = s.ring[seat === last.seat ? last.at : last.gift];
          const t = sums[seat][suitIndex(c)];
          return t > LIMIT && t - rankValue(c) <= LIMIT
            ? [`{${seat}'s} ${suitName(suitOf(c))} busted`]
            : [];
        })
      : [];
    const news = last
      ? `{${last.seat}} took the ${low(s.ring[last.at])}, {${1 - last.seat}} got the ${low(s.ring[last.gift])}`
      : s.round
        ? `Round 1: {${me}} ${s.banked[0][me]}, {${them}} ${s.banked[0][them]}`
        : '';
    const tally = (seat: number) =>
      ORDER.map((x, i) => `${suitName(x)} ${sums[seat][i] > LIMIT ? 'bust' : sums[seat][i]}`).join(
        ', ',
      );

    let prompt: string | undefined;
    if (result) prompt = undefined;
    else if (busts.length) prompt = busts.length === 2 ? 'Both busted' : busts[0];
    else if (can)
      prompt = last
        ? 'Take a card. They get the next clockwise'
        : s.round
          ? 'Round 2. Take a card'
          : 'Take a card. They get the next clockwise';
    else prompt = last ? `{${last.seat}} took the ${low(s.ring[last.at])}` : '';

    const a11y = {
      label: closed
        ? 'Both rounds are over'
        : `Round ${s.round + 1} of ${ROUNDS}, ${open.length} cards left in the ring`,
      about: [
        news,
        busts.length > 1 && busts.join(' and '),
        `{${me}}: ${tally(me)}`,
        `{${them}}: ${tally(them)}`,
        !result && `a suit over ${LIMIT} scores 0`,
      ],
    };

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const owner = new Map<number, number>();
    for (const p of closed ? s.picks : last ? [last] : []) {
      owner.set(p.at, p.seat);
      owner.set(p.gift, 1 - p.seat);
    }
    s.ring.forEach((c, at) => {
      const [col, row, dir] = FRAME[at];
      const [x, y] = [col * CW, row * CH];
      const [cx, cy] = [x + CW / 2, y + CH / 2];
      const rect: [number, number, number, number, number] = [x + 3, y + 3, CW - 6, CH - 6, 7];
      const live = open.includes(at);
      const seat = owner.get(at);
      const su = suitOf(c);
      if (live || seat !== undefined) {
        shapes.push(
          live
            ? { rect, fill: 'paper', line: 'ink', width: 2 }
            : { rect, fill: seat, line: 'ink', width: 1 },
          { text: rankLabel(c), at: [cx, cy - 10], size: 20, fill: live ? ink(su) : 'ink' },
          suit(su, cx, cy + 12, 8, live ? ink(su) : 'ink'),
        );
        spots.push({
          id: `c${at}`,
          r: [x, y, CW, CH],
          label: cardName(c),
          a11y: live
            ? {
                label: cardName(c),
                value: rankValue(c),
                about: [`next clockwise: ${low(s.ring[after(open, at)])}`],
              }
            : `${cardName(c)}, with {${seat}}`,
        });
      } else {
        const [dx, dy] = DIRS[dir];
        shapes.push(
          { rect, fill: 'soft' },
          {
            path: [
              cx - dx * 4 - dy * 7,
              cy - dy * 4 + dx * 7,
              cx + dx * 4,
              cy + dy * 4,
              cx - dx * 4 + dy * 7,
              cy - dy * 4 - dx * 7,
            ],
            line: 'faint',
            width: 2.5,
          },
        );
      }
    });

    const row = (seat: number, y: number) => {
      shapes.push({ piece: { seat }, at: [CW + 14, y + 17], size: 22 });
      ORDER.forEach((x, i) => {
        const t = sums[seat][i];
        const bust = t > LIMIT;
        const bx = CW + 28 + i * 42;
        shapes.push(
          {
            rect: [bx, y, 39, 34, 6],
            fill: bust ? 'soft' : t === LIMIT ? 'good' : 'paper',
            line: bust ? 'faint' : seat,
            width: 2.5,
          },
          suit(x, bx + 11, y + 17, 6),
          {
            text: bust ? '0' : `${t}`,
            at: [bx + 27, y + 17],
            size: 15,
            fill: bust ? 'muted' : 'ink',
          },
        );
        if (bust)
          shapes.push({ path: [bx + 4, y + 30, bx + 35, y + 4], line: 'muted', width: 1.5 });
      });
      spots.push({
        id: `t${seat}`,
        r: [CW + 2, y, CW * 4 - 4, 34],
        label: `${points(sums[seat])} points this round`,
        a11y: {
          label: `{${seat}} {${seat}:have|has} ${points(sums[seat])} this round`,
          about: [tally(seat)],
        },
      });
    };
    row(them, CH + 6);
    shapes.push({
      text: closed
        ? `This round ${points(sums[me])} – ${points(sums[them])}`
        : `Round ${s.round + 1}/${ROUNDS} · over ${LIMIT} busts`,
      at: [(W * CW) / 2, (H * CH) / 2],
      size: 13,
      fill: 'muted',
    });
    row(me, CH * 3 - 40);

    return {
      prompt: watching && !last ? '' : prompt,
      a11y,
      parts: [
        {
          a11y: 'Ring of cards, clockwise',
          scene: { width: W * CW, height: H * CH, accent: 'rose', shapes, spots },
        },
      ],
      moves: can ? open.map((at) => move(at, `scene:c${at}`)) : [],
    };
  },
});
