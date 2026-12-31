import {
  aceLow,
  deal,
  deck,
  isCard,
  type PlayingCard,
  type Random,
  type Result,
  rankValue,
  refuse,
  type Seat,
} from 'zolvery';

export const MAX_TURNS = 80;

export interface Meld {
  cards: PlayingCard[];
  /** Who laid each card. */
  by: Seat[];
  owner?: Seat;
  run: boolean;
  /** For a run, the rank of its first card, 1 for a low ace. */
  low: number;
}

export interface Lay {
  cards: PlayingCard[];
  /** The meld to extend, or -1 for a new one. */
  onto: number;
}

export interface Scored {
  out: Seat | null;
  laid: number[];
  held: number[];
  hands: PlayingCard[][];
}

interface Table {
  target: number;
  hand: number;
  phase: 'draw' | 'play' | 'scored' | 'over';
  first: Seat;
  turn: Seat;
  turns: number;
  scores: number[];
  /** Bottom card first. */
  pile: PlayingCard[];
  melds: Meld[];
  /** Points each seat has laid this hand. */
  laid: number[];
  /** Cards laid on the latest turn. */
  fresh: PlayingCard[];
  news: { seat: Seat; took: number; card: PlayingCard | null } | null;
  scored: Scored | null;
  ready: boolean[];
}

export interface State extends Table {
  hands: PlayingCard[][];
  stock: PlayingCard[];
  /** Cards this seat drew or took this turn. */
  got: PlayingCard[];
}

export interface View extends Table {
  cards: PlayingCard[];
  left: number[];
  stock: number;
  got: PlayingCard[];
}

export function value(c: PlayingCard): number {
  const v = rankValue(c);
  return v === 14 ? 15 : v >= 10 ? 10 : 5;
}
export const sum = (cards: readonly PlayingCard[]) => cards.reduce((n, c) => n + value(c), 0);

const isRun = (cards: readonly PlayingCard[], power: (c: PlayingCard) => number) => {
  if (!cards.every((c) => c[1] === cards[0][1])) return false;
  const r = cards.map(power).sort((a, b) => a - b);
  return r.every((v, i) => i === 0 || v === r[i - 1] + 1);
};

/** Arranges cards as one meld, or null when they aren't one. Aces go high when they can. */
export function arrange(cards: readonly PlayingCard[], by: (c: PlayingCard) => Seat): Meld | null {
  if (cards.length < 3) return null;
  if (cards.every((c) => c[0] === cards[0][0]))
    return cards.length <= 4
      ? { cards: cards.slice(), by: cards.map(by), run: false, low: 0 }
      : null;
  const power = isRun(cards, rankValue) ? rankValue : isRun(cards, aceLow) ? aceLow : null;
  if (!power) return null;
  const sorted = cards.slice().sort((a, b) => power(a) - power(b));
  return { cards: sorted, by: sorted.map(by), run: true, low: power(sorted[0]) };
}

export const worth = (m: Meld, i: number) =>
  m.run && m.low === 1 && i === 0 ? 5 : value(m.cards[i]);

/** The meld grown by `cards`, or null when they don't fit. */
export function extend(m: Meld, cards: readonly PlayingCard[], seat: Seat): Meld | null {
  if (!cards.length) return null;
  const by = (c: PlayingCard) => {
    const i = m.cards.indexOf(c);
    return i < 0 ? seat : m.by[i];
  };
  const all = m.cards.concat(cards);
  if (!m.run) return all.every((c) => c[0] === m.cards[0][0]) ? arrange(all, by) : null;
  if (!cards.every((c) => c[1] === m.cards[0][1])) return null;
  // An ace stays where it was laid.
  const fixed = m.cards.some((c) => c[0] === 'A');
  const power = m.low === 1 ? aceLow : rankValue;
  if (fixed || !cards.some((c) => c[0] === 'A')) {
    if (!isRun(all, power)) return null;
    const sorted = all.sort((a, b) => power(a) - power(b));
    return { cards: sorted, by: sorted.map(by), run: true, low: power(sorted[0]) };
  }
  return arrange(all, by);
}

export function grown(melds: readonly Meld[], lay: Lay, seat: Seat): Meld | null {
  return lay.onto < 0 ? arrange(lay.cards, () => seat) : extend(melds[lay.onto], lay.cards, seat);
}

