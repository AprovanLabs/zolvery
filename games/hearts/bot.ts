import {
  bestOf,
  deck,
  type Play,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  sample,
  suitOf,
} from 'zolvery';
import { HAND, legal, PASS, receiver, SEATS, score, type View, winnerOf } from './rules';

// The bot numbers cards from 0 to 51, thirteen per suit with hearts last, so
// that playing out whole hands stays cheap in the sandbox.
type Card = number;
const SUITS = ['C', 'D', 'S', 'H'] as const;
const SPADES = 2;
const HEARTS = 3;
const JACK = 9;
const QUEEN = 10;
const LADY = SPADES * 13 + QUEEN;
const FIRST_HEART = HEARTS * 13;

const CARDS = deck({ suits: SUITS });
const ALL = CARDS.map((_, i) => i);
const SUIT_AT = ALL.map((c) => Math.floor(c / 13));
const RANK_AT = ALL.map((c) => c % 13);
const suit = (c: Card) => SUIT_AT[c];
const rank = (c: Card) => RANK_AT[c];
const num = (c: PlayingCard): Card => SUITS.indexOf(suitOf(c)) * 13 + rankValue(c) - 2;
const nums = (cards: readonly PlayingCard[]) => cards.map(num);
const points = (c: Card) => (c === LADY ? 13 : c >= FIRST_HEART ? 1 : 0);
const total = (cards: readonly Card[]) => {
  let n = 0;
  for (let i = 0; i < cards.length; i++) n += points(cards[i]);
  return n;
};
function winning(trick: readonly Card[]) {
  let best = 0;
  const led = suit(trick[0]);
  for (let i = 1; i < trick.length; i++)
    if (suit(trick[i]) === led && trick[i] > trick[best]) best = i;
  return best;
}

const bySuit = (cards: readonly Card[]) => {
  const out: Card[][] = [[], [], [], []];
  for (const c of cards) out[suit(c)].push(c);
  return out;
};
const cheapest = (cards: readonly Card[], cost: (c: Card) => number) =>
  bestOf(cards, (c) => -cost(c))!;
const guards = (spades: readonly Card[]) => spades.filter((c) => c < LADY).length;

/** How eager a player is to get rid of a card before play. */
function passWorth(c: Card, suits: Card[][], level: Strength): number {
  const s = suit(c);
  const r = rank(c);
  if (level === 'easy') return r + (c === LADY ? 6 : 0);
  const held = suits[s];
  if (s === SPADES) {
    if (r < QUEEN) return r - 6;
    const low = guards(held);
    if (low >= 4) return r === QUEEN ? 2 : 6;
    return (r === QUEEN ? 30 : 24) - low * 2;
  }
  if (s === HEARTS) return r >= JACK ? r + 8 : r - 2;
  // Emptying a short suit makes room to throw points away.
  return held.length <= 3 ? r + (4 - held.length) * 3 : r;
}

export function choosePass(v: View, level: Strength, random: Random): PlayingCard[] {
  const hand = nums(v.cards);
  const suits = bySuit(hand);
  return hand
    .map((c) => ({
      c,
      w: passWorth(c, suits, level) + (level === 'easy' ? random.next() * 5 : 0),
    }))
    .sort((a, b) => b.w - a.w)
    .slice(0, PASS)
    .map(({ c }) => CARDS[c]);
}

/** Everything a careful player remembers. */
interface Table {
  me: Seat;
  hand: Card[];
  mine: Card[][];
  /** Cards still held by others, by suit. */
  out: Card[][];
  unseen: boolean[];
  /** voids[seat][suit] */
  voids: boolean[][];
  /** Holder of a card this seat passed, or -1. */
  holder: number[];
  trick: Card[];
  leader: Seat;
  /** Seats still to play after this one. */
  after: Seat[];
  index: number;
  broken: boolean;
  taken: number[];
  ladyOut: boolean;
  heartsOut: number;
  /** An opponent who may be shooting the moon, or -1. */
  threat: Seat;
  shooting: boolean;
}

