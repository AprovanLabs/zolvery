import {
  defineMini,
  type MiniA11y,
  type MiniMove,
  type MiniPaint,
  type MiniShape,
  type MiniSpot,
} from 'zolvery';
import { plan } from './bot';
import { describe, ITEMS, type Item, type Kind, plural } from './cards';
import {
  affords,
  after,
  type Bakery,
  choices,
  gained,
  KEEP,
  keeps,
  over,
  PASS,
  TURNS,
  tally,
  type View,
} from './rules';

const W = 296;
const H = 250;
const ROW = 32;
const TOP = 52;
const FOOT = 218;
const SIDE = 226;

const FILL: Record<Kind, MiniPaint> = {
  tip: 'soft',
  tool: 'blue',
  helper: 'green',
  recipe: 'accent',
};

/** Rough widths of the scene's letters, in hundredths of their size. */
const WIDE: Record<string, number> = {
  ' ': 22,
  i: 26,
  l: 26,
  j: 27,
  I: 27,
  t: 39,
  f: 39,
  r: 42,
  m: 91,
  w: 84,
  M: 89,
  W: 96,
  '1': 33,
  '+': 51,
  '/': 36,
  ',': 20,
  '.': 24,
};
function width(s: string, size: number) {
  let w = 0;
  for (const ch of s) w += WIDE[ch] ?? (/[A-ZÉ]/.test(ch) ? 66 : /\d/.test(ch) ? 61 : 58);
  return (w * size) / 100;
}
const r1 = (n: number) => Math.round(n * 10) / 10;

const said = (coins: number, points: number) =>
  [coins && plural(coins, 'coin'), points && plural(points, 'point')]
    .filter(Boolean)
    .join(' and ') || 'nothing';
const facts = (it: Item) =>
  describe(it)
    .split('. ')
    .map((f) => f.replace(/\.$/, ''));
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

type Sign = 'coin' | 'point' | 'draw';
type Bit = string | { n: string; of: Sign };

