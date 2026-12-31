import {
  deal,
  deck,
  findSets,
  isCard,
  isSet,
  type PlayingCard,
  RANKS,
  type Random,
  type Rank,
  type Result,
  rankOf,
  refuse,
  type Seat,
  type WildSetRules,
  without,
} from 'zolvery';

export const HAND = 11;
export const CANASTA = 5;
export const BONUS = 10;
export const OUT = 5;
export const WILDS = 2;

export const isWild = (c: PlayingCard) => c[0] === '2';
const RULES: WildSetRules = { wild: isWild, wilds: WILDS };

export type Meld = PlayingCard[];
/** Cards to lay down as one set. Wild cards alone name the set they join. */
export interface Lay {
  cards: PlayingCard[];
  onto?: Rank;
}

export const wildsIn = (m: readonly PlayingCard[]) => m.filter(isWild).length;
export const rankIn = (m: readonly PlayingCard[]): Rank | null => {
  const c = m.find((x) => !isWild(x));
  return c ? rankOf(c) : null;
};
export const isCanasta = (m: readonly PlayingCard[]) =>
  m.length >= CANASTA || m.length - wildsIn(m) >= 4;
export const hasCanasta = (ms: readonly Meld[]) => ms.some(isCanasta);
export const worth = (m: readonly PlayingCard[]) => m.length + (isCanasta(m) ? BONUS : 0);
export const points = (ms: readonly Meld[]) => ms.reduce((t, m) => t + worth(m), 0);
export const find = (ms: readonly Meld[], r: Rank | null) => ms.find((m) => rankIn(m) === r);

/** What everyone saw happen. */
export type Play =
  | { seat: Seat; kind: 'draw' }
  /** `cards` is the whole pile taken, and `laid` the cards that went into a set. */
  | { seat: Seat; kind: 'take'; cards: PlayingCard[]; laid: PlayingCard[] }
  | { seat: Seat; kind: 'lay'; cards: PlayingCard[] }
  | { seat: Seat; kind: 'discard'; card: PlayingCard };

export interface Tally {
  cards: number;
  canastas: number;
  left: number;
  out: number;
  total: number;
}

export interface Table {
  turn: Seat;
  phase: 'draw' | 'play' | 'over';
  pile: PlayingCard[];
  melds: Meld[][];
  plays: Play[];
  /** Who went out. */
  out: Seat | null;
  tally: Tally[] | null;
}

export interface State extends Table {
  hands: PlayingCard[][];
  stock: PlayingCard[];
  drew: PlayingCard | null;
}

export interface View extends Table {
  cards: PlayingCard[];
  counts: number[];
  stock: number;
  /** The card this player just drew. */
  drew: PlayingCard | null;
  /** Both hands once the game is over. */
  shown: PlayingCard[][];
}

export function start(random: Random): State {
  const all = deck('standard', random);
  const wilds = all.filter(isWild);
  const plain = all.filter((c) => !isWild(c));
  // Everyone starts with one wild card. The other two wait in the deck.
  const { hands, rest } = deal(plain, 2, HAND - 1);
  hands.forEach((h, i) => {
    h.push(wilds[i]);
  });
  return {
    turn: 0,
    phase: 'draw',
    pile: [rest[0]],
    melds: [[], []],
    plays: [],
    out: null,
    tally: null,
    hands,
    stock: random.shuffle([...rest.slice(1), ...wilds.slice(2)]),
    drew: null,
  };
}

const order = (m: Meld): Meld => [...m.filter((c) => !isWild(c)), ...m.filter(isWild)];

/** Adds cards to the set of their rank, or starts one. */
function grow(ms: Meld[], r: Rank, cards: readonly PlayingCard[]): Meld[] {
  const i = ms.findIndex((m) => rankIn(m) === r);
  if (i < 0) return [...ms, order(cards.slice())];
  return ms.map((m, k) => (k === i ? order([...m, ...cards]) : m));
}

export interface After {
  hand: PlayingCard[];
  melds: Meld[];
}

/** Why a hand can't be left like this after laying cards down. */
const short = (a: After) =>
  a.hand.length < 2 && !hasCanasta(a.melds)
    ? 'You need a canasta to go out, so keep two cards'
    : null;

