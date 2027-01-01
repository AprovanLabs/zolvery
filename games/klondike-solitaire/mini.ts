import {
  cardName,
  defineMini,
  MINI_SUITS,
  type MiniA11y,
  type MiniCard,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  rankLabel,
  suitName,
} from 'zolvery';
import {
  advise,
  built,
  face,
  fits,
  goesHome,
  HOME,
  legal,
  lifted,
  rank,
  STOCK,
  type Step,
  suit,
  suitAt,
  top,
  type View,
  WASTE,
} from './rules';

type Box = [number, number, number, number];
const W = 296;
const H = 280;
const PITCH = W / 7;
const CW = 38;
const TH = 42;
const Y0 = 52;
const FOOT = 250;
const CH = 44;
const HOMES = [2, 3, 0, 1];

const r1 = (n: number) => Math.round(n * 10) / 10;
const said = (c: number) => cardName(face(c)).toLowerCase();
const tiny = (c: number) => `${rankLabel(face(c))} ${suitName(suitAt(suit(c))).slice(0, -1)}`;
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const at = (p: number) => `scene:p${p}`;
const left = (i: number) => r1(i * PITCH + (PITCH - CW) / 2);

export default defineMini<View>({
  accent: 'leaf',
  watch: false,
  lines: 0,
  things: {
    stock: { aliases: ['deck', 'draw pile', 'talon'] },
    waste: { aliases: ['waste', 'drawn card', 'discard pile'] },
    home: { aliases: ['foundation', 'home'] },
    draw: { icon: 'draw', aliases: ['deal', 'next card', 'flip a card'] },
    up: { icon: 'score', aliases: ['foundation', 'home', 'send home'] },
    shift: { icon: 'move', aliases: ['put', 'place'] },
  },
  view(v, { myTurn, result, watching }) {
    const live = myTurn && !result && !watching;
    const count = built(v);
    const hint = live ? v.hint : null;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [r1(x), r1(y)], size, fill });
    const where = (to: number) => {
      const u = to < WASTE ? top(v.cols[to]) : -1;
      if (to >= HOME) return 'to its foundation';
      return u < 0 ? 'to an empty column' : `onto the ${said(u)}`;
    };
    const shown = (c: number, p: number, k = 1): MiniCard =>
      hint && hint[0] === p && k <= hint[2] ? { card: face(c), on: true } : face(c);
    const slot = (r: Box, p: number) =>
      shapes.push({
        rect: [r[0], r[1], r[2], r[3], 6],
        fill: hint?.[1] === p ? 'hold' : 'soft',
        line: hint?.[1] === p ? 'ink' : 'faint',
        width: 1.5,
      });
    const aimed = (r: Box, p: number) => {
      if (hint && hint[0] !== STOCK && hint[1] === p)
        shapes.push({ rect: [r1(r[0] - 2), r1(r[1] - 2), r[2] + 4, r[3] + 5, 8], fill: 'deep' });
    };

    const w = top(v.waste);
    const drawable = v.stock > 0 || v.waste.length > 0;
    const sr: Box = [left(0), 3, CW, TH];
    if (drawable)
      shapes.push({
        card: v.stock
          ? { label: String(v.stock), tone: hint?.[0] === STOCK ? 'hold' : 'accent' }
          : { label: 'Turn', sub: 'over', ...(hint?.[0] === STOCK ? { on: true } : {}) },
        r: sr,
      });
    else slot(sr, STOCK);
    spots.push({
      id: `p${STOCK}`,
      r: sr,
      label: 'Stock',
      a11y: {
        label: v.stock ? `Stock, ${many(v.stock, 'card')} left` : 'Empty stock',
        thing: 'stock',
        value: v.stock,
        about: [hint?.[0] === STOCK && 'hinted'],
      },
    });
    const wr: Box = [left(1) + (v.waste.length > 1 ? 14 : 2), 3, CW, TH];
    if (v.waste.length > 1)
      shapes.push({ card: face(v.waste[v.waste.length - 2]), r: [left(1), 3, CW, TH] });
    if (w >= 0) shapes.push({ card: shown(w, WASTE), r: wr });
    else slot(wr, -1);
    spots.push({
      id: `p${WASTE}`,
      r: wr,
      label: 'Waste',
      a11y:
        w >= 0
          ? {
              label: `${cardName(face(w))} on the waste`,
              thing: 'waste',
              value: rank(w) + 1,
              about: [
                v.waste.length > 1 && `covers the ${said(v.waste[v.waste.length - 2])}`,
                `${many(v.waste.length, 'card')} in the waste`,
                hint?.[0] === WASTE && 'hinted',
              ],
            }
          : 'Empty waste',
    });

    HOMES.forEach((f, i) => {
      const p = HOME + f;
      const r: Box = [left(3 + i), 3, CW, TH];
      const h = v.home[f];
      const name = suitName(suitAt(f));
      if (h) {
        aimed(r, p);
        shapes.push({ card: shown(f * 13 + h - 1, p), r });
      } else
        shapes.push({
          card: {
            mark: MINI_SUITS[suitAt(f)],
            a11y: `Empty foundation for ${name}`,
            ...(hint?.[1] === p && hint[0] !== STOCK ? { on: true } : { dim: true }),
          },
          r,
        });
      spots.push({
        id: `p${p}`,
        r,
        label: 'Foundation',
        a11y: {
          label: h
            ? `Foundation for ${name}, up to the ${said(f * 13 + h - 1)}`
            : `Empty foundation for ${name}`,
          thing: 'home',
          value: h,
        },
      });
    });

    const upper = new Set<number>();
    if (count === 52) {
      shapes.push({ piece: { mark: 'crown', tone: 'hold' }, at: [W / 2, 125], size: 90 });
      text('All four suits are home', W / 2, 190, 18);
    } else
      v.cols.forEach((col, i) => {
        const x = left(i);
        if (!col.length) {
          const r: Box = [x, Y0, CW, CH];
          slot(r, i);
          text('K', x + CW / 2, Y0 + CH / 2, 16, hint?.[1] === i ? 'ink' : 'faint');
          spots.push({
            id: `p${i}`,
            r,
            label: `Column ${i + 1}`,
            a11y: { label: `Empty column ${i + 1}`, about: ['takes a king'] },
          });
          return;
        }
        const d = v.down[i];
        const run = col.length - d;
        const room = FOOT - 8 - Y0 - CH;
        const down = d ? Math.max(3, Math.min(8, (room - (run - 1) * 18) / d)) : 0;
        const up = run > 1 ? Math.min(21, (room - d * down) / (run - 1)) : 0;
        for (let k = 0; k < d; k++)
          shapes.push({
            rect: [x, r1(Y0 + k * down), CW, 16, 5],
            fill: 'accent',
            line: 'ink',
            width: 1.3,
          });
        const head = Y0 + d * down;
        for (let k = 0; k < run; k++) {
          const r: Box = [x, r1(head + k * up), CW, CH];
          if (k === run - 1) aimed(r, i);
          shapes.push({ card: shown(col[d + k], i, run - k), r });
        }
        const y = head + (run - 1) * up;
        const c = top(col);
        // The top card and some room under it take the taps, so the card itself lights up.
        spots.push({
          id: `p${i}`,
          r: [x, r1(y), CW, r1(Math.min(Math.floor(CH / 0.62), FOOT - 2 - y))],
          label: `Column ${i + 1}`,
          a11y: {
            label: `${cardName(face(c))} in column ${i + 1}`,
            value: rank(c) + 1,
            about: [
              run > 1 && `a run of ${run} from the ${said(col[d])}`,
              d > 0 && `${many(d, 'card')} face down`,
            ],
          },
        });
        if (live && y - head >= 28.5) {
          upper.add(i);
          spots.push({
            id: `u${i}`,
            r: [x, r1(head), CW, r1(y - head)],
            label: `Run in column ${i + 1}`,
            a11y: { label: `Run from the ${said(col[d])} in column ${i + 1}`, value: run },
          });
        }
      });

    const moves: MiniMove[] = [];
    let any = false;
    if (live) {
      const hintedEmpty = hint && hint[1] < WASTE && !v.cols[hint[1]].length ? hint[1] : -1;
      const empty = hintedEmpty >= 0 ? hintedEmpty : v.cols.findIndex((c) => !c.length);
      const words = ([from, to, n]: Step): MiniA11y => {
        const c = lifted(v, from, n);
        const col = from < WASTE ? v.cols[from] : [];
        const rest = col.length - n;
        const hinted = !!hint && hint[0] === from && hint[1] === to && hint[2] === n;
        return {
          label: `Move the ${said(c)} ${where(to)}`,
          thing: to >= HOME ? 'up' : 'shift',
          value: rank(c) + 1,
          about: [
            hinted && 'the hinted move',
            n > 1 && `moves a run of ${n} cards`,
            from >= HOME
              ? 'takes it back from its foundation'
              : from === WASTE
                ? v.waste.length > 1 &&
                  `uncovers the ${said(v.waste[v.waste.length - 2])} in the waste`
                : !rest
                  ? 'empties its column'
                  : rest === v.down[from]
                    ? 'turns up a face-down card'
                    : `uncovers the ${said(col[rest - 1])}`,
            to < WASTE && `column ${to + 1}`,
          ],
        };
      };
      const again: MiniTap[] = [];
      if (!v.ready)
        for (const from of [WASTE, 0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 11]) {
          const c = lifted(v, from, 1);
          if (c < 0) continue;
          const most = from < WASTE ? v.cols[from].length - v.down[from] : 1;
          const steps: Step[] = [];
          if (from < HOME && goesHome(v, c)) steps.push([from, HOME + suit(c), 1]);
          for (let to = 0; to < WASTE; to++) {
            const u = top(v.cols[to]);
            if (to === from || u < 0) continue;
            const n = rank(u) - rank(c);
            if (n >= 1 && n <= most && legal(v, from, to, n)) steps.push([from, to, n]);
          }
          // A king already at the foot of a column gains nothing in another.
          if (empty >= 0 && legal(v, from, empty, most) && !(from < WASTE && !v.down[from]))
            steps.push([from, empty, most]);
          if (!steps.length) continue;
          if (from < HOME) any = true;
          const ask =
            most > 1 && !upper.has(from)
              ? `Column ${from + 1}: where to?`
              : `${tiny(c)}: where to?`;
          const tap = (m: Step, src: string, dst: string, say: string): MiniTap => ({
            from: src,
            to: dst,
            ask: say,
            move: ['play', m],
            a11y: words(m),
          });
          for (const m of steps) moves.push(tap(m, at(from), at(m[1]), ask));
          // A second tap makes the move one tap makes in the full game.
          if (from < HOME) again.push(tap(steps[0], at(from), at(from), ask));
          if (upper.has(from)) {
            const runs = steps.filter((m) => m[2] > 1).sort((a, b) => b[2] - a[2]);
            const src = `scene:u${from}`;
            const say = `Run in column ${from + 1}: where to?`;
            for (const m of runs) again.push(tap(m, src, at(m[1]), say));
            if (runs[0]) again.push(tap(runs[0], src, src, say));
          }
        }
      if (drawable && !v.ready)
        moves.push({
          to: at(STOCK),
          move: ['draw'],
          a11y: v.stock
            ? {
                label: 'Draw a card',
                thing: 'draw',
                about: [
                  hint?.[0] === STOCK && 'the hinted move',
                  v.stock > 1 ? `leaves ${v.stock - 1} in the stock` : 'the last card in the stock',
                  w >= 0 && `covers the ${said(w)}`,
                ],
              }
            : {
                label: 'Turn the waste over',
                icon: 'swap',
                aliases: ['recycle', 'draw', 'flip the deck'],
                about: [
                  hint?.[0] === STOCK && 'the hinted move',
                  `puts ${many(v.waste.length, 'card')} back in the stock`,
                ],
              },
        });
      moves.push(...again);

      const button = (id: string, label: string, k: number, on: boolean, dark = false) => {
        const bw = W / 3;
        const x = k * bw;
        shapes.push({
          rect: [r1(x + 2), FOOT + 1, r1(bw - 4), 28, 9],
          fill: dark ? 'ink' : on ? 'paper' : 'soft',
          line: on ? 'ink' : 'faint',
          width: 1.8,
        });
        text(label, x + bw / 2, FOOT + 15, 14, dark ? 'paper' : on ? 'ink' : 'faint');
        spots.push({ id, r: [r1(x + 1), FOOT, r1(bw - 2), 30], label, a11y: label });
      };
      button('undo', 'Undo', 0, v.back);
      button('reset', 'Start over', 1, v.back);
      if (v.back) {
        moves.push({
          to: 'scene:undo',
          move: ['undo'],
          a11y: { label: 'Undo the last move', icon: 'undo' },
        });
        moves.push({
          to: 'scene:reset',
          confirm: true,
          label: 'Start over',
          ask: 'Put every card back where it started?',
          move: ['restart'],
          a11y: {
            label: 'Start the deal over',
            icon: 'swap',
            aliases: ['reset', 'restart'],
            about: ['puts every card back where it started'],
          },
        });
      }
      if (v.ready) {
        button('finish', 'Finish', 2, true, true);
        moves.push({
          auto: ['complete'],
          to: 'scene:finish',
          a11y: { label: 'Finish the game', icon: 'score', about: ['sends every card left home'] },
        });
      } else if (v.stuck) {
        button('quit', 'End game', 2, true, true);
        moves.push({
          to: 'scene:quit',
          confirm: true,
          label: 'End game',
          ask: `End with ${count} of 52 cards home?`,
          move: ['quit'],
          a11y: { label: 'End the game', icon: 'pass', about: [`${count} of 52 cards built`] },
        });
      } else {
        // A hint is refused when nothing helps, so offer one only when the cards in sight promise one.
        const lands = (c: number) =>
          goesHome(v, c) || v.cols.some((col) => (col.length ? fits(c, top(col)) : rank(c) === 12));
        const buried = (c: number) =>
          lands(c) && v.cols.some((col, i) => v.down[i] > 0 && fits(col[v.down[i]], c));
        // With no way forward in sight, the game isn't stuck only if a card in the talon lands
        // or one brought down from a foundation could help.
        const helps = HOMES.some((f) => {
          const c = lifted(v, HOME + f, 1);
          return (
            c >= 0 && lands(c) && (v.stock > 0 || buried(c) || v.waste.some((x) => fits(x, c)))
          );
        });
        const can =
          !hint &&
          (!!advise(v) ||
            (drawable && v.idle <= v.stock + v.waste.length && (!helps || v.waste.some(lands))));
        button('hint', 'Hint', 2, can);
        if (can)
          moves.push({
            to: 'scene:hint',
            move: ['hint'],
            a11y: { label: 'Ask for a hint', icon: 'choose', about: ['marks a move to try'] },
          });
      }
    }

    let prompt = '';
    let advice = '';
    if (hint) {
      const [from, to, n] = hint;
      if (from === STOCK) {
        prompt = v.stock ? 'Try drawing' : 'Turn the waste over';
        advice = v.stock ? 'Try drawing a card.' : 'Try turning the waste over.';
      } else {
        const c = lifted(v, from, n);
        const dest =
          to >= HOME ? 'home' : v.cols[to].length ? tiny(top(v.cols[to])) : 'empty column';
        prompt = `${tiny(c)} to ${dest}`;
        advice = `Try moving the ${said(c)} ${where(to)}.`;
      }
    }
    if (result || watching) prompt = '';
    else if (live && !hint) {
      if (v.ready) prompt = 'Finishing';
      else if (v.stuck) prompt = 'No useful moves left';
      else if (!v.back) prompt = 'Tap a card to move';
      else if (!any && drawable) prompt = v.stock ? 'Draw a card' : 'Turn the waste over';
      else prompt = many(v.moves, 'move');
    }
    return {
      score: `${count}/52`,
      prompt,
      hints: v.hints,
      a11y: {
        label: `${count} of 52 cards are home after ${many(v.moves, 'move')}. ${advice}`.trim(),
        about: [
          count < 52 && `${many(v.stock, 'card')} in the stock`,
          count < 52 && (w >= 0 ? `the ${said(w)} is on the waste` : 'the waste is empty'),
          live && v.stuck && 'no useful moves left',
        ],
      },
      parts: [
        {
          a11y: 'Stock, waste, foundations, and seven columns',
          scene: { width: W, height: H, accent: 'leaf', shapes, spots },
        },
      ],
      moves,
    };
  },
});
