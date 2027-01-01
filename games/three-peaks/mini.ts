import {
  cardName,
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
} from 'zolvery';
import {
  advise,
  COVERS,
  DRAW,
  face,
  GONE,
  HIDDEN,
  left,
  letter,
  near,
  PEAK_BONUS,
  playable,
  rank,
  SIZE,
  SPARE_BONUS,
  SPOTS,
  stuck,
  tally,
  topOf,
  UNDER,
  type View,
} from './rules';

const W = 296;
const H = 248;
const HALF = 14.8;
const CW = 28;
const CH = 33;
const ROW = 32;
const FOOT = 156;
const FW = 50;
const FH = 68;

const said = (c: number) => cardName(face(c)).toLowerCase();
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const PEAKS = ['left peak', 'middle peak', 'right peak'];
const where = (i: number) => (i < 3 ? PEAKS[i] : `row ${SPOTS[i].row + 1}`);

export default defineMini<View>({
  accent: 'clay',
  watch: false,
  things: {
    stock: { aliases: ['deck', 'draw pile'] },
    pile: { aliases: ['waste', 'discard pile'] },
    draw: { aliases: ['deal', 'next card', 'flip a card'], icon: 'draw' },
    peak: { about: [`clearing it adds ${PEAK_BONUS} points`], aliases: ['summit'] },
    hint: {
      about: ['marks a suggested move'],
      aliases: ['hint', 'clue', 'suggestion'],
      icon: 'choose',
    },
  },
  view(v, { myTurn, result, watching, draft }) {
    const live = myTurn && !result && !watching;
    const t = tally(v.steps, v.stock);
    const rest = left(v);
    const top = topOf(v);
    const options = playable(v);
    const blocked = stuck(v, v.stock);
    const canUndo = v.steps.length > v.floor;
    const last = v.steps[v.steps.length - 1];
    const fits = `${letter(rank(top) - 1)} or ${letter(rank(top) + 1)}`;
    const side = live && !blocked && !v.strict;
    // As in the full game, a hint only marks a card.
    const hint: number | null =
      side && (draft === DRAW ? v.stock > 0 : options.includes(draft)) ? draft : null;
    const tipFor = (h: number) =>
      h === DRAW ? 'Try drawing a card' : `Try the ${said(v.cards[h])}`;
    const tip = hint === null ? '' : tipFor(hint);

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const moves: MiniMove[] = [];
    const text = (s: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: s, at: [x, y], size, fill });

    v.cards.forEach((c, i) => {
      if (c === GONE) return;
      const x = Math.round((0.8 + SPOTS[i].x * HALF) * 10) / 10;
      const y = 8 + SPOTS[i].row * ROW;
      if (c === HIDDEN) {
        shapes.push({ card: { back: true }, r: [x, y, CW, CH] });
        return;
      }
      const can = options.includes(i);
      if (live && can) {
        const lit = hint === i;
        shapes.push({
          rect: [x, y - 4, CW, CH + 2, 5],
          fill: lit ? 'hold' : 'deep',
          line: lit ? 'ink' : 'deep',
          width: 3,
        });
        shapes.push({
          card: lit ? { card: face(c), on: true } : face(c),
          r: [x + 0.5, y - 3.5, CW - 1, CH - 1],
        });
      } else
        shapes.push({
          card: live ? { card: face(c), tone: 'quiet' } : face(c),
          r: [x, y, CW, CH],
        });
      spots.push({
        id: `c${i}`,
        r: [Math.round((x - 0.8) * 10) / 10, y - 4, CW + 1.6, CH + 4],
        a11y: {
          label: `${cardName(face(c))}, ${where(i)}`,
          value: rank(c) + 1,
          thing: i < 3 ? 'peak' : undefined,
          about: [
            live && (can ? 'playable' : "doesn't fit"),
            hint === i && 'suggested by the hint',
          ],
        },
      });
    });
    if (!rest) {
      shapes.push({ piece: { mark: 'crown', tone: 'hold' }, at: [W / 2, 52], size: 80 });
      text('All three peaks cleared', W / 2, 110, 18);
    }

    // Stock and pile under the peaks.
    const sx = 14;
    const px = 84;
    if (v.stock) {
      const call = live && (!options.length || hint === DRAW);
      shapes.push({
        rect: [sx, FOOT, FW, FH, 7],
        fill: call ? 'hold' : 'accent',
        line: 'ink',
        width: call ? 3 : 2,
      });
      text(String(v.stock), sx + FW / 2, FOOT + 26, 24);
      text('Draw', sx + FW / 2, FOOT + 51, 14);
    } else shapes.push({ rect: [sx, FOOT, FW, FH, 7], fill: 'soft', line: 'faint', width: 1.5 });
    text('Stock', sx + FW / 2, FOOT + FH + 11, 12, 'muted');
    spots.push({
      id: 'stock',
      r: [sx, FOOT, FW, FH],
      label: 'Stock',
      a11y: {
        label: v.stock ? `Stock, ${count(v.stock, 'card')} left` : 'Empty stock',
        about: [hint === DRAW && 'suggested by the hint'],
      },
    });
    shapes.push({ card: face(top), r: [px, FOOT, FW, FH] });
    text('Your pile', px + FW / 2, FOOT + FH + 11, 12, 'muted');
    spots.push({
      id: 'pile',
      r: [px, FOOT, FW, FH],
      a11y: {
        label: `${cardName(face(top))} on your pile`,
        value: rank(top) + 1,
        about: [live && `takes ${fits}`],
      },
    });

    // Run and cards left.
    const bx = 156;
    text(`Run ${t.run}`, bx + 32, FOOT + 10, 15);
    text(`${rest} left`, bx + 104, FOOT + 10, 15);

    const frees = (i: number) =>
      UNDER[i].filter((u) => COVERS[u].every((j) => j === i || v.cards[j] === GONE)).length;
    const worth = (i: number) =>
      t.run + 1 + (i < 3 ? PEAK_BONUS : 0) + (rest === 1 ? v.stock * SPARE_BONUS : 0);
    const playWords = (i: number): MiniA11y => {
      const c = v.cards[i];
      const n = frees(i);
      const next = v.cards.some((d, j) => j !== i && d >= 0 && near(c, d));
      return {
        label: `Play the ${said(c)}`,
        icon: 'card',
        value: rank(c) + 1,
        about: [
          hint === i && 'suggested by the hint',
          `scores ${count(worth(i), 'point')}`,
          rest === 1
            ? v.stock
              ? `clears the board, with ${v.stock * SPARE_BONUS} bonus points`
              : 'clears the board'
            : i < 3 && `clears the ${PEAKS[i]} for ${PEAK_BONUS} bonus points`,
          n > 0 && `turns up ${count(n, 'card')}`,
          rest > 1 && !next && !n && 'no card in sight follows it',
          v.strict && n > 0 && "can't be undone",
        ]
          .filter(Boolean)
          .slice(0, 5),
      };
    };
    const drawWords: MiniA11y = {
      label: 'Draw from the stock',
      thing: 'draw',
      about: [
        hint === DRAW && 'suggested by the hint',
        t.run > 0 && `starts your run of ${t.run} over`,
        v.stock > 1 ? `leaves ${v.stock - 1} in the stock` : 'the last card in the stock',
        v.strict && "can't be undone",
      ],
    };

    if (live) {
      for (const i of options)
        moves.push({ to: `scene:c${i}`, move: ['play', i], a11y: playWords(i) });
      if (v.stock) moves.push({ to: 'scene:stock', move: ['draw'], a11y: drawWords });

      const button = (
        id: string,
        label: string,
        x: number,
        y: number,
        w: number,
        on: boolean,
        dark = false,
        lit = false,
      ) => {
        shapes.push({
          rect: [x, y, w, 32, 9],
          fill: dark ? 'ink' : lit ? 'hold' : on ? 'paper' : 'soft',
          line: on ? 'ink' : 'faint',
          width: 1.8,
        });
        text(label, x + w / 2, y + 16, 14, dark ? 'paper' : on ? 'ink' : 'faint');
        spots.push({ id, r: [x, y, w, 32], label, a11y: label });
      };
      button('undo', 'Undo', bx, FOOT + (blocked ? 22 : 32), side ? 64 : 134, canUndo);
      if (canUndo)
        moves.push({
          to: 'scene:undo',
          move: ['undo'],
          a11y: {
            label: 'Undo the last move',
            icon: 'undo',
            about: [last === DRAW ? 'puts the drawn card back' : `puts back the ${said(top)}`],
          },
        });
      if (blocked) {
        button('finish', `Finish with ${t.score}`, bx, FOOT + 57, 134, true, true);
        moves.push({
          to: 'scene:finish',
          confirm: true,
          ask: `Finish with ${count(t.score, 'point')}?`,
          label: 'Finish',
          move: ['finish'],
          a11y: {
            label: `Finish with ${count(t.score, 'point')}`,
            icon: 'score',
            about: [`ends the game with ${t.cleared} of ${SIZE} cards cleared`],
          },
        });
      }
      if (side) {
        button('hint', 'Hint', bx + 70, FOOT + 30, 64, true, false, hint !== null);
        if (hint === null) {
          const h = advise(v) ?? DRAW;
          moves.push({
            to: 'scene:hint',
            draft: h,
            news: tipFor(h),
            a11y: { label: 'Show a hint', thing: 'hint' },
          });
        }
      }
    }

    let prompt = '';
    if (!rest) prompt = t.bonus ? `${t.bonus} bonus points for unused cards` : 'All clear';
    else if (result) prompt = `Longest run: ${t.longest}`;
    else if (watching) prompt = `${count(rest, 'card')} left`;
    else if (live) {
      if (blocked) prompt = 'Out of moves. Undo or finish here';
      else if (tip) prompt = tip;
      else if (!options.length) prompt = 'Nothing fits. Draw a card';
      else if (last !== undefined && last >= 0 && last < 3)
        prompt = 'Peak cleared. 10 bonus points';
      else if (t.run > 1) prompt = `Keep going. The next card is worth ${t.run + 1}`;
      else prompt = `${letter(rank(top))} takes ${fits}`;
    }

    const hidden = v.cards.filter((c) => c === HIDDEN).length;
    return {
      score: count(t.score, 'pt'),
      prompt,
      a11y: {
        label: rest
          ? `${count(rest, 'card')} left on the peaks and ${v.stock} in the stock. The ${said(top)} is on your pile.`
          : `All three peaks cleared with ${count(t.score, 'point')}.`,
        about: [
          tip && `hint: ${tip.toLowerCase()}`,
          live && rest > 0 && `${count(options.length, 'card')} can be played now`,
          t.run > 0 && `run of ${t.run}`,
          hidden > 0 && `${count(hidden, 'card')} face down`,
        ],
      },
      parts: [
        {
          a11y: {
            label: 'Three peaks of cards over the stock and your pile',
            about: [live && 'raised, outlined cards fit your pile'],
          },
          scene: { width: W, height: H, accent: 'clay', shapes, spots },
        },
      ],
      moves,
      ...(side ? { draft: { name: 'hint' } } : {}),
    };
  },
});
