// Bots read only their own seat's view.
import {
  bestOf,
  deduce,
  beats as outranks,
  type Play,
  type PlayingCard,
  type Random,
  type Seat,
  type Strength,
  SUITS,
  type Suit,
  sample,
  suitOf,
} from 'zolvery';
import {
  BIDS,
  cardAt,
  points,
  pointsIn,
  power,
  rulesFor,
  SEATS,
  TRICKS,
  topMissing,
  type View,
} from './rules';

// Cards as numbers: suit * 10 + strength.
const CODE: Record<string, number> = {};
const CARD: PlayingCard[] = [];
SUITS.forEach((s, i) => {
  for (let p = 0; p < 10; p++) {
    CODE[cardAt(p, s)] = i * 10 + p;
    CARD.push(cardAt(p, s));
  }
});
const ALL = CARD.map((c) => CODE[c]);
const WORTH = [0, 0, 0, 0, 0, 2, 3, 4, 10, 11];
const SUIT = ALL.map((c) => (c / 10) | 0);
const POW = ALL.map((c) => c % 10);
const PTS = ALL.map((c) => WORTH[c % 10]);
/** What spending a card costs, by trump suit. */
const COST = [0, 1, 2, 3].map((t) =>
  ALL.map((c) => (SUIT[c] === t ? 12 + POW[c] * 2.2 + PTS[c] * 0.3 : PTS[c] + POW[c] * 0.1)),
);
const suit = (c: number) => SUIT[c];
const pow = (c: number) => POW[c];
const pts = (c: number) => PTS[c];
const beats = (c: number, b: number, t: number) => (SUIT[c] === SUIT[b] ? c > b : SUIT[c] === t);

/** How many card points a hand and its partner may expect with `s` as trump. */
export function estimate(cards: readonly PlayingCard[], s: Suit): number {
  let v = 30;
  for (const c of cards) {
    const p = power(c);
    if (c[1] === s) v += 5 + p * 0.8;
    else if (p >= 8) v += 4;
    else if (p >= 5) v += 1;
  }
  return v + power(topMissing(cards, s));
}

export const bestSuit = (cards: readonly PlayingCard[]) =>
  bestOf(SUITS, (s) => estimate(cards, s))!;

export function chooseBid(v: View, strength: Strength, random: Random): number | null {
  const noise = strength === 'easy' ? 14 : strength === 'medium' ? 8 : 3;
  const most = estimate(v.cards, bestSuit(v.cards)) + (random.next() - 0.5) * 2 * noise;
  const open = BIDS.filter((n) => v.auction.high === null || n > v.auction.high);
  return open.length && open[0] <= most ? open[0] : null;
}

export const chooseCall = (v: View) => topMissing(v.cards, bestSuit(v.cards));

/** The chance that each seat holds the called card, judged from how they played. */
export function suspicion(v: View, me: Seat): number[] {
  if (v.partner !== null) return SEATS.map((i) => (i === v.partner ? 1 : 0));
  const rules = rulesFor(v.trump);
  const lean = [0, 0, 0, 0, 0];
  const read = (trick: Play[]) => {
    let best = trick[0];
    let pot = points(best.card);
    for (let i = 1; i < trick.length; i++) {
      const { seat, card } = trick[i];
      const wins = outranks(card, best.card, suitOf(trick[0].card), rules);
      if (best.seat === v.caller && seat !== v.caller) {
        if (wins) lean[seat] -= 0.3 + pot * 0.08;
        else if (points(card) >= 10) lean[seat] += 1.4;
        else if (points(card) > 0) lean[seat] += 0.4;
      }
      if (wins) best = trick[i];
      pot += points(card);
    }
  };
  for (let i = 0; i < v.history.length; i += 5) read(v.history.slice(i, i + 5));
  if (v.trick.length) read(v.trick);
  return deduce({
    known: SEATS.map((i) => (i === me || i === v.caller ? false : null)),
    count: 1,
    lean: lean.map((l) => Math.max(-3, Math.min(3, l))),
  }).odds;
}

interface World {
  hands: number[][];
  trump: number;
  side: boolean[];
  lead: number;
  n: number;
  best: number;
  winner: number;
  pot: number;
  got: number;
  lost: number;
  left: number;
}

function step(w: World, c: number) {
  const seat = (w.lead + w.n) % 5;
  const h = w.hands[seat];
  const at = h.indexOf(c);
  const end = h.pop()!;
  if (at < h.length) h[at] = end;
  if (!w.n || beats(c, w.best, w.trump)) {
    w.best = c;
    w.winner = seat;
  }
  w.pot += PTS[c];
  if (++w.n < 5) return;
  if (w.side[w.winner]) w.got += w.pot;
  else w.lost += w.pot;
  w.n = 0;
  w.pot = 0;
  w.left--;
  w.lead = w.winner;
}