export default defineMini<View>({
  accent: 'clay',
  watch: false,
  things: {
    buy: { icon: 'keep', aliases: ['buy', 'get', 'purchase', 'take'] },
    skip: { icon: 'pass', aliases: ['pass', 'skip', 'buy nothing'] },
    hint: {
      icon: 'choose',
      about: ['marks a suggested move'],
      aliases: ['hint', 'clue', 'suggestion'],
    },
  },
  view(b, { myTurn, result, watching, daily, draft }) {
    const done = !!result || over(b);
    const live = myTurn && !done && !watching;
    const t = tally(b.own);
    const points = gained(b);
    const last = b.turn === TURNS - 1;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (s: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: s, at: [r1(x), r1(y)], size: r1(size), fill });

    const sign = (of: Sign, x: number, y: number, r: number) => {
      x = r1(x);
      y = r1(y);
      if (of === 'coin')
        shapes.push({ circle: [x, y, r1(r)], fill: 'yellow', line: 'ink', width: 1.3 });
      else if (of === 'draw')
        shapes.push({
          rect: [r1(x - r * 0.75), r1(y - r), r1(r * 1.5), r1(r * 2), 1.5],
          fill: 'green',
          line: 'ink',
          width: 1.3,
        });
      else {
        const path: number[] = [];
        for (let i = 0; i < 10; i++) {
          const a = (i * Math.PI) / 5 - Math.PI / 2;
          const k = i % 2 ? r * 0.55 : r * 1.25;
          path.push(r1(x + Math.cos(a) * k), r1(y + Math.sin(a) * k));
        }
        shapes.push({ path, closed: true, fill: 'deep' });
      }
    };
    /** Writes words and amounts in a line, from `x` or centered on it, shrunk to fit `room`. */
    const line = (
      bits: Bit[],
      x: number,
      y: number,
      size: number,
      room: number,
      o: { fill?: MiniPaint; mid?: boolean; end?: boolean } = {},
    ) => {
      const span = (bit: Bit, s: number) =>
        typeof bit === 'string' ? width(bit, s) : width(bit.n, s) + s * 1.05;
      const all = (s: number) =>
        bits.reduce((w, bit) => w + span(bit, s), 0) + (bits.length - 1) * s * 0.4;
      const s = Math.min(size, (size * room) / all(size));
      let at = o.mid ? x - all(s) / 2 : o.end ? x - all(s) : x;
      for (const bit of bits) {
        const words = typeof bit === 'string' ? bit : bit.n;
        text(words, at + width(words, s) / 2, y, s, o.fill);
        if (typeof bit !== 'string') sign(bit.of, at + width(words, s) + s * 0.6, y, s * 0.4);
        at += span(bit, s) + s * 0.4;
      }
      return at;
    };
    const amounts = (coins: number, pts: number, plus = ''): Bit[] => {
      const out: Bit[] = [];
      if (coins) out.push({ n: plus + coins, of: 'coin' });
      if (pts) out.push({ n: plus + pts, of: 'point' });
      return out;
    };

    // This turn.
    line([done ? 'Closing turn' : `Turn ${b.turn}/${TURNS}`], 2, 9, 13, 90);
    if (done) {
      if (b.par) line([`Target ${b.par}`], W - 2, 9, 13, 120, { end: true, fill: 'muted' });
    } else {
      const now: Bit[] = [{ n: String(b.coins), of: 'coin' }];
      if (b.kept) now.push(`(${b.kept} kept)`);
      if (points) now.push({ n: `+${points}`, of: 'point' });
      line(now, SIDE - 6, 9, 13, 130, { end: true });
      line([last ? 'Closing' : 'Next turn'], (SIDE + W) / 2, 9, 11, W - SIDE, {
        mid: true,
        fill: 'muted',
      });
    }

    const n = b.hand.length;
    const each = W / n;
    b.hand.forEach((i, j) => {
      const it = ITEMS[b.own[i]];
      const [c, p] = b.gave[j];
      const x = j * each;
      const fresh = b.fresh && j === 0;
      shapes.push({
        rect: [r1(x + 1.5), 20, r1(each - 3), 28, 6],
        fill: it.kind === 'tip' ? 'soft' : it.kind === 'recipe' ? 'tint' : 'paper',
        line: fresh ? 'deep' : it.kind === 'tip' ? 'faint' : 'ink',
        width: fresh ? 2.5 : 1.2,
      });
      line([it.name], x + each / 2, 28.5, 11, each - 8, { mid: true });
      const got = amounts(done ? 0 : c, p);
      if (!got.length) got.push(it.draw ? { n: `+${it.draw}`, of: 'draw' } : '–');
      line(got, x + each / 2, 40.5, 10.5, each - 8, { mid: true });
      spots.push({
        id: `h${j}`,
        r: [r1(x), 20, r1(each), 28],
        label: it.name,
        a11y: {
          label: `${it.name}, gave ${said(c, p)}`,
          about: [!!it.draw && `drew ${plural(it.draw, 'more card')}`, fresh && 'just bought'],
        },
      });
    });

    const scene = (label: string) => ({
      a11y: label,
      scene: { width: W, height: H, accent: 'clay' as const, shapes, spots },
    });
    const score = `${b.score} ${b.score === 1 ? 'pt' : 'pts'}`;

    if (done) {
      const rows = b.shelf
        .map((c, i) => ({ c, n: b.earned[i] }))
        .filter((r) => r.n > 0)
        .sort((x, y) => y.n - x.n);
      const list = [
        ...rows.map((r) => ({
          name: ITEMS[r.c].name,
          n: r.n,
          kind: ITEMS[r.c].kind as Kind | null,
        })),
        { name: 'Total', n: b.score, kind: null },
      ];
      list.forEach((r, i) => {
        const y = 60 + i * 31;
        shapes.push({ rect: [20, y, W - 40, 27, 7], fill: r.kind ? 'soft' : 'tint' });
        if (r.kind)
          shapes.push({ circle: [34, y + 13.5, 6], fill: FILL[r.kind], line: 'ink', width: 1.2 });
        line([r.name], 48, y + 13.5, 14, 120);
        line([{ n: String(r.n), of: 'point' }], W - 30, y + 13.5, 14, 80, { end: true });
        spots.push({
          id: `r${i}`,
          r: [20, y, W - 40, 27],
          label: r.name,
          a11y: { label: `${r.name}: ${plural(r.n, 'point')}`, value: r.n },
        });
      });
      const prompt = !b.par
        ? 'The ovens are off for the day'
        : b.score >= b.par
          ? 'You reached the target. Well baked'
          : `${plural(b.par - b.score, 'point')} short of the target`;
      return {
        prompt,
        score,
        a11y: {
          label: `The bakery closed with ${plural(b.score, 'point')}.`,
          about: [b.par > 0 && `the target was ${b.par}`],
        },
        parts: [scene('Points each card earned')],
      };
    }

    const open = choices(b).length > 1;
    const ahead = (next: Bakery) => (last ? said(0, gained(next)) : said(next.coins, gained(next)));
    const coming = (next: Bakery) => {
      const seen = new Map<string, number>();
      for (const i of next.hand)
        seen.set(ITEMS[next.own[i]].name, (seen.get(ITEMS[next.own[i]].name) ?? 0) + 1);
      return [...seen].map(([name, k]) => (k > 1 ? `${k}× ${name}` : name)).join(', ');
    };
    const when = last ? 'closing turn' : 'next turn';
    const moves: MiniMove[] = [];
    const free = !daily && !watching;
    const advises = live && free && open;
    // As in the full game, a hint only marks a move.
    const hint: number | null = advises && choices(b).includes(draft) ? draft : null;
    const tipFor = (h: number) =>
      h === PASS ? 'Try skipping this turn' : `Try buying ${ITEMS[b.shelf[h]].name}`;
    const tip = hint === null ? '' : tipFor(hint);
    const TIPPED = 'suggested by the hint';

    b.shelf.forEach((c, i) => {
      const it = ITEMS[c];
      const can = affords(b, i);
      const have = t.same[c] ?? 0;
      const y = TOP + i * ROW;
      const cy = y + ROW / 2;
      const ink: MiniPaint = can ? 'ink' : 'muted';
      shapes.push({
        rect: [1, y + 1.5, W - 2, ROW - 3, 7],
        fill: hint === i ? 'hold' : can ? 'paper' : 'soft',
        line: can ? 'ink' : 'faint',
        width: hint === i ? 2.6 : can ? 1.6 : 1,
      });
      shapes.push({ rect: [5, y + 6, 5, ROW - 12, 2.5], fill: FILL[it.kind] });
      shapes.push({
        circle: [25, cy, 10.5],
        fill: can ? 'yellow' : 'faint',
        line: ink,
        width: 1.3,
      });
      text(String(it.cost), 25, cy, 13, ink);

      const gives: Bit[] = [];
      if (it.draw) gives.push({ n: `+${it.draw}`, of: 'draw' });
      gives.push(...amounts(it.coins ?? 0, it.points ?? 0));
      const name: Bit[] = have ? [it.name, `×${have}`] : [it.name];
      const top = cy - 6.5;
      line(name, 42, top, 13, 82, { fill: ink });
      line(gives, SIDE - 6, top, 12, 88, { end: true, fill: ink });
      const extra: Bit[] = [];
      if (it.bonus)
        extra.push({ n: `+${it.bonus.n}`, of: it.bonus.gives === 'coins' ? 'coin' : 'point' });
      if (it.glaze) extra.push({ n: `+${it.glaze}`, of: 'point' });
      extra.push(it.brief ?? it.kind[0].toUpperCase() + it.kind.slice(1));
      line(extra, 42, cy + 7.5, 10.5, SIDE - 48, { fill: it.brief ? ink : 'muted' });

      shapes.push({ path: [SIDE, y + 6, SIDE, y + ROW - 6], line: 'faint', width: 1.2 });
      const about = [...facts(it), have > 0 && `you have ${have}`].filter(Boolean) as string[];
      const next = can ? after(b, i) : null;
      if (next) {
        const then = amounts(last ? 0 : next.coins, gained(next));
        line(
          then.length ? then : [{ n: '0', of: 'point' }],
          (SIDE + W) / 2 - 1,
          cy,
          11.5,
          W - SIDE - 10,
          { mid: true },
        );
      } else
        line([`${it.cost - b.coins} short`], (SIDE + W) / 2 - 1, cy, 11, W - SIDE - 10, {
          mid: true,
          fill: 'muted',
        });
      spots.push({
        id: `s${i}`,
        r: [0, y, W, ROW],
        label: it.name,
        a11y: {
          label: `${it.name}, ${it.kind}, costs ${plural(it.cost, 'coin')}`,
          value: it.cost,
          about: can
            ? [...(hint === i ? [TIPPED] : []), ...about].slice(0, 5)
            : ['too dear for now', ...about].slice(0, 5),
        },
      });
      if (live && next) {
        const kept = keeps(b, i);
        const a11y: MiniA11y = {
          label: `Buy ${it.name} for ${plural(it.cost, 'coin')}`,
          thing: 'buy',
          caution: daily ? `${when} gives ${ahead(next)}, and this can't be undone` : false,
          value: it.cost,
          about: [
            hint === i && TIPPED,
            `${when} gives ${ahead(next)}`,
            !last && kept > 0 && `keeps ${plural(kept, 'coin')}`,
            ...facts(it),
            have > 0 && `you have ${have}`,
          ]
            .filter(Boolean)
            .slice(0, 5) as string[],
        };
        if (plain(it.name) !== it.name.toLowerCase()) a11y.aliases = [plain(it.name)];
        moves.push({
          to: `scene:s${i}`,
          confirm: true,
          ask: `${last ? 'Closing' : 'Next'}: ${coming(next)}`,
          label: `Buy ${it.name} for ${it.cost}`,
          mark: 'coin',
          move: ['buy', i],
          a11y,
        });
      }
    });

    const button = (
      id: string,
      bits: Bit[],
      label: string,
      x: number,
      w: number,
      on: boolean,
      dark = false,
      a11y?: string,
      lit = false,
    ) => {
      shapes.push({
        rect: [x + 1, FOOT + 1, w - 2, 30, 9],
        fill: dark ? 'ink' : lit ? 'hold' : on ? 'paper' : 'soft',
        line: on ? 'ink' : 'faint',
        width: 1.8,
      });
      line(bits, x + w / 2, FOOT + 16, 13, w - 10, {
        mid: true,
        fill: dark ? 'paper' : on ? 'ink' : 'faint',
      });
      spots.push({ id, r: [x, FOOT, w, 32], label, a11y: a11y ?? label });
    };
    const skip = after(b, PASS);
    const kept = keeps(b, PASS);
    const lost = b.coins - kept;
    const skipWords = open ? 'Skip' : last ? 'Close up' : 'Next turn';
    if (free) {
      button('undo', ['Undo'], 'Undo', 0, 62, live && b.undo);
      button('advise', ['Hint'], 'Hint', 68, 62, live && open, false, undefined, hint !== null);
    }
    const then = amounts(last ? 0 : skip.coins, gained(skip));
    button(
      'skip',
      [skipWords, ...(then.length ? then : [{ n: '0', of: 'point' } as Bit])],
      skipWords,
      free ? 136 : 0,
      free ? W - 136 : W,
      live,
      false,
      `${skipWords}: ${when} gives ${ahead(skip)}`,
      hint === PASS,
    );

    if (live) {
      if (free && b.undo)
        moves.push({
          to: 'scene:undo',
          move: ['undo'],
          a11y: { label: 'Undo the last turn', icon: 'undo' },
        });
      moves.push({
        to: 'scene:skip',
        move: ['pass'],
        a11y: {
          label: open ? 'Skip this turn' : skipWords,
          thing: 'skip',
          ...(daily && open
            ? { caution: `${when} gives ${ahead(skip)}, and this can't be undone` }
            : {}),
          about: [
            hint === PASS && TIPPED,
            `${when} gives ${ahead(skip)}`,
            !last && kept > 0 && `keeps ${plural(kept, 'coin')}`,
            !last && lost > 0 && `loses ${plural(lost, 'coin')}, since only ${KEEP} are kept`,
            `coming: ${coming(skip)}`,
          ],
        },
      });
      if (advises && hint === null) {
        const h = plan(b, 2);
        moves.push({
          to: 'scene:advise',
          draft: h,
          news: tipFor(h),
          a11y: { label: 'Show a hint', thing: 'hint' },
        });
      }
    }

    let prompt = '';
    if (live) {
      if (!open) prompt = 'Nothing on the shelf is in reach';
      else if (tip) prompt = tip;
      else if (last) prompt = 'Last chance to buy';
      else if (b.turn === 1) prompt = 'Buy a card to draw next turn';
      else prompt = 'Pick a card to buy, or skip';
    }
    const deck = [0, ...b.shelf]
      .filter((c) => t.same[c])
      .map((c) => `${t.same[c]} ${ITEMS[c].name}`)
      .join(', ');
    return {
      prompt,
      score,
      a11y: {
        label: `Turn ${b.turn} of ${TURNS}. You have ${plural(b.coins, 'coin')} and ${plural(b.score, 'point')}.`,
        about: [
          tip && `hint: ${tip[0].toLowerCase()}${tip.slice(1)}`,
          `this turn gave ${said(b.coins - b.kept, points)}`,
          b.kept > 0 && `${plural(b.kept, 'coin')} kept from last turn`,
          `deck of ${plural(t.total, 'card')}: ${deck}`,
          last && 'last chance to buy',
        ],
      },
      parts: [scene('Counter and shelf')],
      moves,
      ...(advises ? { draft: { name: 'hint' } } : {}),
    };
  },
});