function read(v: View, me: Seat, level: Strength): Table {
  const hand = nums(v.cards);
  const unseen = ALL.map(() => true);
  for (const c of hand) unseen[c] = false;
  const voids = SEATS.map(() => [false, false, false, false]);
  const watch = (trick: Play[]) => {
    if (!trick.length) return;
    const led = suit(num(trick[0].card));
    for (const p of trick) {
      const c = num(p.card);
      unseen[c] = false;
      if (suit(c) !== led) voids[p.seat][led] = true;
    }
  };
  v.done.forEach(watch);
  watch(v.trick);
  const holder = ALL.map(() => -1);
  for (const c of nums(v.gave ?? [])) if (unseen[c]) holder[c] = receiver(me, v.hand);

  const after: Seat[] = [];
  for (let i = v.trick.length + 1; i < 4; i++) after.push((v.leader + i) % 4);
  const out = bySuit(ALL.filter((c) => unseen[c]));
  const mine = bySuit(hand);
  const index = v.done.length;

  let threat = -1;
  let shooting = false;
  const takers = SEATS.filter((i) => v.taken[i] > 0);
  if (takers.length === 1) {
    const who = takers[0];
    const pts = v.taken[who];
    const won = v.done.filter((t) => winnerOf(t) === who).length;
    if (who !== me) {
      const alarm = level === 'hard' ? 8 : 14;
      if (pts >= alarm || (pts >= 5 && won >= 6) || (index >= 10 && pts >= 3)) threat = who;
    } else if (pts >= 10 && index >= 4) {
      // Go on only when nearly everything left wins.
      const losers = hand.filter((c) => out[suit(c)].some((o) => o > c)).length;
      shooting = losers <= (pts >= 16 ? 2 : 1);
    }
  }

  return {
    me,
    hand,
    mine,
    out,
    unseen,
    voids,
    holder,
    trick: v.trick.map((p) => num(p.card)),
    leader: v.leader,
    after,
    index,
    broken: v.broken,
    taken: v.taken,
    ladyOut: unseen[LADY],
    heartsOut: out[HEARTS].length,
    threat,
    shooting,
  };
}

const holders = (t: Table, s: number) =>
  SEATS.filter((i) => i !== t.me && !t.voids[i][s]).length || 1;

/** Chance that some seat in `seats` beats `c`. */
function beatChance(t: Table, c: Card, seats: readonly Seat[]): number {
  const s = suit(c);
  const higher = t.out[s].filter((o) => o > c);
  const able = seats.filter((i) => !t.voids[i][s]);
  if (!higher.length || !able.length) return 0;
  if (higher.some((o) => able.includes(t.holder[o]))) return 1;
  const share = Math.min(1, able.length / holders(t, s));
  return 1 - (1 - share * 0.95) ** higher.length;
}

/** How likely `seat` is to be out of suit `s`. */
function voidChance(t: Table, seat: Seat, s: number): number {
  if (t.voids[seat][s]) return 1;
  return (1 - 1 / Math.max(holders(t, s), 1.5)) ** t.out[s].length;
}

/** Points expected to land under `c` from the seats after this one. */
function incoming(t: Table, c: Card): number {
  if (t.index === 0) return 0;
  const s = suit(c);
  let pts = 0;
  for (const i of t.after) {
    const v = voidChance(t, i, s);
    pts += v * Math.min(2, 0.3 + t.heartsOut * 0.15);
    if (t.ladyOut) {
      const h = t.holder[LADY];
      const has = h < 0 ? 1 / 3 : h === i ? 1 : 0;
      if (s !== SPADES) pts += has * v * 13;
      else if (c > LADY) pts += has * 11;
    }
    if (s === HEARTS) pts += (1 - v) * 0.9;
  }
  return pts;
}

/** How dangerous it is to keep holding `c`. */
function danger(t: Table, c: Card): number {
  const s = suit(c);
  const r = rank(c);
  if (c === LADY) return 20 - Math.min(guards(t.mine[SPADES]), 5) * 1.5;
  const left = t.out[s].length;
  if (!left) return 0.5 + r * 0.02;
  let d = (t.out[s].filter((o) => o < c).length / left) * 10 + r * 0.3;
  if (s === SPADES) {
    if (c > LADY && t.ladyOut) d += 12;
    else if (c < LADY) d *= 0.5;
  } else if (t.mine[s].length <= 2) d += 1.5;
  if (s === HEARTS) d += 2;
  return d;
}

const highest = (cards: readonly Card[]) => cheapest(cards, (c) => -rank(c));
const smallest = (cards: readonly Card[]) => cheapest(cards, rank);

function easy(trick: Card[], options: Card[], random: Random): Card {
  if (random.next() < 0.3) return random.pick(options);
  if (!trick.length) return smallest(options);
  if (suit(options[0]) !== suit(trick[0])) return options.includes(LADY) ? LADY : highest(options);
  const top = trick[winning(trick)];
  const under = options.filter((c) => c < top);
  return under.length ? highest(under) : smallest(options);
}

function shoot(t: Table, options: Card[]): Card {
  if (!t.trick.length) {
    const sure = options.filter((c) => !t.out[suit(c)].some((o) => o > c));
    return cheapest(sure.length ? sure : options, (c) => -rank(c) + (c >= FIRST_HEART ? 3 : 0));
  }
  const top = t.trick[winning(t.trick)];
  if (suit(options[0]) !== suit(top)) return cheapest(options, (c) => rank(c) + points(c) * 20);
  const over = options.filter((c) => c > top);
  if (!over.length) return options[0];
  return t.after.length ? over[over.length - 1] : over[0];
}