/** A quick, sensible card for the seat to play, with both sides known. */
function quick(w: World): number {
  const seat = (w.lead + w.n) % 5;
  const h = w.hands[seat];
  if (h.length === 1) return h[0];
  const t = w.trump;
  const cost = COST[t];
  const mine = w.side[seat];
  const best = w.best;
  const led = SUIT[best];
  let cheap = h[0];
  let gift = -1;
  let win = -1;
  let top = -1;
  let trumps = 0;
  for (let i = 0; i < h.length; i++) {
    const c = h[i];
    if (cost[c] < cost[cheap]) cheap = c;
    const s = SUIT[c];
    if (s === t) {
      trumps++;
      if (c > top) top = c;
    } else if (gift < 0 || PTS[c] > PTS[gift]) gift = c;
    if (w.n && (s === led ? c > best : s === t) && (win < 0 || cost[c] < cost[win])) win = c;
  }
  if (!w.n) {
    if (top >= 0 && ((mine && POW[top] >= 8 && trumps >= 2) || (w.left <= 2 && POW[top] >= 7)))
      return top;
    return cheap;
  }
  let foes = 0;
  for (let k = w.n + 1; k < 5; k++) if (w.side[(w.lead + k) % 5] !== mine) foes++;
  if (w.side[w.winner]) {
    const safe = !foes || (led === t && (POW[best] >= 8 || (foes === 1 && POW[best] >= 5)));
    return gift >= 0 && safe ? gift : cheap;
  }
  if (win < 0) return cheap;
  const plain = SUIT[win] !== t;
  if (!foes) {
    // The last to play takes what it can and banks its points.
    let take = win;
    for (let i = 0; i < h.length; i++) {
      const c = h[i];
      if (SUIT[c] === led && led !== t && c > best && PTS[c] > PTS[take]) take = c;
    }
    return w.pot + PTS[win] > 0 || plain || w.left <= 2 ? take : cheap;
  }
  if (top >= 0 && POW[top] >= 8 && (led !== t || top > best) && w.pot >= 10) return top;
  if (w.pot >= 10 || (plain && (w.pot >= 4 || PTS[win] < 10))) return win;
  return cheap;
}

function world(v: View, hands: number[][], partner: Seat): World {
  const trump = SUITS.indexOf(v.trump!);
  const side = SEATS.map((i) => i === v.caller || i === partner);
  let got = 0;
  let lost = 0;
  for (const i of SEATS)
    if (side[i]) got += v.taken[i];
    else lost += v.taken[i];
  const w: World = {
    hands,
    trump,
    side,
    lead: v.trick[0]?.seat ?? v.turn,
    n: v.trick.length,
    best: 0,
    winner: v.turn,
    pot: pointsIn(v.trick),
    got,
    lost,
    left: TRICKS - v.history.length / 5,
  };
  v.trick.forEach((p, i) => {
    const c = CODE[p.card];
    if (!i || beats(c, w.best, trump)) {
      w.best = c;
      w.winner = p.seat;
    }
  });
  return w;
}

export function chooseCard(v: View, me: Seat, strength: Strength, random: Random): PlayingCard {
  const cards = v.cards;
  if (cards.length === 1) return cards[0];
  if (strength === 'easy' && random.next() < 0.35) return random.pick(cards);
  const odds = suspicion(v, me);
  const mine = cards.map((c) => CODE[c]);
  const guess =
    CARD[
      quick(
        world(
          v,
          SEATS.map((i) => (i === me ? mine : [])),
          odds.indexOf(Math.max(...odds)),
        ),
      )
    ];
  if (strength === 'easy' || (strength === 'medium' && random.next() < 0.5)) return guess;

  const seen = new Set(mine);
  for (const p of v.history) seen.add(CODE[p.card]);
  for (const p of v.trick) seen.add(CODE[p.card]);
  const key = CODE[v.called!];
  const unseen = ALL.filter((c) => !seen.has(c) && c !== key);
  const size = SEATS.map((i) => TRICKS - v.history.filter((p) => p.seat === i).length);
  for (const p of v.trick) size[p.seat]--;
  const t = SUITS.indexOf(v.trump!);

  // Of cards side by side in a suit, try only one.
  const moves = [guess];
  for (const c of cards.slice().sort((a, b) => CODE[a] - CODE[b])) {
    const x = CODE[c];
    const twin = moves.some((m) => {
      const y = CODE[m];
      if (suit(x) !== suit(y) || pts(x) !== pts(y) || x === key || y === key) return false;
      for (let k = Math.min(x, y) + 1; k < Math.max(x, y); k++) if (!seen.has(k)) return false;
      return true;
    });
    if (!twin) moves.push(c);
  }
  if (moves.length === 1) return guess;
  const left = TRICKS - v.history.length / 5;
  const work = strength === 'hard' ? 1800 : 200;
  const rounds = Math.max(
    2,
    Math.min(strength === 'hard' ? 50 : 5, Math.floor(work / (moves.length * left))),
  );

  return sample({
    moves,
    random,
    nodes: moves.length * rounds,
    world: (r) => {
      let roll = r.next();
      let partner = odds.indexOf(Math.max(...odds));
      for (const i of SEATS) {
        roll -= odds[i];
        if (odds[i] > 0 && roll < 0) {
          partner = i;
          break;
        }
      }
      const pool = r.shuffle(unseen);
      const hands: number[][] = [[], [], [], [], []];
      hands[me] = mine;
      if (!seen.has(key)) hands[partner].push(key);
      // The caller likely holds more trumps than chance would give.
      const caller = v.caller!;
      if (caller !== me) {
        let want = Math.floor((size[caller] * 3) / 8);
        for (let i = pool.length - 1; i >= 0 && want > 0; i--)
          if (suit(pool[i]) === t) {
            hands[caller].push(pool[i]);
            pool.splice(i, 1);
            want--;
          }
      }
      for (const i of SEATS)
        if (i !== me) while (hands[i].length < size[i]) hands[i].push(pool.pop()!);
      return world(v, hands, partner);
    },
    playout: (w0, card) => {
      const o = w0.hands;
      const w = {
        ...w0,
        hands: [o[0].slice(), o[1].slice(), o[2].slice(), o[3].slice(), o[4].slice()],
      };
      step(w, CODE[card]);
      while (w.left && w.got < v.bid && w.lost <= 120 - v.bid) step(w, quick(w));
      const made = w.got >= v.bid ? 1 : -1;
      const edge = (w.got - w.lost) / 200;
      return (made + edge) * (w.side[me] ? 1 : -1);
    },
  }).move!;
}