/** Points a lay earns. */
export function gain(melds: readonly Meld[], lay: Lay): number {
  const m = grown(melds, lay, 0);
  if (!m) return 0;
  let n = 0;
  m.cards.forEach((c, i) => {
    if (lay.cards.includes(c)) n += worth(m, i);
  });
  return n;
}

/** Every new meld of three or four cards in a hand. Longer runs grow by laying off. */
export function meldsIn(hand: readonly PlayingCard[]): PlayingCard[][] {
  const out: PlayingCard[][] = [];
  const at: Record<string, PlayingCard> = {};
  const byRank: PlayingCard[][] = [];
  for (const c of hand) {
    const v = rankValue(c);
    if (!byRank[v]) byRank[v] = [];
    byRank[v].push(c);
    at[c[1] + v] = c;
    if (v === 14) at[c[1] + 1] = c;
  }
  for (const g of byRank) {
    if (!g || g.length < 3) continue;
    out.push(g);
    if (g.length === 4) for (let i = 0; i < 4; i++) out.push(g.filter((_, j) => j !== i));
  }
  for (const s of 'CDHS')
    for (let v = 1; v <= 12; v++) {
      const a = at[s + v];
      const b = at[s + (v + 1)];
      const c = at[s + (v + 2)];
      if (a && b && c) out.push([a, b, c]);
    }
  return out;
}

/** The best single way to lay `card` from `hand`. */
export function useFor(
  card: PlayingCard,
  hand: readonly PlayingCard[],
  melds: readonly Meld[],
): Lay | null {
  let best: Lay | null = null;
  let top = -1;
  const consider = (lay: Lay, bonus = 0) => {
    const g = gain(melds, lay) + bonus;
    if (g > top) {
      top = g;
      best = lay;
    }
  };
  melds.forEach((m, onto) => {
    if (extend(m, [card], 0)) consider({ cards: [card], onto }, 12);
  });
  for (const cards of meldsIn(hand)) if (cards.includes(card)) consider({ cards, onto: -1 });
  return best;
}

/** A greedy plan that lays as much as it can. */
export function plan(hand: readonly PlayingCard[], table: readonly Meld[]): Lay[] {
  let rest = hand.slice();
  const melds = table.slice();
  const out: Lay[] = [];
  const apply = (lay: Lay) => {
    const m = grown(melds, lay, 0)!;
    if (lay.onto < 0) melds.push(m);
    else melds[lay.onto] = m;
    rest = rest.filter((c) => !lay.cards.includes(c));
    out.push(lay);
  };
  for (;;) {
    const options = meldsIn(rest);
    if (!options.length) break;
    const uses: Record<string, number> = {};
    for (const o of options) for (const c of o) uses[c] = (uses[c] ?? 0) + 1;
    let best = options[0];
    let top = -Infinity;
    for (const o of options) {
      const g = gain(melds, { cards: o, onto: -1 }) - o.reduce((n, c) => n + uses[c] * 2, 0);
      if (g > top) {
        top = g;
        best = o;
      }
    }
    apply({ cards: best, onto: -1 });
  }
  for (let again = true; again; ) {
    again = false;
    for (const c of rest) {
      const onto = melds.findIndex((m) => extend(m, [c], 0));
      if (onto >= 0) {
        apply({ cards: [c], onto });
        again = true;
        break;
      }
    }
  }
  return out;
}

function dealHand(s: State, random: Random) {
  const n = s.scores.length;
  const { hands, rest } = deal(deck('standard', random), n, n === 2 ? 13 : 7);
  s.hands = hands;
  s.pile = [rest[0]];
  s.stock = rest.slice(1);
  s.phase = 'draw';
  s.turn = s.first;
  s.turns = 0;
  s.melds = [];
  s.laid = hands.map(() => 0);
  s.fresh = [];
  s.news = null;
  s.got = [];
  s.scored = null;
  s.ready = hands.map(() => false);
}

export function start(seats: number, target: number, random: Random): State {
  const s = { target, hand: 1, first: 0, scores: Array<number>(seats).fill(0) } as State;
  dealHand(s, random);
  return s;
}

export const acting = (s: State): Seat[] =>
  s.phase === 'scored' ? s.ready.flatMap((r, i) => (r ? [] : [i])) : [s.turn];

export const maxHands = (target: number) => (target === 0 ? 1 : target <= 250 ? 5 : 8);

