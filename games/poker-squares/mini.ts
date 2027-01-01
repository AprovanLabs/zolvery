import {
  cardName,
  defineMini,
  isRed,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type PlayingCard,
  rankLabel,
  type Suit,
  suitOf,
} from 'zolvery';
import { cardsIn, GOAL, HANDS, handOf, LINES, SIZE, type View } from './rules';

// Outlines of the suits in a box from -10 to 10.
const SUIT_PATHS: Record<Suit, number[]> = {
  H: [0, 9, -9, 0, -10, -4, -8, -8, -4, -9, 0, -5, 4, -9, 8, -8, 10, -4, 9, 0],
  D: [0, -10, 7.5, 0, 0, 10, -7.5, 0],
  S: [
    0, -10, 9, 0, 9.5, 3, 7, 6, 3.5, 6, 1.5, 4.5, 3.5, 10, -3.5, 10, -1.5, 4.5, -3.5, 6, -7, 6,
    -9.5, 3, -9, 0,
  ],
  C: [
    0, -10, 3.5, -8.5, 4.5, -5, 3, -2, 6.5, -3, 9.5, -1, 10, 2.5, 8, 5.5, 4.5, 6, 1.5, 4, 3.5, 10,
    -3.5, 10, -1.5, 4, -4.5, 6, -8, 5.5, -10, 2.5, -9.5, -1, -6.5, -3, -3, -2, -4.5, -5, -3.5, -8.5,
  ],
};
const suit = (s: Suit, x: number, y: number, size: number, fill: MiniPaint): MiniShape => ({
  path: SUIT_PATHS[s].map((n, i) => Math.round(((i % 2 ? y : x) + (n * size) / 20) * 10) / 10),
  closed: true,
  fill,
});

const said = (c: PlayingCard) => cardName(c).toLowerCase();
const pts = (n: number) => `${n} point${n === 1 ? '' : 's'}`;
const where = (i: number) => `row ${Math.floor(i / 5) + 1}, column ${(i % 5) + 1}`;
const lineName = (n: number) => (n < 5 ? `row ${n + 1}` : `column ${n - 4}`);
const handName = (h: number) => HANDS[h].name.toLowerCase();
const a = (h: number) => `${h === 2 ? '' : 'a '}${handName(h)}`;

const X0 = 66;
const CW = 40;
const CH = 43;

