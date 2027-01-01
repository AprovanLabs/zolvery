import { bestOf, planTurn, type Random, type Seat, type Strength, WIN } from 'zolvery';
import { CARDS, READY } from './cards';
import {
  type Ally,
  advance,
  apply,
  copy,
  fielded,
  INCOME,
  known,
  LANES,
  MOST_FAVORS,
  outcome,
  over,
  ROUNDS,
  type State,
  targets,
  type View,
} from './rules';

/** A card and a bridge, or null to advance. */
export type Step = [card: string, lane: number] | null;

export const pickDeck = (random: Random): string[] => random.pick(READY).cards.slice();

function steps(s: State, seat: Seat): [string, number][] {
  const out: [string, number][] = [];
  const hand = s.sides[seat].hand;
  for (let i = 0; i < hand.length; i++) {
    if (hand.indexOf(hand[i]) < i) continue;
    for (const lane of targets(s, seat, hand[i])) out.push([hand[i], lane]);
  }
  return out;
}

/** Extra worth of an ally that keeps doing something. */
const LASTING: Record<string, number> = {};
for (const id of Object.keys(CARDS)) {
  const c = CARDS[id];
  let v = c.trait === 'plated' ? 1.2 : c.trait === 'glide' ? 0.8 : 0;
  for (const e of c.effects ?? []) {
    if (e.when === 'turn') v += (e.n ?? 1) * (e.to === 'others' ? 2.2 : 1.6);
    if (e.when === 'gone') v += (e.n ?? 1) * 0.5;
  }
  LASTING[id] = v;
}

const worth = (a: Ally, left: number) =>
  a.grit * 1.1 + 0.6 + LASTING[a.id] * Math.min(1, left / 3) - (a.lull ? a.grit * 0.5 : 0);

/** A gate matters more the closer it is to falling. */
const gateWorth = (g: number) => g + Math.min(g, 6) * 0.6;

function judge(s: State, seat: Seat, sharp: boolean): number {
  if (over(s)) {
    const w = outcome(s)!.winners;
    return w.length > 1 ? 0 : w[0] === seat ? WIN : -WIN;
  }
  const me = s.sides[seat];
  const them = s.sides[1 - seat];
  const left = ROUNDS - s.turns / 2;
  let v = gateWorth(me.gate) - gateWorth(them.gate);
  let threat = 0;
  for (let i = 0; i < LANES; i++) {
    const a = me.lanes[i];
    const b = them.lanes[i];
    if (a) v += worth(a, left);
    if (b) {
      v -= worth(b, left);
      if (!b.lull && (!a || CARDS[b.id].trait === 'glide')) threat += b.grit;
    }
  }
  if (threat >= me.gate) v -= 200;
  else if (sharp) v -= threat * 0.35;
  const time = Math.min(1, left / 4);
  v += (me.hand.length + (me.unseen ?? 0)) * 1.3 * time;
  v -= (them.unseen ?? 0) * 0.8 * time;
  v += Math.min(me.favors, MOST_FAVORS - INCOME) * 0.75 * time;
  if (left <= 1) v += (fielded(me.lanes) - fielded(them.lanes)) * 0.05;
  return v;
}

const keyOf = (s: State) => {
  let k = '';
  for (const p of s.sides) {
    k += `${p.gate},${p.favors},${p.unseen},${p.hand.join('.')}`;
    for (const a of p.lanes)
      k += a ? `|${a.id}${a.grit}${a.lull ? 'z' : ''}${a.fresh ? 'f' : ''}` : '|-';
  }
  return k;
};

export function think(v: View, seat: Seat, strength: Strength, random: Random): Step {
  const root = known(v, seat);
  const after = (s: State) => {
    const t = copy(s);
    advance(t, seat);
    if (strength !== 'easy' && !over(t)) advance(t, 1 - seat);
    return t;
  };
  const go = (s: State, [card, lane]: [string, number]) => {
    const t = copy(s);
    apply(t, seat, card, lane);
    return t;
  };
  if (strength === 'easy' || (strength === 'medium' && random.next() < 0.2)) {
    const list = steps(root, seat);
    if (!list.length) return null;
    if (random.next() < 0.45) return random.pick(list);
    return bestOf<Step>(
      [...list, null],
      (m) => judge(after(m ? go(root, m) : root), seat, false) + random.next() * 3,
      random,
    )!;
  }
  const sharp = strength === 'hard';
  const noise = sharp ? 0 : 1;
  const plan = planTurn(root, {
    moves: (s) => steps(s, seat),
    apply: go,
    score: (s) => judge(after(s), seat, sharp) + (noise && s !== root ? random.next() * noise : 0),
    key: keyOf,
    nodes: sharp ? 90 : 120,
    depth: sharp ? 3 : 2,
    width: sharp ? 4 : 2,
    strength,
    random,
  });
  return plan.moves[0] ?? null;
}
