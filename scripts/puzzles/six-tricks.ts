// Generates Six Tricks deals. A deal stays when the target is the most the
// two hands can take, simple play falls short, and few lines succeed.
import type { Random, Strength } from 'zolvery';
import { cardOf, suitAt, write } from '../../games/six-tricks/rules';
import {
  after,
  cardsIn,
  choices,
  choose,
  countBits,
  maskOf,
  over,
  rankIndex,
  Solver,
  suitBits,
  suitIndex,
  TooLong,
  winnerOf,
} from '../../games/six-tricks/solver';
import { fill } from './bank';

const LEVELS = {
  // luck: most chance that random play succeeds. traps: decisions with a wrong card.
  easy: { size: 5, targets: [3, 3, 4], least: 0.03, luck: 0.12, traps: 1, cross: 0, nodes: 3000 },
  medium: {
    size: 6,
    targets: [3, 4, 4, 5],
    least: 0.005,
    luck: 0.04,
    traps: 2,
    cross: 1,
    nodes: 6000,
  },
  hard: {
    size: 6,
    targets: [3, 4, 4, 5],
    least: 0.0005,
    luck: 0.008,
    traps: 3,
    cross: 2,
    nodes: 6000,
  },
};

interface Pos {
  hands: number[];
  leader: number;
  trick: number[];
  need: number;
  left: number;
}

const turnOf = (p: Pos) => (p.leader + p.trick.length) & 3;
const done = (p: Pos) => p.need <= 0 || p.need > p.left;
function step(p: Pos, c: number, trump: number): Pos {
  const a = after(p.hands, p.leader, p.trick, c, trump);
  return {
    hands: a.hands,
    leader: a.leader,
    trick: a.trick,
    need: p.need - a.took,
    left: p.left - (a.won >= 0 ? 1 : 0),
  };
}

/** Leads the highest card and otherwise wins as cheaply as it can. */
function casher(p: Pos, trump: number): number {
  const list = choices(p.hands, p.leader, p.trick, trump);
  if (!p.trick.length) return list.reduce((a, b) => (rankIndex(b) > rankIndex(a) ? b : a));
  const w = winnerOf(p.leader, p.trick, trump);
  const best = p.trick[(w - p.leader) & 3];
  const low = list.reduce((a, b) => (rankIndex(b) < rankIndex(a) ? b : a));
  if ((w & 1) === 0) return low;
  const wins = list.filter((c) => over(c, best, suitIndex(p.trick[0]), trump));
  return wins.length ? wins.reduce((a, b) => (rankIndex(b) < rankIndex(a) ? b : a)) : low;
}

/** Wins with the highest card every time. */
function grabber(p: Pos, trump: number): number {
  const list = choices(p.hands, p.leader, p.trick, trump);
  const high = (l: number[]) => l.reduce((a, b) => (rankIndex(b) > rankIndex(a) ? b : a));
  if (!p.trick.length) return high(list);
  const w = winnerOf(p.leader, p.trick, trump);
  const best = p.trick[(w - p.leader) & 3];
  const wins = list.filter((c) => over(c, best, suitIndex(p.trick[0]), trump));
  return wins.length ? high(wins) : list.reduce((a, b) => (rankIndex(b) < rankIndex(a) ? b : a));
}

