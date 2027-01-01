import {
  bestOf,
  deck,
  nextInPlay,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  sample,
  WIN,
} from 'zolvery';
import {
  apply,
  cost,
  type Laid,
  type OwnMove,
  options,
  PACK,
  type State,
  topOf,
  type View,
} from './rules';

const worth = (c: PlayingCard, trump: string) => rankValue(c) - 6 + (c[1] === trump ? 10 : 0);

/** How good it is to leave `c` for the next player. */
function lead(c: PlayingCard, hand: readonly PlayingCard[], mine: string, theirs: string) {
  const r = rankValue(c);
  if (hand.length === 1) return 0;
  if (c[1] === mine) return -20 - r;
  // Their ace of trumps hands them the whole pile. Their other trumps cost them five.
  if (c[1] === theirs) return r === 14 ? 40 : r - 1;
  return 20 - r;
}

function simple(s: State, seat: Seat, peek: readonly PlayingCard[]): OwnMove {
  const hand = s.hands[seat];
  const mine = s.trumps[seat];
  const top = topOf(s);
  const theirs = s.trumps[nextInPlay(seat, s.hands.length, s.out)];
  const list = options(hand, top, s.free, mine);
  if (s.free || !top) return ['play', bestOf(list, (c) => lead(c, hand, mine, theirs))!];
  if (!list.length) return ['take'];
  const best = bestOf(list, (c) => -worth(c, mine))!;
  if (hand.length > 6 && best[1] === mine && top[1] !== mine) {
    const gain = peek.slice(-cost(top, s.pile.length, mine)).filter((c) => c[1] === mine).length;
    if (gain >= 2) return ['take'];
  }
  return ['play', best];
}

function clone(s: State): State {
  return {
    ...s,
    out: s.out.slice(),
    steps: [],
    hands: s.hands.map((h) => h.slice()),
    pile: s.pile.slice(),
    gone: s.gone.slice(),
  };
}

function guess(v: View, seat: Seat, random: Random): State {
  const { cards, left, size, top, pair, peek, ...t } = v;
  const shown = peek.length ? peek : pair.map((l) => l.card);
  const seen = new Set<PlayingCard>([...cards, ...shown, ...v.gone]);
  for (const k of v.known) for (const c of k) seen.add(c);
  const pool = random.shuffle(deck(PACK).filter((c) => !seen.has(c)));
  const hands = left.map((n, i) => {
    if (i === seat) return cards.slice();
    const h = v.known[i].filter((c) => !shown.includes(c)).slice(0, n);
    while (h.length < n && pool.length) h.push(pool.pop()!);
    return h;
  });
  const pile: Laid[] = [];
  for (let i = 0; i < size - shown.length && pool.length; i++)
    pile.push({ card: pool.pop()!, by: seat, beat: false });
  for (const c of shown) pile.push({ card: c, by: seat, beat: false });
  return { ...t, out: t.out.slice(), steps: [], hands, pile };
}

function judge(s: State, seat: Seat): number {
  const place = s.out.indexOf(seat);
  if (place === 0) return 1000;
  if (place > 0) return 200 - place * 50;
  if (s.over) return -WIN / 1000;
  const power = (i: Seat) =>
    -s.hands[i].length * 8 + s.hands[i].reduce((n, c) => n + worth(c, s.trumps[i]), 0) * 0.5;
  let other = 0;
  let k = 0;
  s.hands.forEach((h, i) => {
    if (i !== seat && h.length) {
      other += power(i);
      k++;
    }
  });
  return power(seat) - (k ? other / k : 0);
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): OwnMove {
  const mine = v.trumps[seat];
  const list = options(v.cards, v.top, v.free, mine);
  const all: OwnMove[] = list.map((c) => ['play', c]);
  if (!v.free && v.top) all.push(['take']);
  if (all.length === 1) return all[0];

  const world = guess(v, seat, random);
  const plain = simple(world, seat, v.peek);
  if (strength === 'easy') {
    if (!v.free) return random.next() < 0.5 ? ['play', random.pick(list)] : plain;
    const plainSuit = list.filter((c) => c[1] !== mine);
    return random.next() < 0.2 ? ['play', random.pick(plainSuit.length ? plainSuit : list)] : plain;
  }
  const hard = strength === 'hard';
  if (!hard && random.next() < 0.5)
    return random.next() < 0.2 ? ['play', random.pick(list)] : plain;

  const theirs = v.trumps[nextInPlay(seat, v.left.length, v.out)];
  const rank = (c: PlayingCard) => (v.free ? lead(c, v.cards, mine, theirs) : -worth(c, mine));
  const tries: OwnMove[] = [plain];
  const key = JSON.stringify(plain);
  // One or two cards of each suit are enough to weigh.
  const perSuit: Record<string, number> = {};
  for (const c of list.slice().sort((a, b) => rank(b) - rank(a))) {
    const m: OwnMove = ['play', c];
    perSuit[c[1]] = (perSuit[c[1]] ?? 0) + 1;
    if (perSuit[c[1]] > 2 || tries.length >= 6 || JSON.stringify(m) === key) continue;
    tries.push(m);
  }
  if (!v.free && plain[0] !== 'take') tries.push(['take']);
  return sample<State, OwnMove>({
    moves: tries,
    random,
    nodes: hard ? 42 : 14,
    world: (r) => guess(v, seat, r),
    playout: (w, m) => {
      const s = clone(w);
      apply(s, m, true);
      for (let k = 0; k < (hard ? 14 : 8) && !s.over && !s.out.includes(seat); k++) {
        const x = s.turn;
        const top = topOf(s);
        const peek = top && !s.free ? s.pile.slice(-3).map((l) => l.card) : [];
        apply(s, simple(s, x, peek), true);
      }
      return judge(s, seat) + (m === plain ? 2 : 0);
    },
  }).move!;
}
