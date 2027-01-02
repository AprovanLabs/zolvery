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
  COVERS,
  canDraw,
  cardAt,
  DRAW,
  face,
  GONE,
  left,
  letter,
  one,
  open,
  PASSES,
  removals,
  SIZE,
  SPOTS,
  STOCK,
  type Step,
  top,
  UNDER,
  type View,
  value,
  WASTE,
} from './rules';

const W = 300;
const H = 258;
const CW = 40;
const CH = 42;
const HALF = 21.3;
const ROW = 23;
const FOOT = 192;

const said = (c: number) => cardName(face(c)).toLowerCase();
const rank = (c: number) => letter(value(c));
const target = (p: number) => `scene:c${p}`;
const passes = (n: number) => `${n} more pass${n === 1 ? '' : 'es'}`;
const clip = (t: string, n = 80) => (t.length > n ? `${t.slice(0, n - 3)}...` : t);

export default defineMini<View>({
  accent: 'rose',
  watch: false,
  things: {
    c28: { aliases: ['stock', 'talon'] },
    c29: { aliases: ['waste', 'discard pile'] },
    draw: { aliases: ['deal', 'next card'], icon: 'draw' },
    king: { about: ['counts 13 and goes alone'] },
    pair: { aliases: ['match', 'make 13'], icon: 'discard' },
  },
  view(v, { myTurn, result, watching }) {
    const live = myTurn && !result && !watching;
    const rest = left(v);
    const inStock = v.stock.length + v.spare;
    const drawable = canDraw(v);
    const options = removals(v);
    const hint = live ? v.hint : null;
    const hinted = (p: number) => !!hint?.includes(p);
    const usable = new Set(live ? options.flat() : []);

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });
    const words = (c: number, p: number, at: string): MiniA11y => ({
      label: `${cardName(face(c))}${at}`,
      value: value(c),
      thing: value(c) === 13 ? 'king' : undefined,
      about: [value(c) > 10 && value(c) < 13 && `counts ${value(c)}`, hinted(p) && 'hinted'],
    });

    v.cards.forEach((c, i) => {
      if (c === GONE) return;
      const { x: hx, row } = SPOTS[i];
      const x = Math.round((W / 2 - CW / 2 + (hx - 6) * HALF) * 10) / 10;
      const y = 2 + row * ROW;
      if (open(v.cards, i)) {
        shapes.push({ card: { card: face(c), on: hinted(i) }, r: [x, y, CW, CH] });
        spots.push({
          id: `c${i}`,
          r: [x, y, CW, CH],
          a11y: words(c, i, `, row ${row + 1}`),
        });
      } else {
        shapes.push({ card: { card: face(c), tone: 'quiet' }, r: [x, y, CW, CH] });
        spots.push({
          id: `c${i}`,
          r: [x, y, CW, ROW],
          a11y: {
            label: `${cardName(face(c))}, row ${row + 1}`,
            value: value(c),
            about: ['covered'],
          },
        });
      }
    });
    if (!rest) {
      shapes.push({ piece: { mark: 'crown', tone: 'hold' }, at: [W / 2, 80], size: 90 });
      text('Pyramid cleared', W / 2, 140, 20);
    }

    // Draw, stock, and waste under the pyramid.
    const FW = 46;
    const FH = 63;
    const moves: MiniMove[] = [];
    const drawWords: MiniA11y = inStock
      ? {
          label: 'Draw the next card',
          thing: 'draw',
          about: [
            `moves the ${said(top(v.stock))} to the waste`,
            v.waste.length > 0 && `covers the ${said(top(v.waste))}`,
            v.spare ? `${v.spare} left in the stock` : 'empties the stock',
          ],
        }
      : {
          label: 'Turn the waste over for another pass',
          icon: 'swap',
          about: [v.passes > 1 ? `leaves ${passes(v.passes - 1)}` : 'starts the last pass'],
        };
    if (drawable) {
      shapes.push({
        rect: [4, FOOT, FW, FH, 6],
        fill: hinted(DRAW) ? 'hold' : inStock ? 'accent' : 'paper',
        line: 'ink',
        width: 2,
      });
      if (inStock) {
        text(String(inStock), 4 + FW / 2, FOOT + 24, 22);
        text('Draw', 4 + FW / 2, FOOT + 47, 14);
      } else {
        text('Turn', 4 + FW / 2, FOOT + 23, 15);
        text('over', 4 + FW / 2, FOOT + 40, 15);
      }
    } else shapes.push({ rect: [4, FOOT, FW, FH, 6], fill: 'soft', line: 'faint', width: 1.5 });
    spots.push({
      id: 'draw',
      r: [4, FOOT, FW, FH],
      label: 'Draw pile',
      a11y: {
        label: inStock
          ? `Draw pile, ${inStock} card${inStock === 1 ? '' : 's'}`
          : drawable
            ? 'Draw pile, empty'
            : 'Draw pile, used up',
        about: [v.passes ? `${passes(v.passes)} left` : 'last pass', hinted(DRAW) && 'hinted'],
      },
    });

    for (const [p, x, name] of [
      [STOCK, 58, 'stock'],
      [WASTE, 112, 'waste'],
    ] as const) {
      const c = cardAt(v, p);
      if (c === GONE) {
        shapes.push({ rect: [x, FOOT, FW, FH, 6], fill: 'soft', line: 'faint', width: 1.5 });
        text(p === STOCK ? 'Stock' : 'Waste', x + FW / 2, FOOT + FH / 2, 13, 'faint');
        spots.push({
          id: `c${p}`,
          r: [x, FOOT, FW, FH],
          label: name,
          a11y: `Empty ${name} pile`,
        });
        continue;
      }
      shapes.push({
        card: { card: face(c), on: hinted(p), sub: p === STOCK ? 'Stock' : 'Waste' },
        r: [x, FOOT, FW, FH],
      });
      const w = words(c, p, ` on the ${name}`);
      if (p === WASTE && v.waste.length > 1)
        w.about!.push(`covers the ${said(v.waste[v.waste.length - 2])}`);
      spots.push({ id: `c${p}`, r: [x, FOOT, FW, FH], a11y: w });
    }

    // Passes left, in the empty corner.
    for (let k = 0; k < PASSES; k++)
      shapes.push({
        circle: [12 + k * 16, 14, 5.5],
        fill: k <= v.passes ? 'deep' : 'soft',
        line: k <= v.passes ? 'deep' : 'faint',
        width: 1.5,
      });
    text(v.passes ? `${v.passes + 1} passes` : 'Last pass', 34, 34, 13, 'muted');

    const freed = (m: Step) => {
      const gone = (i: number) => v.cards[i] === GONE || m.includes(i);
      const out = new Set<number>();
      for (const p of m)
        if (p < SIZE)
          for (const u of UNDER[p]) if (v.cards[u] !== GONE && COVERS[u].every(gone)) out.add(u);
      return [...out];
    };
    const facts = (m: Step) => {
      const inside = m.filter((p) => p < SIZE).length;
      if (inside === rest) return ['clears the pyramid'];
      const f = freed(m).map((u) => said(v.cards[u]));
      return [
        f.length > 0 && clip(`frees the ${f.slice(0, 2).join(' and the ')}`, 100),
        f.length > 2 && `frees ${f.length - 2} more`,
        m.includes(WASTE) &&
          v.waste.length > 1 &&
          `uncovers the ${said(v.waste[v.waste.length - 2])} in the waste`,
        m.includes(STOCK) && (v.spare ? 'turns up the next stock card' : 'empties the stock'),
        !inside && 'removes nothing from the pyramid',
        !!hint && hint.length === m.length && m.every((p) => hint.includes(p)) && 'the hinted move',
      ]
        .filter(Boolean)
        .slice(0, 5);
    };

    if (live) {
      const back: MiniMove[] = [];
      for (const m of options) {
        const [p, q] = m;
        const c = cardAt(v, p);
        if (m.length === 1) {
          moves.push({
            to: target(p),
            move: ['play', m],
            a11y: {
              label: `Remove the ${said(c)}`,
              icon: 'discard',
              thing: 'king',
              value: 13,
              about: facts(m),
            },
          });
          continue;
        }
        const d = cardAt(v, q);
        const a11y: MiniA11y = {
          label: `Pair the ${said(c)} with the ${said(d)}`,
          thing: 'pair',
          value: value(c),
          about: facts(m),
        };
        const ask = (n: number) => `${rank(n)} needs ${one(13 - value(n))}`;
        moves.push({ from: target(p), to: target(q), move: ['play', m], ask: ask(c), a11y });
        back.push({ from: target(q), to: target(p), move: ['play', m], ask: ask(d), a11y });
      }
      moves.push(...back);
      if (drawable) moves.push({ to: 'scene:draw', move: ['draw'], a11y: drawWords });

      const button = (
        id: string,
        label: string,
        x: number,
        y: number,
        w: number,
        on: boolean,
        dark = false,
      ) => {
        shapes.push({
          rect: [x, y, w, 30, 9],
          fill: dark ? 'ink' : on ? 'paper' : 'soft',
          line: on ? 'ink' : 'faint',
          width: 1.8,
        });
        text(label, x + w / 2, y + 15, 14, dark ? 'paper' : on ? 'ink' : 'faint');
        spots.push({ id, r: [x, y, w, 30], label, a11y: label });
      };
      const canHint = !v.hint && (options.length > 0 || (drawable && !v.stuck));
      const quit: MiniA11y = {
        label: 'End the game',
        icon: 'pass',
        about: [`${SIZE - rest} of 28 cards cleared`],
      };
      button('undo', 'Undo', 168, FOOT, 62, v.back);
      if (v.back) moves.push({ to: 'scene:undo', move: ['undo'], a11y: 'Undo the last move' });
      if (v.stuck) {
        button('quit', 'End', 236, FOOT, 62, true, true);
        moves.push({ to: 'scene:quit', move: ['quit'], a11y: quit });
      } else {
        button('hint', 'Hint', 236, FOOT, 62, canHint);
        if (canHint) {
          moves.push({
            to: 'scene:hint',
            move: ['hint'],
            a11y: { label: 'Ask for a hint', icon: 'choose', about: ['marks a move to try'] },
          });
        }
      }
      const restart: MiniA11y = {
        label: 'Start the deal over',
        icon: 'undo',
        about: ['puts every card back where it started'],
      };
      button('more', 'Start over', 168, FOOT + 33, 130, v.back);
      if (v.back)
        moves.push({
          // Asks first, as the full game does.
          to: 'scene:more',
          confirm: true,
          label: 'Start over',
          ask: 'Start the deal over?',
          move: ['restart'],
          a11y: restart,
        });
    }

    let prompt = '';
    if (result)
      prompt = rest
        ? `${rest} card${rest === 1 ? '' : 's'} left in the pyramid`
        : 'Every card is gone';
    else if (watching) prompt = `${rest} card${rest === 1 ? '' : 's'} left in the pyramid`;
    else if (live) {
      if (hint) {
        if (hint[0] === DRAW)
          prompt = inStock ? 'Try drawing a card' : 'Try turning the waste over';
        else if (hint.length === 1) prompt = 'Try removing the marked king';
        else {
          const [m, n] = hint.map((p) => cardAt(v, p));
          prompt = m >= 0 && n >= 0 ? `Try pairing the marked ${rank(m)} and ${rank(n)}` : '';
        }
      } else if (v.stuck) prompt = 'No pairs left. Undo or start over';
      else if (!options.length)
        prompt = inStock ? 'No pairs here. Draw a card' : 'Turn the waste over';
      else prompt = 'Pair cards that add up to 13';
    }

    return {
      score: `${SIZE - rest}/${SIZE}`,
      prompt,
      a11y: {
        label: rest
          ? `${rest} of 28 cards left in the pyramid. ${inStock} in the stock, ${v.passes ? `${passes(v.passes)} after this one` : 'on the last pass'}.`
          : 'The whole pyramid is cleared.',
        about: [
          live && `${options.length} way${options.length === 1 ? '' : 's'} to remove cards now`,
          live && usable.size > 0 && 'pairs add up to 13; kings go alone',
        ],
      },
      parts: [
        {
          a11y: {
            label: 'Pyramid of cards over the draw pile, stock, and waste',
            about: ['shaded cards are covered'],
          },
          scene: { width: W, height: H, accent: 'rose', shapes, spots },
        },
      ],
      moves,
    };
  },
});