function make(level: Strength, random: Random): string | null {
  const o = LEVELS[level];
  const deck = random.shuffle([...Array(24).keys()].filter((c) => rankIndex(c) >= 6 - o.size));
  const hands = [0, 1, 2, 3].map((i) => maskOf(deck.slice(i * o.size, i * o.size + o.size)));
  // Long suits crowd a hand on a phone.
  for (const h of hands)
    for (let s = 0; s < 4; s++) if (countBits(h & suitBits(s)) > 4) return null;
  // Mostly the trump suit the pair holds most of, sometimes none.
  let trump = -1;
  if (random.next() < 0.75) {
    const held = (s: number) => countBits((hands[0] | hands[2]) & suitBits(s));
    trump = random.shuffle([0, 1, 2, 3]).sort((a, b) => held(b) - held(a))[0];
    if (held(trump) < 3) return null;
  }
  const leader = random.pick([1, 1, 1, 1, 1, 1, 0]);
  const want = random.pick(o.targets);
  const solver = new Solver(trump, 400_000);
  try {
    const target = want;
    if (!solver.makes(hands, leader, [], target) || solver.makes(hands, leader, [], target + 1))
      return null;

    const replies = new Map<string, number>();
    const key = (p: Pos) => `${p.hands.join()}|${p.leader}|${p.trick.join()}`;
    let worst = 0;
    const defend = (p: Pos): Pos => {
      let q = p;
      let spent = 0;
      while (!done(q) && turnOf(q) & 1) {
        const k = key(q);
        let c = replies.get(k);
        if (c === undefined) {
          const fresh = new Solver(trump, o.nodes);
          c = choose(fresh, q.hands, q.leader, q.trick, trump, q.need).card;
          spent += fresh.nodes;
          replies.set(k, c);
        }
        q = step(q, c, trump);
      }
      worst = Math.max(worst, spent);
      return q;
    };
    const root = defend({ hands, leader, trick: [], need: target, left: o.size });
    if (done(root)) return null;

    const wins = (p: Pos, c: number) => {
      const q = step(p, c, trump);
      return solver.makes(q.hands, q.leader, q.trick, q.need);
    };
    const run = (pick: (p: Pos, t: number) => number) => {
      let p = root;
      while (!done(p)) {
        const c = pick(p, trump);
        if (!wins(p, c)) return false;
        p = defend(step(p, c, trump));
      }
      return p.need <= 0;
    };
    if (run(casher) || run(grabber)) return null;
    if (level !== 'easy' && run((p, t) => choices(p.hands, p.leader, p.trick, t)[0])) return null;

    // The chance that random play succeeds, over every line that can.
    const memo = new Map<string, number>();
    let seen = 0;
    const luck = (p: Pos): number => {
      if (p.need <= 0) return 1;
      if (p.need > p.left) return 0;
      const k = key(p);
      const had = memo.get(k);
      if (had !== undefined) return had;
      if (++seen > 3000) throw new TooLong('loose');
      const list = choices(p.hands, p.leader, p.trick, trump);
      let sum = 0;
      for (const c of list) if (wins(p, c)) sum += luck(defend(step(p, c, trump)));
      memo.set(k, sum / list.length);
      return sum / list.length;
    };
    const chance = luck(root);
    if (chance > o.luck || chance < o.least) return null;

    // Walk one winning line.
    let traps = 0;
    let cross = 0;
    let p = root;
    let lastWinner = -1;
    while (!done(p)) {
      const list = choices(p.hands, p.leader, p.trick, trump);
      const good = list.filter((c) => wins(p, c));
      if (good.length < list.length) traps++;
      const c = good[0];
      const a = after(p.hands, p.leader, p.trick, c, trump);
      let q = step(p, c, trump);
      let w = a.won;
      while (!done(q) && turnOf(q) & 1) {
        const r = replies.get(key(q))!;
        const b = after(q.hands, q.leader, q.trick, r, trump);
        if (b.won >= 0) w = b.won;
        q = step(q, r, trump);
      }
      if (w >= 0 && !(w & 1)) {
        if (lastWinner >= 0 && w !== lastWinner) cross++;
        lastWinner = w;
      }
      p = q;
    }
    if (traps < o.traps || cross < o.cross || worst > o.nodes) return null;

    const opening =
      leader & 1
        ? cardOf(replies.get(key({ hands, leader, trick: [], need: target, left: o.size }))!)
        : null;
    return write({
      target,
      trump: suitAt(trump),
      hands: hands.map((h) => cardsIn(h).map(cardOf)),
      leader,
      opening,
    });
  } catch (e) {
    if (e instanceof TooLong) return null;
    throw e;
  }
}

await fill('six-tricks', { make, same: (p) => p.split(' ').slice(2).join(' ') });