function lead(t: Table, options: Card[]): Card {
  const haveLady = t.hand.includes(LADY);
  return cheapest(options, (c) => {
    if (c === LADY) return 40;
    const s = suit(c);
    const win = 1 - beatChance(t, c, t.after);
    const risk = incoming(t, c) + points(c);
    let k = win * (risk + 0.6) + rank(c) * 0.05;
    // Low spades smoke out the queen.
    if (s === SPADES && t.ladyOut && c < LADY)
      k -= t.mine[SPADES].some((o) => o > LADY) ? 0.4 : 1.2;
    if (s === SPADES && haveLady) k += 2;
    // Winning cheaply early sheds a high card.
    if (win > 0.5 && risk < 1 && t.index < 5) k -= danger(t, c) * 0.12;
    if (t.threat >= 0 && t.heartsOut && s === HEARTS && !beatChance(t, c, [t.threat])) k -= 4;
    return k;
  });
}

function discard(t: Table, options: Card[]): Card {
  const at = winning(t.trick);
  const taker = (t.leader + at) % 4;
  if (t.threat >= 0) {
    const settled = beatChance(t, t.trick[at], t.after) < 0.2;
    const pts = total(t.trick);
    if (taker === t.threat || (!settled && !pts)) {
      const safe = options.filter((c) => !points(c));
      if (safe.length) return cheapest(safe, (c) => -danger(t, c));
    } else if (settled && !pts) {
      const hearts = options.filter((c) => c >= FIRST_HEART);
      if (hearts.length) return hearts[hearts.length - 1];
    }
  }
  if (options.includes(LADY)) return LADY;
  return cheapest(options, (c) => -(danger(t, c) + (c >= FIRST_HEART ? 2.5 : 0)));
}

function follow(t: Table, options: Card[]): Card {
  const at = winning(t.trick);
  const top = t.trick[at];
  const taker = (t.leader + at) % 4;
  const pts = total(t.trick);
  const last = !t.after.length;
  return cheapest(options, (c) => {
    const now = pts + points(c);
    // Shedding a dangerous card is worth a little.
    let k = -danger(t, c) * 0.15;
    if (c < top) return k - rank(c) * 0.02 - (c === LADY ? 10 : 0);
    const win = 1 - beatChance(t, c, t.after);
    k += win * (now + incoming(t, c) + (last ? 0.3 : 0.8));
    if (t.threat >= 0 && (taker === t.threat || !last) && now > 0 && win > 0.6) k -= 18;
    return k;
  });
}

// Hard plays out the rest of the hand over guessed deals of the unseen cards.

/** Cards played out per decision. */
const BUDGET = 1200;
const MOST_DEALS = 20;

/** Deals the unseen cards to the others, respecting what is known. */
function guess(t: Table, counts: number[], random: Random): Card[][] {
  const hands: Card[][] = [[], [], [], []];
  hands[t.me] = t.hand;
  const others = SEATS.filter((s) => s !== t.me);
  const room = SUITS.map((_, s) => others.filter((i) => !t.voids[i][s]).length);
  const free: Card[] = [];
  for (const c of ALL) {
    if (!t.unseen[c]) continue;
    const h = t.holder[c];
    if (h >= 0) hands[h].push(c);
    else free.push(c);
  }
  // The most constrained cards go first.
  const order = random.shuffle(free).sort((a, b) => room[suit(a)] - room[suit(b)]);
  for (const c of order) {
    let open = others.filter((s) => hands[s].length < counts[s] && !t.voids[s][suit(c)]);
    if (!open.length) open = others.filter((s) => hands[s].length < counts[s]);
    let space = 0;
    for (const s of open) space += counts[s] - hands[s].length;
    let pick = random.int(1, space);
    for (const s of open) {
      pick -= counts[s] - hands[s].length;
      if (pick <= 0) {
        hands[s].push(c);
        break;
      }
    }
  }
  for (const s of others) hands[s].sort((a, b) => a - b);
  return hands;
}

// What the quick policy thinks of each card when leading and when discarding.
const LEAD = ALL.map((c) => (c === LADY ? 100 : rank(c) + (c > LADY && c < FIRST_HEART ? 8 : 0)));
const SHED = ALL.map((c) =>
  c === LADY ? 100 : rank(c) + (c >= FIRST_HEART ? 6 : c > LADY ? 10 : 0),
);
const OPEN = ALL.map((c) => (points(c) ? rank(c) - 50 : SHED[c]));

