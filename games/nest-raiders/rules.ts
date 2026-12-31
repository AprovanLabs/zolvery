import { type Random, type Result, refuse, type Seat, seatOrder, shuffle, without } from 'zolvery';

export const ROUNDS = 10;
export const HAND = 4;
/** Trinkets of a kind that make a hoard. */
export const SET = 3;
export const HOARD = 5;
export const TOP = 5;
export const MOST_THORNS = 2;

export const KIND_NAMES = ['Key', 'Button', 'Bell'];
export const KIND_PLURALS = ['Keys', 'Buttons', 'Bells'];

/**
 * A trinket card is its kind and how many it holds, such as `K2`. The rest
 * are `twigs`, `snatch`, `topple`, and `thorns`.
 */
export type NestCard = string;

export const kindOf = (c: NestCard) => (c.length === 2 ? 'KBL'.indexOf(c[0]) : -1);
export const countOf = (c: NestCard) => (c.length === 2 ? Number(c[1]) : 0);
export const isRaid = (c: NestCard) => c === 'snatch' || c === 'topple';

const ORDER = ['K2', 'K1', 'B2', 'B1', 'L2', 'L1', 'twigs', 'snatch', 'topple', 'thorns'];
const COPIES = [2, 6, 2, 6, 2, 6, 4, 6, 4, 5];

export const supply = (): NestCard[] => ORDER.flatMap((c, i) => Array<string>(COPIES[i]).fill(c));
const sorted = (cards: readonly NestCard[]) =>
  cards.slice().sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));

export interface Nest {
  /** Every trinket of each kind, hoarded or loose. */
  held: number[];
  /** Levels built. */
  height: number;
  thorns: number;
}

export const hoardsIn = (n: number) => Math.floor(n / SET);
export const looseIn = (n: number) => n % SET;
export const hoards = (n: Nest) => hoardsIn(n.held[0]) + hoardsIn(n.held[1]) + hoardsIn(n.held[2]);
export const loose = (n: Nest) => looseIn(n.held[0]) + looseIn(n.held[1]) + looseIn(n.held[2]);
export const hoardWorth = (n: Nest) => HOARD + n.height;
export const score = (n: Nest) => hoards(n) * hoardWorth(n) + loose(n) + n.thorns;

/** One turn: play `card`, or weave it into the nest. Raids name a rival and snatches a kind. */
export interface Play {
  card: NestCard;
  weave?: boolean;
  at?: Seat;
  kind?: number;
}

/** What the latest turn did. */
export interface News {
  by: Seat;
  card: NestCard;
  weave: boolean;
  at: Seat | null;
  kind: number;
  /** Levels gained. */
  built: number;
  blocked: boolean;
  /** Whether it finished a hoard. */
  hoard: boolean;
}

export interface State {
  nests: Nest[];
  hands: NestCard[][];
  deck: NestCard[];
  used: NestCard[];
  /** Turns taken so far. */
  turns: number;
  last: News | null;
}

export interface View {
  nests: Nest[];
  hand: NestCard[];
  turns: number;
  last: News | null;
}

export const emptyNest = (): Nest => ({ held: [0, 0, 0], height: 0, thorns: 0 });

export function start(seats: number, random: Random): State {
  const deck = shuffle(supply(), random);
  const first = random.int(0, 2);
  const nests = seatOrder(seats).map((i) => {
    const n = emptyNest();
    n.held[(first + i) % 3] = 1;
    return n;
  });
  const hands = seatOrder(seats).map(() => sorted(deck.splice(0, HAND)));
  return { nests, hands, deck, used: [], turns: 0, last: null };
}

export const over = (s: { nests: Nest[]; turns: number }) => s.turns >= ROUNDS * s.nests.length;
export const roundOf = (s: { nests: Nest[]; turns: number }) =>
  Math.min(ROUNDS, Math.floor(s.turns / s.nests.length) + 1);
export const turnOf = (s: { nests: Nest[]; turns: number }) => s.turns % s.nests.length;
/** Turns `seat` still has, counting one in progress. */
export const turnsLeft = (s: { nests: Nest[]; turns: number }, seat: Seat) => {
  const n = s.nests.length;
  const done = Math.floor(s.turns / n) + (seat < s.turns % n ? 1 : 0);
  return ROUNDS - done;
};

