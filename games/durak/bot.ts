import {
  bestOf,
  boutCards,
  coverAttacks,
  deck,
  isOpenBout,
  type PlayingCard,
  type Random,
  rankValue,
  type Seat,
  type Strength,
  search,
  WIN,
} from 'zolvery';
import {
  apply,
  attacks,
  beatsWith,
  canPassOn,
  type DurakMove,
  defending,
  legal,
  PACK,
  type State,
  type View,
} from './rules';

const worth = (c: PlayingCard, trump: string) => rankValue(c) - 6 + (c[1] === trump ? 10 : 0);

const cheapest = (cards: readonly PlayingCard[], trump: string) =>
  cards.slice().sort((a, b) => worth(a, trump) - worth(b, trump));

/** The quick way to play, used by the bots and inside the search. */
function simple(
  s: View | State,
  hand: readonly PlayingCard[],
  left: readonly number[],
  stock: number,
): DurakMove {
  const trump = s.trump;
  if (defending(s)) {
    const sorted = cheapest(hand, trump);
    const pass = sorted.find((c) => canPassOn(s, left, c));
    if (pass && (pass[1] !== trump || stock <= 6)) return ['pass-on', pass];
    const open = s.bouts.flatMap((b, i) => (isOpenBout(b) ? [i] : []));
    const cover = coverAttacks(
      sorted,
      open.map((i) => s.bouts[i].attack!),
      beatsWith(trump),
    );
    return cover ? ['defend', [cover[0], open[0]]] : ['take'];
  }
  const options = cheapest(attacks(s, hand), trump);
  if (!options.length) return ['done'];
  const pick = bestOf(options, (c) => {
    const twins = hand.filter((x) => x !== c && x[0] === c[0] && x[1] !== trump).length;
    return twins * 1.5 - worth(c, trump);
  })!;
  if (!s.bouts.length || stock === 0) return ['attack', pick];
  const w = worth(pick, trump);
  if (s.taking) return w <= (stock > 6 ? 6 : 8) ? ['attack', pick] : ['done'];
  return w <= 8 ? ['attack', pick] : ['done'];
}

const counts = (s: State) => s.hands.map((h) => h.length);

function clone(s: State): State {
  return {
    ...s,
    bouts: s.bouts.slice(),
    passed: s.passed.slice(),
    out: s.out.slice(),
    gone: s.gone.slice(),
    known: s.known.map((k) => k.slice()),
    hands: s.hands.map((h) => h.slice()),
    stock: s.stock.slice(),
  };
}

/** Guesses the hidden hands from what `seat` has seen. */
function guess(v: View, seat: Seat, random: Random): State {
  const { cards, left, stock, ...t } = v;
  const seen = new Set<PlayingCard>([
    ...cards,
    ...v.gone,
    ...boutCards(v.bouts),
    ...v.known.flat(),
  ]);
  if (stock) seen.add(v.under);
  const pool = random.shuffle(deck(PACK).filter((c) => !seen.has(c)));
  const hands = left.map((n, i) => {
    if (i === seat) return cards.slice();
    const h = v.known[i].slice(0, n);
    while (h.length < n) h.push(pool.pop()!);
    return h;
  });
  return clone({ ...t, hands, stock: stock ? [...pool.slice(0, stock - 1), v.under] : [] });
}

function judge(s: State, seat: Seat): number {
  const place = s.out.indexOf(seat);
  if (place === 0) return WIN;
  if (s.over) return s.out.length && place < 0 ? -WIN : place > 0 ? -WIN / 4 : 0;
  if (place > 0) return 20;
  const power = (i: Seat) => {
    const h = s.hands[i];
    const sum = h.reduce((n, c) => n + worth(c, s.trump), 0);
    return -h.length * 6 + sum * 0.6 + (s.attacker === i ? 4 : 0);
  };
  let other = -Infinity;
  s.hands.forEach((h, i) => {
    if (i !== seat && h.length) other = Math.max(other, power(i));
  });
  return power(seat) - (other === -Infinity ? 0 : other);
}

/** Fewer moves to search: the cheapest answer to each attack. */
function trimmed(s: State): DurakMove[] {
  const hand = s.hands[s.turn];
  const all = legal(s, hand, counts(s));
  const best = new Map<number, DurakMove>();
  const out: DurakMove[] = [];
  for (const m of all) {
    if (m[0] !== 'defend') {
      out.push(m);
      continue;
    }
    const was = best.get(m[1][1]);
    if (!was || (was[0] === 'defend' && worth(m[1][0], s.trump) < worth(was[1][0], s.trump)))
      best.set(m[1][1], m);
  }
  return [...best.values(), ...out];
}

export function choose(v: View, seat: Seat, strength: Strength, random: Random): DurakMove {
  const all = legal(v, v.cards, v.left);
  if (all.length === 1) return all[0];

  if (strength === 'easy') {
    if (defending(v)) {
      const hits = all.filter((m) => m[0] !== 'take');
      return random.next() < 0.15 ? ['take'] : random.pick(hits);
    }
    const hits = all.filter((m) => m[0] === 'attack');
    if (v.bouts.length && random.next() < 0.4) return ['done'];
    return random.next() < 0.5 ? random.pick(hits) : simple(v, v.cards, v.left, v.stock);
  }

  const plain = simple(v, v.cards, v.left, v.stock);
  if (strength === 'medium') {
    if (random.next() < 0.12) return random.pick(all);
    return plain;
  }

  const total = v.left.reduce((a, b) => a + b, 0);
  const alive = v.left.length - v.out.length;
  const world = guess(v, seat, random);
  const root = trimmed(world);
  if (root.length === 1) return root[0];
  if (!v.stock && alive === 2 && total <= 14) {
    const found = search<State, DurakMove>(world, {
      moves: trimmed,
      apply: (s, m) => {
        const n = clone(s);
        apply(n, m);
        return n;
      },
      score: (s) => judge(s, seat),
      over: (s) => !!s.over,
      turn: (s) => s.turn,
      seat,
      nodes: 300,
      depth: 12,
      width: 4,
      order: (s, m) => (m[0] === 'attack' ? -worth(m[1], s.trump) : m[0] === 'defend' ? 5 : -20),
    });
    if (found.move) return found.move;
  }
  // Play each move out a few times on guessed hands.
  const key = JSON.stringify(plain);
  const same = (m: DurakMove) => JSON.stringify(m) === key;
  const tries = [plain, ...root.filter((m) => !same(m))].slice(0, 6);
  if (tries.length === 6 && !tries.some((m) => m[0] === 'done' || m[0] === 'take'))
    tries[5] = root[root.length - 1];
  const worlds = [world];
  while (worlds.length < 5) worlds.push(guess(v, seat, random));
  return bestOf(tries, (m) => {
    let sum = 0;
    for (const w of worlds) {
      const s = clone(w);
      apply(s, m);
      for (let k = 0; k < 10 && !s.over && !s.out.includes(seat); k++)
        apply(s, simple(s, s.hands[s.turn], counts(s), s.stock.length));
      sum += judge(s, seat);
    }
    return sum + (same(m) ? 4 : 0);
  })!;
}
