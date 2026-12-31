import { ITEMS, KIND } from './cards';
import {
  after,
  type Bakery,
  choices,
  copy,
  counted,
  HAND,
  MOST,
  order,
  over,
  owned,
  PASS,
  step,
  type Tally,
  TURNS,
  tally,
  times,
} from './rules';

interface Rate {
  coins: number;
  points: number;
  /** The share of the deck drawn each turn. */
  share: number;
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** What a deck gives in an average turn. */
function rate(t: Tally, all: number[]): Rate {
  const n = t.total;
  let draw = 0;
  let glaze = 0;
  for (const c of all) {
    const m = t.same[c];
    if (!m) continue;
    draw += (ITEMS[c].draw ?? 0) * m;
    glaze += (ITEMS[c].glaze ?? 0) * m;
  }
  const size = Math.min(MOST, n, HAND / (1 - Math.min(0.6, draw / n)));
  const share = size / n;
  const others = size - 1;
  let coins = 0;
  let points = 0;
  let later = 0;
  for (const c of all) {
    const m = t.same[c];
    if (!m) continue;
    const it = ITEMS[c];
    let co = it.coins ?? 0;
    let po = it.points ?? 0;
    if (KIND[c] === 3) po += (glaze / n) * others;
    const x = it.bonus;
    if (x) {
      let v = 0;
      const have = owned(x.count, t, c);
      const k = counted(x.count);
      if (have >= 0) v = times(it, have);
      else if (x.count === 'coins') later += (m * x.n) / (x.every ?? 1);
      else if (x.count === 'hand') v = clamp((size - (x.least ?? 0) + 1) / 2);
      else {
        const e = ((t.kinds[k] - (KIND[c] === k ? 1 : 0)) / Math.max(1, n - 1)) * others;
        v = x.most !== undefined ? clamp(1 - e / (x.most + 2)) : e;
      }
      if (x.gives === 'coins') co += x.n * v;
      else po += x.n * v;
    }
    coins += co * m * share;
    points += po * m * share;
  }
  return { coins, points: points + later * share * Math.max(0, coins - 1), share };
}

interface Outlook {
  /** Points one more coin is worth for each later play of what it buys. */
  lift: number;
  gains: { coins: number; points: number; share: number }[];
}

const TOP = 24;
function worthAt(curve: number[], coins: number) {
  const at = (x: number) => {
    const y = Math.max(0, Math.min(TOP - 0.01, x));
    const i = Math.floor(y);
    return curve[i] + (curve[i + 1] - curve[i]) * (y - i);
  };
  return (at(coins - 2) + 2 * at(coins) + at(coins + 2)) / 4;
}

function outlook(shelf: number[], own: number[]): Outlook {
  const all = [0, ...shelf];
  const held = own.map((c) => (c >= 0 && ITEMS[c].once ? -1 : c));
  const before = rate(tally(held), all);
  const gains = shelf.map((c) => {
    held.push(c);
    const now = rate(tally(held), all);
    held.pop();
    return {
      coins: (now.coins - before.coins) / now.share,
      points: (now.points - before.points) / now.share,
      share: now.share,
    };
  });
  const curve: number[] = [];
  let top = 0;
  for (let k = 0; k <= TOP; k++) {
    for (let i = 0; i < shelf.length; i++) {
      const it = ITEMS[shelf[i]];
      if (it.cost === k) top = Math.max(top, it.once ? gains[i].points / 2.5 : gains[i].points);
    }
    curve.push(top + 0.5 * k);
  }
  return { lift: (worthAt(curve, before.coins + 3) - worthAt(curve, before.coins + 1)) / 2, gains };
}

type Memo = Map<string, Outlook>;

function look(b: Bakery, memo?: Memo): Outlook {
  if (!memo) return outlook(b.shelf, b.own);
  const n = [0, 0, 0, 0, 0];
  for (let i = 6; i < b.own.length; i++) if (b.own[i] >= 0) n[b.shelf.indexOf(b.own[i])]++;
  const key = n.join();
  let o = memo.get(key);
  if (!o) {
    o = outlook(b.shelf, b.own);
    memo.set(key, o);
  }
  return o;
}

/** Roughly how many points buying this now adds by closing time. */
function judge(b: Bakery, o: Outlook, pick: number): number {
  if (pick === PASS) return 0;
  const left = TURNS - b.turn;
  const it = ITEMS[b.shelf[pick]];
  const g = o.gains[pick];
  const plays = it.once ? 1 : 1 + (left - 1) * g.share;
  let v = g.points * plays;
  for (let k = 0; k < plays; k++) {
    const r = left - 1 - k / g.share;
    if (r <= 0) break;
    v += g.coins * o.lift * (1 + r * g.share) * 0.4 * Math.min(1, plays - k);
  }
  // The first of a matching set is worth more than it shows.
  if (it.bonus?.count === 'ownSame') v += 0.5 * left;
  return v;
}

/** A quick choice that weighs the turns left. */
export function quick(b: Bakery, memo?: Memo): number {
  const opts = choices(b);
  if (opts.length === 1) return PASS;
  const o = look(b, memo);
  let best = PASS;
  let top = 0.05;
  for (const p of opts) {
    const v = judge(b, o, p);
    if (v > top) {
      top = v;
      best = p;
    }
  }
  return best;
}

/** Plays to the end and returns the score. */
export function finish(b: Bakery, how: (b: Bakery) => number = quick): number {
  while (!over(b)) step(b, how(b));
  return b.score;
}

/** The dearest affordable card of the kinds allowed. */
export function dearest(b: Bakery, recipes: boolean): number {
  let best = PASS;
  let top = 0;
  for (let i = 0; i < b.shelf.length; i++) {
    const it = ITEMS[b.shelf[i]];
    if (it.cost <= b.coins && it.cost > top && (it.kind === 'recipe') === recipes) {
      top = it.cost;
      best = i;
    }
  }
  return best;
}

/** Buys points whenever it can. */
export const eager = (b: Bakery) => {
  const p = dearest(b, true);
  return p === PASS ? dearest(b, false) : p;
};

/** Invests up to turn `until`, then buys points. */
export const steady =
  (until: number) =>
  (b: Bakery): number => {
    const p = b.turn <= until ? dearest(b, false) : PASS;
    return p === PASS ? dearest(b, true) : p;
  };

/** Ways to carry on after a choice: weigh each turn, or invest for a while longer. */
function ways(turn: number, memo: Memo): ((b: Bakery) => number)[] {
  return [(b) => quick(b, memo), steady(0), steady(turn + 2), steady(turn + 4)];
}

/**
 * Tries each choice and plays the rest of the day out in a few ways. Later
 * shuffles are imagined `guesses` times over, the same for every choice.
 */
export function plan(b: Bakery, guesses = 2, memo: Memo = new Map()): number {
  const opts = choices(b);
  if (opts.length === 1) return opts[0];
  const lines = ways(b.turn, memo);
  let best = PASS;
  let top = -1;
  for (const p of opts) {
    const first = after(b, p);
    let v = first.score;
    if (!over(first)) {
      v = 0;
      for (const how of lines) {
        let sum = 0;
        for (let g = 1; g <= guesses; g++) {
          const w = copy(first);
          w.seed = b.seed + 101 * g;
          w.next = order(w.own, w.seed, w.shuffles + 1);
          sum += finish(w, how);
        }
        v = Math.max(v, sum);
      }
    }
    if (v > top) {
      top = v;
      best = p;
    }
  }
  return best;
}