/** Every way `seat` may play `card` for its effect. */
export function playsOf(nests: Nest[], seat: Seat, card: NestCard): Play[] {
  const me = nests[seat];
  if (kindOf(card) >= 0) return [{ card }];
  if (card === 'twigs') return me.height < TOP ? [{ card }] : [];
  if (card === 'thorns') return me.thorns < MOST_THORNS ? [{ card }] : [];
  const out: Play[] = [];
  for (const at of seatOrder(nests.length, seat + 1)) {
    if (at === seat) continue;
    const them = nests[at];
    if (card === 'topple') {
      if (them.height > 0) out.push({ card, at });
    } else
      for (let kind = 0; kind < 3; kind++)
        if (looseIn(them.held[kind])) out.push({ card, at, kind });
  }
  return out;
}

/** Every legal turn for a hand, one per distinct card. */
export function legal(nests: Nest[], seat: Seat, hand: readonly NestCard[]): Play[] {
  const out: Play[] = [];
  hand.forEach((card, i) => {
    if (hand.indexOf(card) !== i) return;
    out.push(...playsOf(nests, seat, card), { card, weave: true });
  });
  return out;
}

/** Carries out a legal play in place. */
export function apply(nests: Nest[], by: Seat, p: Play): News {
  const me = nests[by];
  const news: News = {
    by,
    card: p.card,
    weave: !!p.weave,
    at: p.at ?? null,
    kind: p.kind ?? kindOf(p.card),
    built: 0,
    blocked: false,
    hoard: false,
  };
  const build = (k: number) => {
    news.built = Math.min(k, TOP - me.height);
    me.height += news.built;
  };
  const gain = (kind: number, k: number) => {
    const was = hoardsIn(me.held[kind]);
    me.held[kind] += k;
    news.hoard = hoardsIn(me.held[kind]) > was;
  };
  if (p.weave) build(1);
  else if (news.kind >= 0 && !isRaid(p.card)) gain(news.kind, countOf(p.card));
  else if (p.card === 'twigs') build(2);
  else if (p.card === 'thorns') me.thorns++;
  else {
    const them = nests[p.at!];
    if (them.thorns > 0) {
      them.thorns--;
      news.blocked = true;
    } else if (p.card === 'topple') {
      them.height--;
      build(1);
    } else {
      them.held[news.kind]--;
      gain(news.kind, 1);
    }
  }
  return news;
}

/** Why a card has no effect now. */
export function idle(card: NestCard) {
  if (card === 'twigs') return 'Your nest is as high as it goes';
  if (card === 'thorns') return `You already have ${MOST_THORNS} thorns`;
  if (card === 'topple') return 'No rival has built up yet';
  return 'No rival has a loose trinket';
}

export function act(s: State, seat: Seat, p: unknown, random: Random) {
  if (over(s)) refuse('The game is over');
  if (seat !== turnOf(s)) refuse("It isn't your turn");
  const { card, weave, at, kind } = (p && typeof p === 'object' ? p : {}) as Play;
  if (typeof card !== 'string' || !s.hands[seat].includes(card))
    refuse("That card isn't in your hand");
  let play: Play | undefined;
  if (weave === true) play = { card, weave: true };
  else {
    const options = playsOf(s.nests, seat, card);
    if (!options.length) refuse(idle(card));
    play = isRaid(card)
      ? options.find((o) => o.at === at && (card !== 'snatch' || o.kind === kind))
      : options[0];
    if (!play)
      refuse(card === 'snatch' ? "Choose a rival's loose trinket" : "Choose a rival's nest");
  }
  s.last = apply(s.nests, seat, play);
  s.used.push(card);
  s.turns++;
  let hand = without(s.hands[seat], card);
  if (turnsLeft(s, seat) > 0) {
    if (!s.deck.length) {
      s.deck = shuffle(s.used, random);
      s.used = [];
    }
    hand = sorted([...hand, s.deck.shift()!]);
  }
  s.hands[seat] = hand;
}

export const scores = (nests: Nest[]) => nests.map(score);

const trinkets = (n: Nest) => n.held[0] + n.held[1] + n.held[2];

export function outcome(s: State): Result | null {
  if (!over(s)) return null;
  const top = Math.max(...scores(s.nests));
  let winners = seatOrder(s.nests.length);
  const best = (by: (n: Nest) => number) => {
    const most = Math.max(...winners.map((i) => by(s.nests[i])));
    winners = winners.filter((i) => by(s.nests[i]) === most);
  };
  best(score);
  if (winners.length === 1) return { winners, label: `${top} points` };
  best(hoards);
  if (winners.length === 1) return { winners, label: `Tied on ${top}, won with more hoards` };
  best(trinkets);
  if (winners.length === 1) return { winners, label: `Tied on ${top}, won with more trinkets` };
  return { winners, label: `Tied on ${top} points` };
}

export const see = (s: State, seat: Seat | null): View => ({
  nests: s.nests,
  hand: seat === null ? [] : s.hands[seat],
  turns: s.turns,
  last: s.last,
});
