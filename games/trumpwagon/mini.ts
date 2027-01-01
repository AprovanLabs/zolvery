import {
  cardName,
  defineMini,
  type MiniFace,
  type MiniMark,
  type MiniPart,
  type MiniPiece,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  miniButton,
  miniTrick,
  type PlayingCard,
  type Suit,
  suitName,
  suitOf,
} from 'zolvery';
import { ahead } from './map';
import { outlines } from './regions';
import {
  firstLead,
  HAND,
  legal,
  nextLead,
  stops,
  type Taken,
  totals,
  type View,
  wagon,
} from './rules';

const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const low = (c: PlayingCard) => cardName(c).toLowerCase();
// Written out here because importing `MINI_SUITS` would change the compiled rules.
const MARKS: Record<Suit, MiniMark> = { S: 'spade', H: 'heart', D: 'diamond', C: 'club' };
const suitPiece = (s: Suit): MiniPiece => ({
  mark: MARKS[s],
  tone: s === 'H' || s === 'D' ? 'red' : 'dark',
});
const COMPASS = [
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
  'north',
  'northeast',
];

type Box = [number, number, number, number];

/** Draws the map into `box` and returns the middle of each region. */
function drawMap(
  v: View,
  open: number[],
  box: Box,
  live: boolean,
  shapes: MiniShape[],
  near = false,
): { at: [number, number][]; k: number; seen: boolean[] } {
  const { land, route } = v;
  const here = wagon(v);
  const all = outlines(land.at);
  // Close up, only the wagon, where it can go, and the regions beside those.
  const core = [here, ...open];
  const seen = land.at.map(
    (_, i) => !near || core.includes(i) || core.some((c) => land.near[c].includes(i)),
  );
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [i, poly] of all.entries())
    if (seen[i])
      for (const [x, y] of poly) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  const k = Math.min(box[2] / (x1 - x0), box[3] / (y1 - y0), 0.55);
  const ox = box[0] + (box[2] - (x1 - x0) * k) / 2;
  const oy = box[1] + (box[3] - (y1 - y0) * k) / 2;
  const X = (x: number) => Math.round((ox + (x - x0) * k) * 10) / 10;
  const Y = (y: number) => Math.round((oy + (y - y0) * k) * 10) / 10;
  const at = land.at.map(([x, y]): [number, number] => [X(x), Y(y)]);
  const path = (i: number) => all[i].flatMap(([x, y]) => [X(x), Y(y)]);
  const u = (n: number) => Math.round(n * k * 10) / 10;

  all.forEach((_, i) => {
    if (!seen[i]) return;
    const gone = route.includes(i);
    const near = open.includes(i);
    shapes.push({
      path: path(i),
      closed: true,
      fill:
        i === here && open.length
          ? 'hold'
          : near
            ? live
              ? 'accent'
              : 'tint'
            : gone
              ? 'faint'
              : 'soft',
      line: 'paper',
      width: u(5),
    });
  });
  for (const i of open) shapes.push({ path: path(i), closed: true, line: 'ink', width: u(5) });
  for (let j = 1; j < route.length; j++)
    if (seen[route[j - 1]] && seen[route[j]])
      shapes.push({ path: [...at[route[j - 1]], ...at[route[j]]], line: 'muted', width: u(6) });

  at.forEach(([x, y], i) => {
    if (!seen[i]) return;
    const r = route.indexOf(i);
    if (i === here && open.length) {
      shapes.push(
        {
          rect: [x - u(36), y - u(30), u(72), u(50), u(20)],
          fill: 'paper',
          line: 'ink',
          width: u(5),
        },
        { circle: [x - u(18), y + u(24), u(11)], fill: 'ink' },
        { circle: [x + u(18), y + u(24), u(11)], fill: 'ink' },
        { piece: suitPiece(land.suits[i]), at: [x, y - u(5)], size: u(50) },
      );
    } else if (r > 0)
      shapes.push({ piece: { seat: v.done[r - 1].winner }, at: [x, y], size: u(44) });
    else if (r === 0) shapes.push({ circle: [x, y, u(10)], fill: 'muted' });
    else if (open.length) {
      const near = open.includes(i);
      if (near)
        shapes.push({
          rect: [x - u(40), y - u(22), u(80), u(44), u(14)],
          fill: 'paper',
          line: 'ink',
          width: u(4),
        });
      shapes.push(
        { piece: suitPiece(land.suits[i]), at: [x - u(16), y], size: u(near ? 44 : 40) },
        {
          text: `${land.points[i]}`,
          at: [x + u(19), y],
          size: u(near ? 34 : 30),
          fill: near ? 'ink' : 'muted',
        },
      );
    }
  });
  return { at, k, seen };
}