/** The hand and sets after laying cards down, or why that can't be done. */
export function tryLay(hand: PlayingCard[], melds: Meld[], lays: unknown): After | string {
  if (!Array.isArray(lays) || !lays.length || lays.length > 12) return 'Choose cards to lay down';
  let left = hand;
  let ms = melds;
  for (const lay of lays as Lay[]) {
    const cards = lay?.cards;
    if (!Array.isArray(cards) || !cards.length || cards.length > 6)
      return 'Choose cards to lay down';
    for (const c of cards) {
      if (!isCard(c) || !left.includes(c)) return "That card isn't in your hand";
      left = without(left, c);
    }
    const own = rankIn(cards);
    if (own && cards.some((c) => !isWild(c) && c[0] !== own))
      return 'A set holds cards of one rank';
    const r = own ?? lay.onto;
    if (!r || !RANKS.includes(r) || (!own && !find(ms, r)))
      return 'Choose a set for your wild card';
    if (!find(ms, r) && !isSet(cards, RULES)) {
      if (wildsIn(cards) > WILDS) return 'A set holds at most two wild cards';
      if (cards.length - wildsIn(cards) < 2) return 'A set needs two matching cards';
      return 'A set needs three cards';
    }
    ms = grow(ms, r, cards);
    if (wildsIn(find(ms, r)!) > WILDS) return 'A set holds at most two wild cards';
  }
  const after = { hand: left, melds: ms };
  return short(after) ?? after;
}

/** The hand and sets after taking the pile, or why it can't be taken. */
export function tryTake(hand: PlayingCard[], melds: Meld[], pile: PlayingCard[]): After | string {
  const top = pile[pile.length - 1];
  if (!top) return 'The pile is empty';
  if (isWild(top)) return 'Nobody can take a pile with a wild card on top';
  const pair = hand.filter((c) => c[0] === top[0]);
  if (pair.length < 2) return 'You need a pair matching the top card to take the pile';
  const after = {
    hand: [...hand.filter((c) => c[0] !== top[0]), ...pile.slice(0, -1)],
    melds: grow(melds, rankOf(top), [...pair, top]),
  };
  return short(after) ?? after;
}

/** The moves that turn `before` into `after`. */
export function laysFor(before: Meld[], after: Meld[]): Lay[] {
  const out: Lay[] = [];
  for (const m of after) {
    const r = rankIn(m)!;
    const was = find(before, r) ?? [];
    const cards = m.filter((c) => !was.includes(c));
    if (cards.length) out.push(cards.every(isWild) ? { cards, onto: r } : { cards });
  }
  return out;
}

/** Plans sets from a hand. `score` values each set. */
export function plan(
  hand: PlayingCard[],
  melds: Meld[],
  score: (m: readonly PlayingCard[]) => number = worth,
): After {
  const p = findSets(hand, { ...RULES, laid: melds, score });
  return { hand: p.rest, melds: p.sets };
}

export const allowed = (a: After) => !short(a);

/** Every matching card that can go down, keeping wild cards in hand. */
export function plainLay(hand: PlayingCard[], melds: Meld[]): After {
  const wilds = hand.filter(isWild);
  const a = plan(
    hand.filter((c) => !isWild(c)),
    melds,
  );
  a.hand = [...a.hand, ...wilds];
  // Without a canasta, hold back the least valuable set until two cards stay.
  while (!allowed(a)) {
    const lays = laysFor(melds, a.melds);
    const drop = lays.slice().sort((x, y) => x.cards.length - y.cards.length)[0];
    const r = rankIn(drop.cards);
    const was = find(melds, r);
    a.melds = was
      ? a.melds.map((m) => (rankIn(m) === r ? was : m))
      : a.melds.filter((m) => rankIn(m) !== r);
    a.hand = [...a.hand, ...drop.cards];
  }
  return a;
}

/** The best way to empty the hand this turn, if there is one. */
export function wayOut(hand: PlayingCard[], melds: Meld[]): After | null {
  if (!hand.length) return null;
  // Leaving at most one card to discard matters most, then points.
  const a = plan(hand, melds, (m) => m.length * 100 + worth(m));
  if (a.hand.length > 1) return null;
  const b = plan(hand, melds);
  if (b.hand.length <= 1 && hasCanasta(b.melds) && points(b.melds) >= points(a.melds)) return b;
  return hasCanasta(a.melds) ? a : null;
}

export function tally(melds: Meld[], left: number, out: boolean): Tally {
  const cards = melds.reduce((t, m) => t + m.length, 0);
  const canastas = melds.filter(isCanasta).length * BONUS;
  const bonus = out ? OUT : 0;
  return { cards, canastas, left, out: bonus, total: cards + canastas - left + bonus };
}