export default defineMini<View>({
  accent: 'rose',
  watch: false,
  things: {
    trips: { aliases: ['trips', 'set'] },
    boat: { aliases: ['boat', 'full boat'] },
    quads: { aliases: ['quads'] },
  },
  view(v, { myTurn, result, watching }) {
    const live = myTurn && !result && !watching && !!v.card;
    const lines = LINES.map((_, n) => cardsIn(v.grid, n));
    const hands = lines.map(handOf);
    const score = hands.reduce((n, h) => n + HANDS[h].points, 0);
    const left = SIZE - v.placed;
    const canUndo = live && !v.strict && v.placed > 0;

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });
    const card = (
      c: PlayingCard,
      x: number,
      y: number,
      w: number,
      h: number,
      fill: MiniPaint = 'paper',
    ) => {
      const ink: MiniPaint = isRed(c) ? 'deep' : 'ink';
      shapes.push({ rect: [x, y, w, h, 6], fill, line: 'ink', width: 1.6 });
      text(rankLabel(c), x + w / 2, y + h * 0.32, h * 0.44, ink);
      shapes.push(suit(suitOf(c), x + w / 2, y + h * 0.73, h * 0.3, ink));
    };

    v.grid.forEach((c, i) => {
      const r = Math.floor(i / 5);
      const k = i % 5;
      const x = X0 + k * CW + 2;
      const y = 2 + r * CH + 2;
      const box: MiniSpot['r'] = [x, y, CW - 4, CH - 4];
      const at = where(i);
      const cap = at[0].toUpperCase() + at.slice(1);
      if (c) {
        card(c, ...box, i === v.last && !result ? 'tint' : 'paper');
        spots.push({
          id: `c${i}`,
          r: box,
          label: cardName(c),
          a11y: {
            label: `${cardName(c)} in ${at}`,
            about: [i === v.last && !result && 'placed last'],
          },
        });
        return;
      }
      shapes.push({ rect: [...box, 6], fill: 'soft' });
      spots.push({ id: `c${i}`, r: box, label: cap, a11y: `${cap}, open` });
      if (!live || !v.card) return;
      const next = v.card;
      let gain = 0;
      let best = 0;
      const about: string[] = [];
      for (const n of [r, 5 + k]) {
        const h = handOf([...lines[n], next]);
        const more = HANDS[h].points - HANDS[hands[n]].points;
        gain += more;
        if (more > 0) {
          about.push(`makes ${a(h)} in ${lineName(n)}, +${more}`);
          best = Math.max(best, h);
        } else if (lines[n].length === 4) about.push(`fills ${lineName(n)}`);
      }
      if (left === 1) about.push(`ends the game with ${pts(score + gain)}`);
      moves.push({
        to: `scene:c${i}`,
        move: ['place', i],
        a11y: {
          label: `Place the ${said(next)} in ${at}`,
          icon: 'place',
          value: gain,
          thing: best === 3 ? 'trips' : best === 6 ? 'boat' : best === 7 ? 'quads' : undefined,
          about,
        },
      });
    });

    hands.forEach((h, n) => {
      const p = HANDS[h].points;
      const full = lines[n].length === 5;
      const x = n < 5 ? X0 + 5 * CW + 17 : X0 + (n - 5) * CW + CW / 2;
      const y = n < 5 ? 4 + n * CH + (CH - 4) / 2 : 5 * CH + 19;
      if (p) shapes.push({ rect: [x - 16, y - 13, 32, 26, 8], fill: full ? 'accent' : 'tint' });
      if (p || full) text(String(p), x, y, 15, p ? 'ink' : 'muted');
      const name = lineName(n);
      spots.push({
        id: `l${n}`,
        r: [x - 16, y - 13, 32, 26],
        label: `${name}: ${p}`,
        a11y: {
          label: `${name[0].toUpperCase()}${name.slice(1)}: ${p ? `${handName(h)}, ${pts(p)}` : 'no points'}`,
          about: [!full && `${lines[n].length} of 5 cards`],
        },
      });
    });

    // The card to place, beside the grid.
    const cx = 30;
    if (v.card) {
      text('Next', cx, 12, 14, 'muted');
      shapes.push({ rect: [2, 22, 56, 72, 9], fill: 'hold', line: 'ink', width: 1.6 });
      card(v.card, 6, 26, 48, 64);
      spots.push({
        id: 'next',
        r: [6, 26, 48, 64],
        label: cardName(v.card),
        a11y: `Next card, ${said(v.card)}`,
      });
      text(String(left), cx, 112, 22);
      text('left', cx, 132, 13, 'muted');
    } else {
      text(String(score), cx, 40, 28, 'deep');
      text('points', cx, 64, 13, 'muted');
      text(String(GOAL), cx, 112, 22);
      text('goal', cx, 132, 13, 'muted');
    }
    if (live && !v.strict) {
      const ink: MiniPaint = canUndo ? 'ink' : 'faint';
      shapes.push({
        rect: [4, 172, 52, 40, 10],
        fill: canUndo ? 'paper' : 'soft',
        line: ink,
        width: 2,
      });
      text('Undo', cx, 192, 15, ink);
      spots.push({ id: 'undo', r: [4, 172, 52, 40], label: 'Undo', a11y: 'Undo' });
      if (canUndo)
        moves.push({
          to: 'scene:undo',
          move: ['undo'],
          a11y: {
            label: 'Undo the last card',
            about: [v.last >= 0 && `takes back the ${said(v.grid[v.last]!)}`],
          },
        });
    }

    const made =
      v.last < 0
        ? 0
        : Math.max(
            0,
            ...[Math.floor(v.last / 5), 5 + (v.last % 5)]
              .filter((n) => lines[n].length === 5)
              .map((n) => hands[n]),
          );
    let prompt = '';
    if (result)
      prompt = score >= GOAL ? `You reached the goal of ${GOAL}` : `The goal is ${GOAL} points`;
    else if (watching) prompt = `${left} card${left === 1 ? '' : 's'} left to place`;
    else if (made) prompt = `${HANDS[made].name} for ${pts(HANDS[made].points)}`;
    else if (live && v.card)
      prompt = v.placed ? `Place the ${said(v.card)}` : 'Place each card in any open square';

    const top = Math.max(...hands);
    const a11y: MiniA11y = {
      label: result
        ? `Final score ${pts(score)}. The goal was ${GOAL}.`
        : `${pts(score)} so far, ${left} card${left === 1 ? '' : 's'} left.${v.card ? ` Next is the ${said(v.card)}.` : ''}`,
      about: [
        top > 0 && `strongest hand: ${handName(top)}`,
        !result && `each row and column is a poker hand; the goal is ${GOAL}`,
      ],
    };
    return {
      score: `${score} pts`,
      prompt,
      a11y,
      parts: [
        {
          a11y: {
            label: 'Five by five grid of cards',
            about: ['numbers beside each row and under each column are its points'],
          },
          scene: { width: 300, height: 252, accent: 'rose', shapes, spots },
        },
      ],
      moves,
    };
  },
});