/** A quick, sensible index into a sorted `hand`, for playing out. */
function quick(
  hand: Card[],
  led: number,
  top: Card,
  clean: boolean,
  first: boolean,
  broken: boolean,
) {
  const n = hand.length;
  if (n === 1) return 0;
  let best = 0;
  if (led < 0) {
    let min = 1e9;
    for (let i = 0; i < n; i++) {
      const c = hand[i];
      if (c >= FIRST_HEART && !broken) break;
      if (LEAD[c] < min) {
        min = LEAD[c];
        best = i;
      }
    }
    return best;
  }
  let lo = 0;
  while (lo < n && SUIT_AT[hand[lo]] < led) lo++;
  if (lo < n && SUIT_AT[hand[lo]] === led) {
    let hi = lo;
    while (hi + 1 < n && SUIT_AT[hand[hi + 1]] === led) hi++;
    if (clean && led !== HEARTS) return hand[hi] === LADY && hi > lo ? hi - 1 : hi;
    let under = hi;
    while (under >= lo && hand[under] > top) under--;
    if (under >= lo) return under;
    if (clean) return hi;
    return hand[lo] === LADY && hi > lo ? lo + 1 : lo;
  }
  const worth = first ? OPEN : SHED;
  for (let i = 1; i < n; i++) if (worth[hand[i]] > worth[hand[best]]) best = i;
  return best;
}

function playout(t: Table, world: Card[][], move: Card): number {
  const hands = [world[0].slice(), world[1].slice(), world[2].slice(), world[3].slice()];
  const taken = t.taken.slice();
  let leader = t.leader;
  let broken = t.broken || move >= FIRST_HEART;
  hands[t.me].splice(hands[t.me].indexOf(move), 1);
  const now = t.trick.concat(move);
  let count = now.length;
  let led = SUIT_AT[now[0]];
  let at = winning(now);
  let top = now[at];
  let pts = total(now);
  for (let index = t.index; index < HAND; index++) {
    for (; count < 4; count++) {
      const h = hands[(leader + count) & 3];
      const i = quick(h, led, top, count === 3 && !pts, index === 0, broken);
      const c = h[i];
      h.splice(i, 1);
      if (led < 0) {
        led = SUIT_AT[c];
        top = c;
      } else if (c > top && SUIT_AT[c] === led) {
        top = c;
        at = count;
      }
      if (c >= FIRST_HEART) {
        broken = true;
        pts++;
      } else if (c === LADY) pts += 13;
    }
    leader = (leader + at) & 3;
    taken[leader] += pts;
    count = at = pts = 0;
    led = -1;
  }
  const p = score(taken).points;
  const others = (p[0] + p[1] + p[2] + p[3] - p[t.me]) / 3;
  return others * 0.5 - p[t.me];
}

/** Drops cards that play the same as a neighbor, with nothing unseen between them. */
function distinct(t: Table, options: Card[], keep: Card): Card[] {
  const top = t.trick.length ? t.trick[winning(t.trick)] : -1;
  const out: Card[] = [];
  for (const c of options) {
    const prev = out[out.length - 1];
    let same = prev !== undefined && suit(prev) === suit(c) && c !== LADY && prev !== LADY;
    for (let o = prev + 1; same && o < c; o++) if (o === top || t.unseen[o]) same = false;
    if (!same) out.push(c);
    else if (c === keep) out[out.length - 1] = c;
  }
  return out;
}

function search(t: Table, v: View, options: Card[], pick: Card, random: Random): Card {
  const moves = distinct(t, options, pick);
  if (moves.length === 1) return pick;
  const left = 52 - t.index * 4 - t.trick.length;
  const deals = Math.max(3, Math.min(MOST_DEALS, Math.floor(BUDGET / (left * moves.length))));
  const { move } = sample({
    moves,
    nodes: deals * moves.length,
    random,
    world: (r) => guess(t, v.counts, r),
    // The rule of thumb breaks near ties.
    playout: (w, c) => playout(t, w, c) + (c === pick ? 0.3 : 0),
  });
  return move!;
}

export function choosePlay(v: View, seat: Seat, level: Strength, random: Random): PlayingCard {
  const options = nums(legal(v.cards, v));
  if (options.length === 1) return CARDS[options[0]];
  if (level === 'easy')
    return CARDS[
      easy(
        v.trick.map((p) => num(p.card)),
        options,
        random,
      )
    ];
  const t = read(v, seat, level);
  let pick: Card;
  if (t.shooting) pick = shoot(t, options);
  else if (!t.trick.length) pick = lead(t, options);
  else if (suit(options[0]) !== suit(t.trick[0])) pick = discard(t, options);
  else pick = follow(t, options);
  return CARDS[level === 'hard' ? search(t, v, options, pick, random) : pick];
}
