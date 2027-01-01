import {
  cardName,
  defineMini,
  type MiniA11y,
  type MiniCard,
  type MiniMove,
  type MiniPaint,
  type MiniPart,
  type MiniShape,
  type MiniSpot,
  type MiniTap,
  type PlayingCard,
  type Rank,
  rankLabel,
  rankValue,
  sortByRank,
} from 'zolvery';
import { groupOf, NONE, onto } from './pick';
import {
  BONUS,
  CANASTA,
  find,
  isCanasta,
  isWild,
  type Lay,
  laysFor,
  type Meld,
  OUT,
  type Play,
  plainLay,
  points,
  rankIn,
  type Tally,
  tally,
  tryLay,
  tryTake,
  type View,
  WILDS,
  wayOut,
  wildsIn,
  worth,
} from './rules';

const W = 296;
const r1 = (n: number) => Math.round(n * 10) / 10;

const FACES: Record<string, string> = { J: 'jacks', Q: 'queens', K: 'kings', A: 'aces' };
const plural = (r: string) => FACES[r] ?? `${r === 'T' ? '10' : r}s`;
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const said = (c: PlayingCard) => cardName(c).toLowerCase();
const sorted = (cards: PlayingCard[]) =>
  sortByRank(cards, { low: true, power: (c: PlayingCard) => (isWild(c) ? 0 : rankValue(c)) });
const wildWords = (n: number) => (n === 1 ? 'a wild 2' : 'two wild 2s');
const setName = (m: Meld) =>
  `${isCanasta(m) ? 'canasta' : 'set'} of ${plural(rankIn(m)!)}, ${many(m.length, 'card')}`;
const list = (bits: string[]) =>
  bits.length < 2 ? bits.join('') : `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}`;

function tell(turn: Play[]) {
  if (!turn.length) return '';
  const took = turn.find((p) => p.kind === 'take');
  const laid = turn.reduce((n, p) => n + (p.kind === 'lay' ? p.cards.length : 0), 0);
  const end = turn[turn.length - 1];
  const bits: string[] = [];
  if (took?.kind === 'take') bits.push(`took the pile of ${took.cards.length}`);
  if (laid) bits.push(`laid down ${many(laid, 'card')}`);
  if (end.kind === 'discard') bits.push(`discarded the ${said(end.card)}`);
  return `{${turn[0].seat}} ${bits.length ? list(bits) : 'drew a card'}.`;
}

