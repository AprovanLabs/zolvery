import {
  aceLow,
  cardName,
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type PlayingCard,
} from 'zolvery';
import {
  built,
  DECK,
  LENGTH,
  legal,
  letter,
  SEQUENCES,
  type Step,
  stuck,
  top,
  type View,
  WASTE,
  wants,
} from './rules';

const STEPS = ['ones', 'twos', 'threes', 'fours'];
const RANKS = [
  '',
  'ace',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'jack',
  'queen',
  'king',
];

const W = 300;
const H = 252;
/** Most buried cards drawn above the top of a pile. */
const SHOWN = 6;

const one = (r: number) => `${r === 1 || r === 8 ? 'an' : 'a'} ${RANKS[r]}`;
const said = (c: PlayingCard) => cardName(c).toLowerCase();
const rank = (c: PlayingCard) => letter(aceLow(c));
const cards = (n: number) => `${n} card${n === 1 ? '' : 's'}`;
const target = (i: number) => `scene:p${i}`;
const source = (i: number) => (i === DECK ? 'the deck' : `pile ${i - WASTE + 1}`);
const list = (l: PlayingCard[]) => l.map(rank).join(' ');

export default defineMini<View>({
  accent: 'lilac',
  watch: false,
  things: {
    home: { aliases: ['foundation', 'home'] },
    waste: { aliases: ['waste', 'waste pile', 'tableau'] },
    p8: { aliases: ['stock', 'turned card'] },
  },
  view(v, { myTurn, result, watching }) {
    const live = myTurn && !result && !watching;
    const count = built(v);
    const steps = live ? legal(v) : [];
    const over = live && stuck(v);
    const canUndo = live && v.undo.length > 0;
    const into = (i: number) => steps.filter((m) => m.to === i);
    const out = (i: number) => steps.filter((m) => m.from === i);

    const describe = (m: Step, at: number): MiniTap => {
      const c = top(v, m.from)!;
      const below = m.from === DECK ? null : v.waste[m.from - WASTE].slice(-2, -1)[0];
      const after =
        m.from === DECK
          ? v.left
            ? 'turns up the next card'
            : 'the last card of the deck'
          : below
            ? `uncovers the ${said(below)}`
            : `empties ${source(m.from)}`;
      let a11y: MiniA11y;
      if (m.to < WASTE) {
        const then = SEQUENCES[m.to][v.homes[m.to].length + 1];
        a11y = {
          label: `Build the ${said(c)} from ${source(m.from)} on ${STEPS[m.to]}`,
          thing: 'home',
          icon: 'build',
          value: aceLow(c),
          about: [
            count === 51
              ? 'wins the game'
              : then
                ? `that foundation then needs ${one(then)}`
                : 'finishes that foundation',
            count < 51 && after,
          ],
        };
      } else {
        const under = top(v, m.to);
        a11y = {
          label: `Put the ${said(c)} on pile ${m.to - WASTE + 1}`,
          thing: 'waste',
          icon: 'place',
          value: aceLow(c),
          about: [under ? `covers the ${said(under)}` : 'starts an empty pile', after],
        };
      }
      return { to: target(at), move: ['play', { from: m.from, to: m.to }], a11y };
    };

    const moves: MiniMove[] = [];
    for (let f = 0; f < 4; f++) {
      const all = into(f);
      if (all.length === 1) moves.push(describe(all[0], f));
      else
        for (const m of all)
          moves.push({
            ...describe(m, f),
            label: m.from === DECK ? 'From deck' : `From pile ${m.from - WASTE + 1}`,
            ask: `Which ${letter(wants(v, f))} goes on ${STEPS[f]}?`,
          });
    }
    v.waste.forEach((w, i) => {
      const at = WASTE + i;
      const up = out(at);
      if (!up.length) for (const m of into(at)) moves.push(describe(m, at));
      else if (up.length === 1) moves.push(describe(up[0], at));
      else
        for (const m of up)
          moves.push({
            ...describe(m, m.to),
            from: target(at),
            ask: `Pick a foundation for this ${rank(w[w.length - 1])}`,
          });
    });
    // Picking the deck card up first reaches every pile, even one that can build.
    if (v.card)
      for (const m of out(DECK))
        moves.push({
          ...describe(m, m.to),
          from: target(DECK),
          ask: `Where does the ${rank(v.card)} go?`,
        });
    if (canUndo) moves.push({ to: 'scene:undo', move: ['undo'], a11y: 'Undo the last move' });
    if (over)
      moves.push({
        to: target(DECK),
        move: ['finish'],
        a11y: { label: `Finish with ${count} cards built`, icon: 'yes', about: ['ends the game'] },
      });

    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const col = W / (Math.max(4, v.waste.length) + 1);
    const cw = Math.min(50, col - 10);
    const x0 = (k: number) => k * col + (col - cw) / 2;
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [x, y], size, fill });
    const card = (x: number, y: number, h: number, fill: MiniPaint, line: MiniPaint = 'ink') =>
      shapes.push({ rect: [x, y, cw, h, 7], fill, line, width: line === 'ink' ? 2 : 1.5 });
    const spot = (id: string, r: MiniSpot['r'], label: string, a11y: MiniA11y) =>
      spots.push({ id, r, label, a11y });

    // The deck card.
    const FH = 46;
    const dx = x0(0);
    const dc = dx + cw / 2;
    if (over) {
      card(dx, 3, FH, 'ink');
      text('Finish', dc, 3 + FH / 2, 14, 'paper');
    } else if (v.card) {
      if (v.left) card(dx + 3, 6, FH - 2, 'accent');
      card(dx, 3, FH - 2, 'paper');
      text(rank(v.card), dc, 3 + (FH - 2) / 2, 24);
    } else card(dx, 3, FH, 'soft', 'faint');
    text(v.card ? `${v.left} left` : 'Empty', dc, 66, 13, 'muted');
    spot('p8', [dx, 3, cw, FH], 'Deck', {
      label: v.card ? `Deck, ${said(v.card)} turned up` : 'Deck, empty',
      about: [!!v.card && `${cards(v.left)} left under it`],
    });

    // Foundations, each over the ranks it takes next.
    v.homes.forEach((h, f) => {
      const x = x0(f + 1);
      const cx = x + cw / 2;
      const next = SEQUENCES[f].slice(h.length);
      const c = h[h.length - 1];
      const lit = into(f).length > 0;
      card(x, 3, FH, lit ? 'hold' : next.length ? 'tint' : 'accent');
      text(rank(c), cx, 3 + FH / 2, 24);
      if (next.length > 1) {
        shapes.push({ rect: [x, 55, cw, 22, 6], fill: 'soft' });
        text(letter(next[0]), cx - 14, 66, 15, 'deep');
        next.slice(1, 3).forEach((n, k) => {
          text(letter(n), cx + 3 + k * 14, 66, 11, 'muted');
        });
      } else if (next.length) text(letter(next[0]), cx, 66, 15, 'deep');
      else text('Done', cx, 66, 13, 'muted');
      spot(`p${f}`, [x, 3, cw, FH], `Foundation by ${STEPS[f]}`, {
        label: `Foundation by ${STEPS[f]}, ${said(c)} on top`,
        thing: 'home',
        about: [
          next.length
            ? `needs ${next
                .slice(0, 4)
                .map((r) => RANKS[r])
                .join(', then ')}`
            : 'finished',
          `${h.length} of ${LENGTH} cards`,
          lit && 'a card fits here now',
        ],
      });
    });

    // Waste piles.
    const Y = 88;
    const TH = 44;
    const room = H - Y - TH - 4;
    if (count < 52)
      v.waste.forEach((w, i) => {
        const at = WASTE + i;
        const x = x0(i + 1);
        const cx = x + cw / 2;
        const ready = out(at).length > 0;
        const under = w.slice(0, -1).reverse();
        if (!w.length) {
          card(x, Y, TH, 'soft', 'faint');
          text(String(i + 1), cx, Y + TH / 2, 15, 'faint');
          spot(`p${at}`, [x, Y, cw, TH], `Pile ${i + 1}`, {
            label: `Pile ${i + 1}, empty`,
            thing: 'waste',
          });
          return;
        }
        const buried = w.slice(0, -1).slice(-SHOWN);
        const hidden = w.length - 1 - buried.length;
        const rows = buried.length;
        const step = rows ? Math.min(20, Math.floor(room / rows)) : 0;
        buried.forEach((c, k) => {
          const y = Y + k * step;
          card(x, y, step + 12, 'soft', 'muted');
          const t = k === 0 && hidden ? `+${hidden + 1}` : rank(c);
          text(t, cx, y + step / 2 + 1, Math.min(15, step - 2), 'muted');
        });
        const y = Y + rows * step;
        card(x, y, TH, ready ? 'hold' : 'paper');
        text(rank(w[w.length - 1]), cx, y + TH / 2, 24);
        spot(`p${at}`, [x, Y, cw, y + TH - Y], `Pile ${i + 1}`, {
          label: `Pile ${i + 1}, ${said(w[w.length - 1])} on top`,
          thing: 'waste',
          about: [
            ready && 'its top card fits a foundation',
            under.length > 0 && `under it: ${list(under.slice(0, 24))}`,
            under.length > 24 && `further down: ${list(under.slice(24, 48))}`,
          ],
        });
      });

    if (live) {
      const ink: MiniPaint = canUndo ? 'ink' : 'faint';
      card(dx, Y, TH, canUndo ? 'paper' : 'soft', ink);
      text('Undo', dc, Y + TH / 2, 15, ink);
      spot('undo', [dx, Y, cw, TH], 'Undo', { label: 'Undo' });
    }

    const ready = steps.some((m) => m.from !== DECK);
    const fits = out(DECK).some((m) => m.to < WASTE);
    let prompt = '';
    if (result) prompt = count === 52 ? 'Every foundation ends on a king' : 'No moves were left';
    else if (watching) prompt = `${count} of 52 cards built`;
    else if (over) prompt = canUndo ? 'No moves left. Undo or finish' : 'No moves left';
    else if (live) {
      if (!v.card) prompt = 'Deck done. Build from your piles';
      else if (ready) prompt = 'Tap a yellow card to build';
      else if (fits) prompt = 'This card fits. Build or save it';
      else prompt = 'Put the deck card on a pile';
    }

    return {
      score: `${count}/52`,
      prompt,
      a11y: {
        label: `${count} of 52 cards built on the foundations. ${
          v.card ? `${cards(v.left + 1)} left in the deck.` : 'The deck is empty.'
        }`,
        about: [
          !result &&
            `foundations need ${[0, 1, 2, 3].map((f) => (wants(v, f) ? RANKS[wants(v, f)] : 'nothing')).join(', ')}`,
        ],
      },
      parts: [
        {
          a11y: {
            label: 'Deck, four foundations, and waste piles',
            about: ['suits do not matter', live && 'yellow cards can be built now'],
          },
          scene: { width: W, height: count === 52 ? 82 : H, accent: 'lilac', shapes, spots },
        },
      ],
      moves,
    };
  },
});