export default defineMini<View>({
  scored: true,
  accent: 'leaf',
  settings: { length: 'one' },
  watch: false,
  things: {
    drive: { icon: 'move', aliases: ['go to', 'move to', 'take', 'claim'] },
  },
  view(v, ctx) {
    const { me, myTurn, result, watching } = ctx;
    const { land, route, done, trick, cards, driver } = v;
    const n = v.scores.length;
    const here = wagon(v);
    const trump = land.suits[here];
    const last: Taken | undefined = done[done.length - 1];
    const order = Array.from({ length: n }, (_, k) => (me + 1 + k) % n);
    const what = (i: number) => `${suitName(land.suits[i])} for ${pts(land.points[i])}`;
    const way = (i: number) => {
      const a = Math.atan2(land.at[i][1] - land.at[here][1], land.at[i][0] - land.at[here][0]);
      return COMPASS[(Math.round(a / (Math.PI / 4)) + 8) % 8];
    };
    const handNo = v.length > 1 ? `Hand ${v.hand + 1} of ${v.length}, ` : '';
    const scores = totals(v);

    if (v.over || result) {
      const parts: MiniPart[] = [];
      const shapes: MiniShape[] = [];
      if (v.over && v.length > 1) {
        parts.push({
          a11y: 'Points this hand',
          roster: {
            players: [...order.slice(-1), ...order.slice(0, -1)].map((seat) => ({
              seat,
              tag: `+${v.taken[seat]}`,
              on: result ? result.winners.includes(seat) : undefined,
              a11y: {
                label: `{${seat}}, ${pts(v.taken[seat])} this hand`,
                value: scores[seat],
                about: [`${pts(scores[seat])} in total`],
              },
            })),
          },
        });
        drawMap(v, [], [4, 4, 292, 150], false, shapes);
        parts.unshift({
          a11y: 'The route the wagon took',
          scene: { width: 300, height: 158, accent: 'leaf', shapes },
        });
      } else {
        drawMap(v, [], [4, 4, 292, 212], false, shapes);
        parts.push({
          a11y: 'The route the wagon took',
          scene: { width: 300, height: 220, accent: 'leaf', shapes },
        });
      }
      const lead = firstLead(v, v.hand + 1);
      const next = `Deal hand ${v.hand + 2}`;
      const go = miniButton(next, ['next'], 'next', {
        label: next,
        icon: 'yes',
        about: [`{${lead}} {${lead}:lead|leads} next hand`],
      });
      const can = myTurn && !result;
      if (can) parts.push(go.part);
      return {
        prompt: result
          ? 'Journey over'
          : can
            ? `{${lead}} {${lead}:lead|leads} next hand`
            : 'Waiting for the others',
        a11y: {
          label: v.over
            ? `Hand ${v.hand + 1} over: ${order.map((s) => `{${s}} took ${pts(v.taken[s])}`).join(', ')}`
            : 'The match ended early',
          about: [
            v.length > 1 && `hand ${v.hand + 1} of ${v.length}`,
            v.history.length > 1 &&
              !watching &&
              `your hands: ${v.history.map((h) => h[me]).join(', ')}`,
          ],
        },
        parts,
        moves: can ? go.moves : [],
      };
    }

    const open = stops(v);
    const driving = myTurn && driver >= 0;
    const final = done.length === HAND - 1 && driver < 0;
    const boxed = !land.near[here].includes(open[0]);
    const best = Math.max(...open.map((i) => land.points[i]));
    const worst = Math.min(...open.map((i) => land.points[i]));
    const prize = final || best === worst ? pts(best) : `${worst} to ${best} points`;
    const reach = final
      ? `the last trick is worth ${pts(best)}`
      : `in reach: ${open
          .slice(0, 4)
          .map((i) => `${suitName(land.suits[i])} ${land.points[i]}`)
          .join(', ')}`;
    const face = (card: PlayingCard): MiniFace =>
      suitOf(card) === trump ? { card, tone: 'accent', a11y: { about: ['trump'] } } : { card };
    const hand: MiniPart[] = watching
      ? []
      : [{ a11y: 'Your hand', hand: { cards: cards.map(face), most: HAND } }];

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const describe = ({ at, k, seen }: ReturnType<typeof drawMap>, every: boolean) => {
      const s = Math.round(84 * k);
      at.forEach(([x, y], i) => {
        const near = open.includes(i);
        if (!seen[i] || (!near && i !== here && !every)) return;
        const r = route.indexOf(i);
        const owner = r > 0 ? done[r - 1].winner : -1;
        const label =
          i === here
            ? `Wagon on ${suitName(trump)}`
            : r === 0
              ? 'Start'
              : `${cap(suitName(land.suits[i]))}, ${pts(land.points[i])}`;
        spots.push({
          id: `r${i}`,
          r: [x - s / 2, y - s / 2, s, s],
          round: true,
          label,
          a11y: {
            label: i === here ? `${label}, so ${suitName(trump)} are trump` : label,
            value: r < 0 ? land.points[i] : undefined,
            about: [
              owner >= 0 && `claimed by {${owner}}`,
              i !== here && r < 0 && `${way(i)} of the wagon`,
              near && 'in reach',
            ],
          },
        });
      });
    };

    if (driving) {
      // The hand shrinks to a strip, so the whole map has room.
      describe(drawMap(v, open, [4, 2, 292, 200], true, shapes), true);
      const w = 30;
      const x0 = 150 - (cards.length * (w + 4) - 4) / 2;
      cards.forEach((card, i) => {
        shapes.push({ card, r: [x0 + i * (w + 4), 206, w, 40] });
      });
      const leads = nextLead(v.leader, me, n);
      const moves: MiniTap[] = open.map((i) => {
        const suit = land.suits[i];
        const held = cards.filter((c) => suitOf(c) === suit).length;
        const twin = open.some((j) => j !== i && what(j) === what(i));
        const after = ahead(land.near, [...route, i]);
        const top = Math.max(...after.map((j) => land.points[j]));
        return {
          to: `scene:r${i}`,
          move: ['drive', i],
          a11y: {
            label: `Drive ${twin ? `${way(i)} ` : ''}to ${what(i)}`,
            thing: 'drive',
            value: land.points[i],
            about: [
              `makes ${suitName(suit)} trump`,
              held ? `you hold ${held} ${suitName(suit)}` : `you hold no ${suitName(suit)}`,
              !twin && `${way(i)} of the wagon`,
              `{${leads}} {${leads}:lead|leads} next`,
              after.length === 1
                ? `leaves one way on, worth ${pts(top)}`
                : `leaves ${after.length} ways on, worth up to ${pts(top)}`,
            ],
          },
        };
      });
      return {
        private: true,
        prompt: boxed ? 'Boxed in. Drive to a nearby region' : 'You won! Drive to a new region',
        a11y: {
          label: `${handNo}You won trick ${done.length} of ${HAND}. Drive the wagon to take points and set the next trump`,
          about: [
            boxed && 'every neighbor is visited, so the nearest open regions are in reach',
            reach,
          ],
        },
        parts: [
          {
            a11y: 'Map, with your hand below',
            scene: { width: 300, height: 248, accent: 'leaf', shapes, spots },
          },
        ],
        moves,
      };
    }

    const t = miniTrick(ctx, {
      hand: cards,
      trick,
      play: (c) => ['play', c],
      rules: { trump },
      legal: legal(cards, trick),
      most: HAND,
      last,
      about: (_, wins) =>
        trick.length && wins
          ? [
              `the winner takes ${prize}`,
              !final && open.length === 1 && `makes ${suitName(land.suits[open[0]])} trump`,
            ]
          : [],
    });

    // The map and the trick share one drawing, so both fit above the hand.
    describe(drawMap(v, open, [2, 2, 206, 166], false, shapes, true), false);
    const past = trick.length ? undefined : last;
    const shown = past ? past.plays : trick;
    shapes.push({ rect: [212, 2, 86, 166, 10], fill: 'soft' });
    const cw = n === 2 ? 40 : 34;
    const ch = Math.round(cw * 1.38);
    order.forEach((seat, j) => {
      const cols = n === 2 ? 1 : 2;
      const rows = Math.ceil(n / cols);
      const row = Math.floor(j / cols);
      const inRow = Math.min(cols, n - row * cols);
      const col = j % cols;
      const step = n === 2 ? 80 : 72;
      const cx = 255 + (col - (inRow - 1) / 2) * 40;
      const y = 85 - (rows * step) / 2 + row * step + (step - ch - 12) / 2;
      const r: Box = [cx - cw / 2, y, cw, ch];
      const idx = shown.findIndex((p) => p.seat === seat);
      const won = past?.winner === seat;
      if (idx < 0) shapes.push({ rect: [...r, 5], line: 'faint', width: 1.5 });
      else shapes.push({ card: { card: shown[idx].card, on: won || undefined }, r });
      shapes.push({ piece: { seat }, at: [cx, y + ch + 8], size: 14 });
      spots.push({
        id: `s${seat}`,
        r,
        label: `{${seat}}`,
        a11y: {
          label:
            idx < 0
              ? `{${seat}} {${seat}:have|has} yet to play`
              : `{${seat}} played the ${low(shown[idx].card)}`,
          about: [idx === 0 && 'led', won && 'won the trick', !!past && 'last trick'],
        },
      });
    });

    const arrived = last && driver < 0 ? `{${last.winner}} took ${pts(land.points[here])}` : '';
    let prompt = t.prompt ?? '';
    if (driver >= 0) prompt = `{${driver}} is driving`;
    else if (!trick.length)
      prompt = myTurn
        ? arrived
          ? `${arrived}. ${final ? 'Last lead' : 'Your lead'}`
          : `${cap(suitName(trump))} trump. Your lead`
        : arrived || `${cap(suitName(trump))} are trump`;
    else if (!myTurn) prompt = `${cap(suitName(trump))} trump, ${prize} at stake`;

    return {
      prompt,
      a11y: {
        label: `${handNo}${driver >= 0 ? `Trick ${done.length} of ${HAND} won, {${driver}} is driving` : `Trick ${done.length + 1} of ${HAND}, ${suitName(trump)} are trump`}`,
        about: [
          arrived ? `${arrived} for the last trick` : ((t.a11y as string | undefined) ?? false),
          reach,
          boxed && !final && 'the wagon is boxed in and goes to the nearest open regions',
          n === 2 && 'players take turns leading',
        ],
      },
      parts: [
        {
          a11y: past ? 'Map near the wagon and last trick' : 'Map near the wagon and trick',
          scene: { width: 300, height: 170, accent: 'leaf', shapes, spots },
        },
        ...hand,
      ],
      moves: t.moves,
    };
  },
});