export default defineMini<View>({
  accent: 'stone',
  scored: true,
  watch: false,
  lines: 0,
  things: {
    wild: { about: ['wild card'], aliases: ['wild', 'wild card', 'two'] },
    canasta: { about: [`worth ${BONUS} extra points`] },
    deck: { aliases: ['stock', 'draw pile'] },
    pile: { aliases: ['discard pile', 'pile'] },
    take: { icon: 'keep', aliases: ['take the pile', 'pick up the pile', 'grab the pile'] },
    lay: { icon: 'place', aliases: ['meld', 'play', 'put down'] },
    out: { icon: 'score', aliases: ['go out', 'finish'] },
  },
  view(v, { me, myTurn, result, watching }) {
    const them = 1 - me;
    const shapes: MiniShape[] = [];
    const spots: MiniSpot[] = [];
    const text = (t: string, x: number, y: number, size: number, fill: MiniPaint = 'ink') =>
      shapes.push({ text: t, at: [r1(x), r1(y)], size, fill });
    // A hand of more than 20 cards pages, which leaves less room for the table.
    const paged = v.cards.length > 20;
    const BAND = paged ? 40 : 52;
    const MID = BAND + 5;
    const MH = paged ? 34 : 40;
    const H = MID + MH + (paged ? 6 : 7) + BAND;
    const scene = (label: string, height = H): MiniPart => ({
      a11y: label,
      scene: { width: W, height, accent: 'stone', shapes, spots },
    });

    if (v.tally) {
      const rows: [string, (t: Tally) => number][] = [
        ['Cards laid down', (t) => t.cards],
        ['Canastas', (t) => t.canastas],
        ...(v.out === null
          ? []
          : [['Going out', (t: { out: number }) => t.out] as (typeof rows)[0]]),
        ['Left in hand', (t) => -t.left],
        ['Total', (t) => t.total],
      ];
      const cols = [me, them];
      cols.forEach((s, k) => {
        shapes.push({ piece: { seat: s }, at: [190 + k * 66, 16], size: 28 });
      });
      rows.forEach(([name, of], i) => {
        const y = 38 + i * 38;
        const total = name === 'Total';
        shapes.push({ rect: [0, y, W, 33, 8], fill: total ? 'tint' : 'soft' });
        text(name, 76, y + 16.5, 14);
        cols.forEach((s, k) => {
          text(String(of(v.tally![s])), 190 + k * 66, y + 16.5, total ? 17 : 15);
        });
        spots.push({
          id: `t${i}`,
          r: [0, y, W, 33],
          label: name,
          a11y: `${name}: ${cols.map((s) => `{${s}} ${of(v.tally![s])}`).join(', ')}`,
        });
      });
      const how = v.out === null ? 'The deck ran out' : `{${v.out}} went out`;
      return {
        prompt: how,
        a11y: `${how}.`,
        parts: [scene(how, 38 + rows.length * 38)],
      };
    }

    const live = myTurn && !result && !watching;
    const drawing = live && v.phase === 'draw';
    const playing = live && v.phase === 'play';
    const mine = v.melds[me];
    const hand = sorted(v.cards).slice(0, 40);
    const top: PlayingCard | undefined = v.pile[v.pile.length - 1];
    const taking = drawing ? tryTake(v.cards, mine, v.pile) : '';
    const canTake = typeof taking !== 'string';
    const out = playing ? wayOut(v.cards, mine) : null;
    const quick = playing && !out ? laysFor(mine, plainLay(v.cards, mine).melds) : [];
    const quickCount = quick.reduce((n, l) => n + l.cards.length, 0);

    const last: Play | undefined = v.plays[v.plays.length - 1];
    const recent: Play[] = [];
    if (last && (watching || last.seat !== me))
      for (let i = v.plays.length - 1; i >= 0 && v.plays[i].seat === last.seat; i--)
        recent.unshift(v.plays[i]);
    const news = tell(recent);

    // With more sets than fit side by side, they overlap and cards join them through Lay down.
    const crowded = Math.max(v.melds[0].length, v.melds[1].length) > 8;
    const side = (seat: number, y: number) => {
      const words = (m: Meld): MiniA11y => ({
        label: `{${seat}'s} ${setName(m)}`,
        value: m.length,
        ...(isCanasta(m) ? { thing: 'canasta' } : {}),
        about: [
          wildsIn(m) > 0 && `holds ${many(wildsIn(m), 'wild card')}`,
          `worth ${many(worth(m), 'point')}`,
        ],
      });
      const ms = v.melds[seat];
      shapes.push({ rect: [0, y, W, BAND, 10], fill: 'soft' });
      shapes.push({ piece: { seat }, at: [18, y + (paged ? 12 : 17)], size: paged ? 20 : 24 });
      shapes.push({ rect: [7, y + BAND - 17, 8, 11, 1.5], fill: 'paper', line: 'ink', width: 1.2 });
      text(String(v.counts[seat]), 24, y + BAND - 11, 12);
      spots.push({
        id: `p${seat}`,
        r: [0, y, 35, BAND],
        label: 'Player',
        a11y: {
          label: `{${seat}} {${seat}:hold|holds} ${many(v.counts[seat], 'card')}`,
          value: v.counts[seat],
          about: [!ms.length && 'no sets yet'],
        },
      });
      if (!ms.length) {
        text(
          seat === me && !watching ? 'Your sets go here' : 'No sets yet',
          165,
          y + BAND / 2,
          13,
          'muted',
        );
        return;
      }
      const each = Math.min(46, (W - 37) / ms.length);
      ms.forEach((m, i) => {
        const x = 36 + i * each;
        const big = isCanasta(m);
        const face = m.find((c) => !isWild(c))!;
        const cw = Math.max(30, Math.min(40, each - 4));
        const cx = r1(
          ms.length > 8 ? 36 + (i * (W - 37 - cw)) / (ms.length - 1) : x + (each - cw) / 2,
        );
        shapes.push({
          card: {
            card: face,
            sub: big ? String(m.length) : `${m.length}/${CANASTA}`,
            ...(big ? { tone: seat } : {}),
          },
          r: [cx, y + 3, r1(cw), BAND - 8],
        });
        if (big)
          shapes.push({
            piece: { mark: 'star', tone: 'yellow' },
            at: [r1(cx + cw - 5), y + 7],
            size: 15,
          });
        spots.push({
          id: `m${seat}-${rankIn(m)}`,
          r: [cx, y + 3, r1(cw), BAND - 8],
          label: plural(rankIn(m)!),
          a11y: words(m),
        });
      });
    };
    side(them, 0);
    side(me, H - BAND);

    // Deck, pile, and the main action.
    const cy = MID + MH / 2;
    const button = (x: number, w: number, card: MiniCard) => {
      const r: [number, number, number, number] = [x, MID, w, MH];
      shapes.push({ card, r });
      return r;
    };
    const DW = 80;
    const deckAt = shapes.length;
    const deckSpot = spots.length;
    spots.push({
      id: 'deck',
      r: button(2, DW, {
        label: drawing ? 'Draw' : 'Deck',
        sub: `${v.stock} left`,
        ...(drawing ? (canTake ? {} : { tone: 'dark' as const }) : { dim: true }),
      }),
      label: 'Deck',
      a11y: { label: `Deck, ${many(v.stock, 'card')} left`, value: v.stock },
    });

    const n = v.pile.length;
    const PX = 90;
    const AX = 214;
    const AW = 80;
    const room = (playing || canTake ? AX - 8 : W - 70) - PX;
    const fan = v.pile.slice(playing || canTake ? -5 : -8);
    const CW = 30;
    const step = fan.length > 1 ? Math.min(20, (room - CW) / (fan.length - 1)) : 0;
    fan.forEach((c, i) => {
      shapes.push({ card: c, r: [r1(PX + i * step), MID, CW, MH] });
    });
    if (!n) shapes.push({ rect: [PX, MID, CW, MH, 5], line: 'faint', width: 1.5 });
    const under = v.pile.slice(0, -1).reverse();
    const pileWords: MiniA11y | string = top
      ? {
          label: `Discard pile of ${many(n, 'card')}, ${said(top)} on top`,
          value: n,
          about: [
            under.length > 0 &&
              `under it: ${under.slice(0, 12).map(rankLabel).join(', ')}${under.length > 12 ? ', and more' : ''}`,
          ],
        }
      : 'Empty discard pile';
    if (canTake)
      spots.push({
        id: 'pile',
        r: button(AX, AW, { label: 'Take pile', sub: many(n, 'card'), tone: 'dark' }),
        label: 'Discard pile',
        a11y: pileWords,
      });
    else if (playing)
      spots.push({
        id: 'pile',
        r: button(AX, AW, { label: 'Discard', sub: n ? `pile of ${n}` : 'empty pile' }),
        label: 'Discard pile',
        a11y: pileWords,
      });
    else {
      text(n ? `Pile of ${n}` : 'Empty pile', n ? W - 34 : PX + 68, cy, 13, 'muted');
      spots.push({ id: 'pile', r: [PX, MID, W - PX, MH], label: 'Discard pile', a11y: pileWords });
    }

    const moves: MiniMove[] = [];
    const gain = (ms: Meld[]) => points(ms) - points(mine);

    if (drawing) {
      if (typeof taking !== 'string') {
        const m = find(taking.melds, rankIn([top!]))!;
        const was = find(mine, rankIn([top!]));
        const take: MiniTap = {
          to: 'scene:pile',
          move: ['take'],
          a11y: {
            label: n === 1 ? `Take the ${said(top!)}` : `Take ${n} cards from the pile`,
            thing: 'take',
            value: n,
            about: [
              `lays down the ${said(top!)} with your ${plural(top![0])}`,
              isCanasta(m) && !(was && isCanasta(was)) && 'makes a canasta',
              `scores ${many(gain(taking.melds), 'point')}`,
              n > 1 && `adds ${many(n - 1, 'card')} to your hand`,
              !taking.hand.length && 'goes out',
            ],
          },
        };
        spots.push({
          id: 'top',
          r: [r1(PX + (fan.length - 1) * step), MID, CW, MH],
          a11y: `${said(top!)} on top of the pile`,
        });
        moves.push(take, { ...take, to: 'scene:top' });
      }
      moves.push({
        to: 'scene:deck',
        move: ['draw'],
        a11y: {
          label: 'Draw a card',
          icon: 'draw',
          about: [
            v.stock === 1
              ? 'the last card, so this is the last turn'
              : `${v.stock} left in the deck`,
          ],
        },
      });
    }

    if (playing) {
      const at = (c: PlayingCard) => `hand:${hand.indexOf(c)}`;
      const wilds = hand.filter(isWild);
      const target = (r: Rank) => (find(mine, r) && !crowded ? `scene:m${me}-${r}` : 'scene:lay');

      const layTap = (
        l: Lay,
        from: string | undefined,
        to: string,
        ask?: string,
        menu = false,
      ): MiniTap | null => {
        const a = tryLay(v.cards, mine, [l]);
        if (typeof a === 'string') return null;
        const own = rankIn(l.cards);
        const r = own ?? l.onto!;
        const was = find(mine, r);
        const now = find(a.melds, r)!;
        const big = isCanasta(now) && !(was && isCanasta(was));
        const w = wildsIn(l.cards);
        const k = l.cards.length - w;
        const verb = big ? 'Make a canasta of' : was ? 'Add to your' : 'Lay down';
        const what = own
          ? was || big
            ? `${verb} ${plural(r)}${w ? ` with ${wildWords(w)}` : ''}`
            : `Lay down ${k} ${plural(r)}${w ? ` with ${wildWords(w)}` : ''}`
          : `Add ${wildWords(w)} to your ${plural(r)}`;
        const short = own
          ? `${big ? 'Canasta' : was ? 'Add' : 'Lay down'}${w ? ` with ${w === 1 ? 'a 2' : 'two 2s'}` : ''}`
          : `Add ${w === 1 ? 'one 2' : 'two 2s'}${crowded ? ` to ${plural(r)}` : ''}${big ? ', canasta' : ''}`;
        const a11y: MiniA11y = {
          label: what,
          thing: 'lay',
          value: gain(a.melds),
          about: [
            big && `makes a canasta for ${BONUS} extra points`,
            `scores ${many(gain(a.melds), 'point')}`,
            `the set has ${many(now.length, 'card')}`,
            a.hand.length
              ? `leaves ${many(a.hand.length, 'card')} in hand`
              : `goes out for ${OUT} more points`,
          ],
        };
        return {
          ...(from ? { from, ask } : {}),
          to,
          ...(menu ? { label: short } : {}),
          move: ['lay', [{ ...l }]],
          a11y,
        };
      };

      let fresh = false;
      const ranks = [...new Set(hand.filter((c) => !isWild(c)).map((c) => c[0] as Rank))];
      const options = new Map<Rank, Lay[]>();
      for (const r of ranks) {
        const group = groupOf(hand, hand.find((c) => c[0] === r)!);
        const ls: Lay[] = [];
        for (let k = 0; k <= Math.min(WILDS, wilds.length); k++) {
          const l = { cards: [...group, ...wilds.slice(0, k)] };
          if (typeof tryLay(v.cards, mine, [l]) !== 'string') ls.push(l);
        }
        options.set(r, ls);
        if (ls.length && (crowded || !find(mine, r))) fresh = true;
      }

      if (crowded && wilds.length && mine.some((m) => wildsIn(m) < WILDS)) fresh = true;
      // The main action takes the deck's place once a card is drawn.
      if (out || quickCount || fresh) {
        const r: [number, number, number, number] = [2, MID, DW, MH];
        shapes[deckAt] = {
          card: out
            ? { label: 'Go out', sub: `+${OUT} points`, tone: 'dark' }
            : quickCount
              ? { label: 'Lay down', sub: many(quickCount, 'card'), tone: 'dark' }
              : { label: 'Lay down', sub: 'pick a card' },
          r,
        };
        spots[deckSpot] = {
          id: 'lay',
          r,
          label: out ? 'Go out' : 'Lay down',
          a11y: {
            label: out ? 'Go out' : 'Lay down cards',
            about: [`${many(v.stock, 'card')} left in the deck`],
          },
        };
      }

      if (out) {
        const t = tally(out.melds, 0, true);
        moves.push({
          to: 'scene:lay',
          move: ['out'],
          a11y: {
            label: `Go out for ${OUT} extra points`,
            thing: 'out',
            about: [
              'lays down everything that fits and ends the game',
              `you finish with ${many(t.total, 'point')}`,
            ],
          },
        });
      } else if (quickCount) {
        const a = tryLay(v.cards, mine, quick);
        if (typeof a !== 'string')
          moves.push({
            to: 'scene:lay',
            move: ['lay', quick.map((l) => ({ ...l }))],
            a11y: {
              label: `Lay down all ${many(quickCount, 'matching card')}`,
              thing: 'lay',
              value: gain(a.melds),
              about: [
                `plays your ${list(quick.map((l) => plural(rankIn(l.cards)!)))}`.slice(0, 100),
                `scores ${many(gain(a.melds), 'point')}`,
                'keeps wild cards in hand',
              ],
            },
          });
      }
      // Tapping one of your own sets adds the cards that match it.
      for (const m of crowded ? [] : mine) {
        const l = onto(v.cards, mine, NONE, m);
        const t = l && layTap(l, undefined, target(rankIn(m)!));
        if (t) moves.push(t);
      }

      const discard = (c: PlayingCard, to: string, ask: string): MiniTap => ({
        from: at(c),
        to,
        ask,
        move: ['discard', c],
        a11y: {
          label:
            hand.length === 1 ? `Go out by discarding the ${said(c)}` : `Discard the ${said(c)}`,
          icon: 'discard',
          about: [
            hand.length === 1
              ? `goes out for ${OUT} extra points`
              : v.stock === 0
                ? 'ends the game'
                : 'ends your turn',
            isWild(c) && hand.length > 1 && 'nobody can take a pile with a 2 on top',
            !isWild(c) &&
              !!find(v.melds[them], c[0] as Rank) &&
              `{${them}} {${them}:have|has} ${plural(c[0])} down`,
            !isWild(c) && groupOf(hand, c).length > 1 && `splits your ${plural(c[0])}`,
          ],
        },
      });

      for (const c of hand) {
        const from = at(c);
        const taps: MiniTap[] = [];
        let ask = 'Tap Discard';
        if (isWild(c)) {
          const adds: Lay[] = [];
          for (const m of mine)
            for (let k = 1; k <= Math.min(WILDS, wilds.length); k++) {
              const l = { cards: wilds.slice(0, k), onto: rankIn(m)! };
              if (typeof tryLay(v.cards, mine, [l]) !== 'string') adds.push(l);
            }
          for (const l of adds) {
            const shared = adds.filter((o) => target(o.onto!) === target(l.onto!)).length > 1;
            taps.push(layTap(l, from, target(l.onto!), '', shared)!);
          }
          const grows = taps.length > 0;
          for (const r of ranks) {
            const l = options.get(r)!.find((o) => wildsIn(o.cards) === 1);
            if (!l) continue;
            for (const d of groupOf(hand, l.cards[0]).slice(0, hand.length > 16 ? 1 : 4))
              taps.push(layTap(l, from, at(d), '')!);
          }
          if (taps.length)
            ask = grows ? (crowded ? 'Tap Lay down' : 'Tap a set or pair') : 'Tap a pair';
        } else {
          const r = c[0] as Rank;
          const ls = options.get(r)!;
          for (const l of ls) taps.push(layTap(l, from, target(r), '', ls.length > 1)!);
          const one = ls.find((o) => wildsIn(o.cards) === 1);
          if (one && hand.length <= 16)
            for (const w of wilds) taps.push(layTap(one, from, at(w), '')!);
          if (ls.length) ask = find(mine, r) && !crowded ? 'Add or discard' : 'Lay or discard';
        }
        for (const t of taps) moves.push({ ...t, ask });
        moves.push(discard(c, 'scene:pile', ask));
        // Without "or", voice would take this for a confirmation and hold every such discard.
        if (!taps.length && !isWild(c)) moves.push(discard(c, from, 'Tap again or Discard'));
      }
    }

    const parts: MiniPart[] = [scene('Table')];
    if (!watching && !result && hand.length) {
      let i = v.plays.length - 1;
      while (i >= 0 && v.plays[i].kind === 'lay') i--;
      const opened: Play | undefined = v.plays[i];
      const arrived =
        playing && opened?.seat === me
          ? opened.kind === 'take'
            ? opened.cards
            : v.drew
              ? [v.drew]
              : []
          : [];
      const cards: MiniCard[] = hand.map((c) => {
        const match = canTake && c[0] === top![0];
        const isNew = arrived.includes(c);
        if (!match && !isNew && !isWild(c)) return c;
        return {
          card: c,
          ...(match ? { tone: 'green' as const } : {}),
          a11y: {
            ...(isWild(c) ? { thing: 'wild' } : {}),
            about: [match && 'matches the pile', isNew && 'new this turn'],
          },
        };
      });
      parts.push({ a11y: 'Your hand', hand: { cards, most: Math.max(12, hand.length) } });
    }

    let prompt = '';
    if (drawing) prompt = canTake ? 'Draw or take' : 'Draw a card';
    else if (playing)
      prompt = out ? 'You can go out!' : !v.stock ? 'Last turn' : `Deck: ${v.stock}`;
    else if (last && last.kind !== 'discard' && last.seat !== me)
      prompt = last.kind === 'take' ? 'Pile taken' : last.kind === 'lay' ? 'Cards laid down' : '';
    return {
      prompt,
      a11y: {
        label:
          `${news} ${drawing ? (canTake ? `Draw, or take the pile with your ${plural(top![0])}.` : 'Draw a card.') : playing ? (out ? 'You can go out now.' : !v.stock ? 'Last turn. Lay down what you can, then discard.' : 'Lay down sets, then discard.') : ''}`.trim() ||
          'Waiting for the next move.',
        about: [
          `{${them}} {${them}:hold|holds} ${many(v.counts[them], 'card')}`,
          `${many(v.stock, 'card')} in the deck`,
          top ? `${many(n, 'card')} in the pile, ${said(top)} on top` : 'the pile is empty',
          `a canasta is ${CANASTA} cards, or all 4 of a rank`,
        ],
      },
      parts,
      moves,
    };
  },
});