function finish(s: State, out: Seat | null) {
  s.phase = 'over';
  s.out = out;
  s.drew = null;
  s.tally = [0, 1].map((i) => tally(s.melds[i], s.hands[i].length, out === i));
}

function expectPhase(s: State, phase: 'draw' | 'play') {
  if (s.phase === 'over') refuse('The game is over');
  if (s.phase !== phase)
    refuse(phase === 'draw' ? 'You already have your card' : 'Draw a card first');
}

export function drawCard(s: State, seat: Seat) {
  expectPhase(s, 'draw');
  s.drew = s.stock.pop()!;
  s.hands[seat] = [...s.hands[seat], s.drew];
  s.plays.push({ seat, kind: 'draw' });
  s.phase = 'play';
}

export function takePile(s: State, seat: Seat) {
  expectPhase(s, 'draw');
  const a = tryTake(s.hands[seat], s.melds[seat], s.pile);
  if (typeof a === 'string') refuse(a);
  const laid = laysFor(s.melds[seat], a.melds).flatMap((l) => l.cards);
  s.plays.push({ seat, kind: 'take', cards: s.pile, laid });
  s.hands[seat] = a.hand;
  s.melds[seat] = a.melds;
  s.pile = [];
  s.drew = null;
  s.phase = 'play';
  if (!a.hand.length) finish(s, seat);
}

export function layDown(s: State, seat: Seat, lays: unknown) {
  expectPhase(s, 'play');
  const a = tryLay(s.hands[seat], s.melds[seat], lays);
  if (typeof a === 'string') refuse(a);
  s.plays.push({ seat, kind: 'lay', cards: s.hands[seat].filter((c) => !a.hand.includes(c)) });
  s.hands[seat] = a.hand;
  s.melds[seat] = a.melds;
  if (!a.hand.length) finish(s, seat);
}

export function discard(s: State, seat: Seat, card: unknown) {
  expectPhase(s, 'play');
  if (!isCard(card) || !s.hands[seat].includes(card)) refuse("That card isn't in your hand");
  s.hands[seat] = without(s.hands[seat], card);
  s.pile = [...s.pile, card];
  s.plays.push({ seat, kind: 'discard', card });
  s.drew = null;
  if (!s.hands[seat].length) finish(s, seat);
  else if (!s.stock.length) finish(s, null);
  else {
    s.turn = 1 - seat;
    s.phase = 'draw';
  }
}

/** Lays down everything that fits and discards what is left, ending the game. */
export function goOut(s: State, seat: Seat) {
  expectPhase(s, 'play');
  const a = wayOut(s.hands[seat], s.melds[seat]);
  if (!a) refuse("You can't go out yet");
  const lays = laysFor(s.melds[seat], a.melds);
  if (lays.length) layDown(s, seat, lays);
  if (a.hand.length) discard(s, seat, a.hand[0]);
}

export function outcome(s: State): Result | null {
  if (!s.tally) return null;
  const [a, b] = s.tally.map((t) => t.total);
  if (a === b) return { winners: [], label: `Tied at ${a}` };
  return { winners: [a > b ? 0 : 1], label: `${Math.max(a, b)} to ${Math.min(a, b)}` };
}

export function see({ hands, stock, drew, ...t }: State, seat: Seat | null): View {
  return {
    ...t,
    cards: seat === null ? [] : hands[seat],
    counts: hands.map((h) => h.length),
    stock: stock.length,
    drew: seat === t.turn ? drew : null,
    shown: t.phase === 'over' ? hands : [],
  };
}

/** The table as it stood after the first `n` plays. */
export function rewind(v: View, n: number) {
  let pile = v.pile;
  let stock = v.stock;
  const counts = v.counts.slice();
  const melds = v.melds.map((ms) => ms.slice());
  const lift = (seat: Seat, cards: PlayingCard[]) => {
    melds[seat] = melds[seat]
      .map((m) => m.filter((c) => !cards.includes(c)))
      .filter((m) => m.length);
    counts[seat] += cards.length;
  };
  for (let i = v.plays.length - 1; i >= n; i--) {
    const p = v.plays[i];
    if (p.kind === 'draw') {
      stock++;
      counts[p.seat]--;
    } else if (p.kind === 'discard') {
      pile = pile.slice(0, -1);
      counts[p.seat]++;
    } else if (p.kind === 'lay') lift(p.seat, p.cards);
    else {
      lift(p.seat, p.laid);
      pile = p.cards;
      counts[p.seat] -= p.cards.length;
    }
  }
  return { pile, stock, counts, melds };
}