function finish(s: State, out: Seat | null) {
  const held = s.hands.map(sum);
  s.scored = { out, laid: s.laid, held, hands: s.hands };
  s.scores = s.scores.map((v, i) => v + s.laid[i] - held[i]);
  s.got = [];
  const top = Math.max(...s.scores);
  const clear = s.scores.filter((v) => v === top).length === 1;
  s.phase = (top >= s.target && clear) || s.hand >= maxHands(s.target) ? 'over' : 'scored';
}

function put(s: State, seat: Seat, lay: Lay) {
  const m = grown(s.melds, lay, seat);
  if (!m) refuse(lay.onto < 0 ? "Those cards don't make a set or a run" : "That doesn't fit there");
  s.laid[seat] += gain(s.melds, lay);
  if (lay.onto < 0) s.melds.push({ ...m, owner: seat });
  else s.melds[lay.onto] = { ...m, owner: s.melds[lay.onto].owner };
  s.hands[seat] = s.hands[seat].filter((c) => !lay.cards.includes(c));
  s.fresh = s.fresh.concat(lay.cards);
}

function begin(s: State, seat: Seat, got: PlayingCard[], took: number) {
  s.hands[seat] = s.hands[seat].concat(got);
  s.got = got;
  s.fresh = [];
  s.news = { seat, took, card: null };
  s.phase = 'play';
}

export function draw(s: State, seat: Seat) {
  if (s.phase !== 'draw') refuse('You already drew');
  if (!s.stock.length) refuse('The stock is empty');
  begin(s, seat, [s.stock.pop()!], 0);
}

export function stop(s: State) {
  if (s.phase !== 'draw' || s.stock.length) refuse('The stock still has cards');
  finish(s, null);
}

/** Takes a discard and every card on it, and lays the deepest one at once. */
export function take(s: State, seat: Seat, i: unknown) {
  if (s.phase !== 'draw') refuse('You already drew');
  if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= s.pile.length)
    refuse('Choose a card in the discard pile');
  const got = s.pile.slice(i);
  const lay = useFor(got[0], s.hands[seat].concat(got), s.melds);
  if (!lay) refuse("You can't lay that card down");
  s.pile = s.pile.slice(0, i);
  begin(s, seat, got, got.length);
  put(s, seat, lay);
  if (!s.hands[seat].length) finish(s, seat);
}

export function lay(s: State, seat: Seat, args: unknown) {
  if (s.phase !== 'play') refuse('Draw first');
  if (!Array.isArray(args) || !args.length || args.length > 30) refuse('Choose cards to lay down');
  for (const a of args) {
    const cards = a?.cards;
    const onto = a?.onto;
    if (!Array.isArray(cards) || !cards.length || cards.length > 13)
      refuse('Choose cards to lay down');
    if (!Number.isInteger(onto) || onto < -1 || onto >= s.melds.length)
      refuse('There is no such meld');
    cards.forEach((c: unknown, i: number) => {
      if (!isCard(c) || !s.hands[seat].includes(c) || cards.indexOf(c) !== i)
        refuse("That card isn't in your hand");
    });
    put(s, seat, { cards, onto });
  }
  if (!s.hands[seat].length) finish(s, seat);
}

export function discard(s: State, seat: Seat, card: unknown) {
  if (s.phase !== 'play') refuse('Draw first');
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  s.hands[seat] = s.hands[seat].filter((c) => c !== card);
  s.pile.push(card);
  s.got = [];
  s.news = { seat, took: s.news?.took ?? 0, card };
  s.turns++;
  if (!s.hands[seat].length) return finish(s, seat);
  if (s.turns >= MAX_TURNS) return finish(s, null);
  s.turn = (seat + 1) % s.hands.length;
  s.phase = 'draw';
}

export function next(s: State, seat: Seat, random: Random) {
  if (s.phase !== 'scored') refuse('Finish this hand first');
  if (s.ready[seat]) refuse("You're already ready");
  s.ready[seat] = true;
  if (!s.ready.every(Boolean)) return;
  s.hand++;
  s.first = (s.first + 1) % s.hands.length;
  dealHand(s, random);
}

export function outcome(s: State): Result | null {
  if (s.phase !== 'over') return null;
  const top = Math.max(...s.scores);
  const winners = s.scores.flatMap((v, i) => (v === top ? [i] : []));
  return { winners: winners.length === s.scores.length ? [] : winners };
}

export function see({ hands, stock, got, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    left: hands.map((h) => h.length),
    stock: stock.length,
    got: seat === t.turn ? got : [],
  };
}
