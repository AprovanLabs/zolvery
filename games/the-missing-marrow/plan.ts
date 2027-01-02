// What a player has chosen so far this turn.
import { maybe, type Notes, open, pairs } from './notes';
import { type Card, choices, lastRound, RING, type Turn, type View } from './rules';

export interface Plan {
  solve: boolean;
  stall: Card;
  who: Card;
}

export const fits = (k: Notes, stall: Card, who: Card) =>
  pairs(k).some(([a, b]) => a === stall && b === who);

/** A plan to solve, keeping what was chosen and filling in any card that is the only one left. */
export function solving(k: Notes, stall = -1, who = -1): Plan {
  const a = open(k, false);
  const b = open(k, true);
  const s = stall >= 0 && maybe(k, stall) ? stall : a.length === 1 ? a[0] : -1;
  const w = who >= 0 && maybe(k, who) ? who : b.length === 1 ? b[0] : -1;
  return { solve: true, stall: s, who: s >= 0 && w >= 0 && !fits(k, s, w) ? -1 : w };
}

export function asking(v: View, stall = -1, who = -1): Plan {
  const last = v.log[v.log.length - 1];
  const here = choices(v);
  if (v.again) return { solve: false, stall: here[0], who: who >= RING ? who : (last?.who ?? -1) };
  return { solve: false, stall: here.includes(stall) ? stall : -1, who: who >= RING ? who : -1 };
}

const isCard = (k: Notes, c: unknown): c is Card =>
  typeof c === 'number' && Number.isInteger(c) && c >= 0 && c < k.can.length;

export function canPick(v: View, k: Notes, plan: Plan, c: Card) {
  if (!isCard(k, c)) return false;
  if (plan.solve) return maybe(k, c);
  return c >= RING || choices(v).includes(c);
}

/** The plan in `draft`, mended where it doesn't fit. */
export function readPlan(v: View, k: Notes, draft: unknown): Plan {
  const d = (draft && typeof draft === 'object' ? draft : {}) as Partial<Plan>;
  const stall = isCard(k, d.stall) && d.stall < RING ? d.stall : -1;
  const who = isCard(k, d.who) && d.who >= RING ? d.who : -1;
  return lastRound(v) || d.solve === true ? solving(k, stall, who) : asking(v, stall, who);
}

/** Chooses `c`. A guess already tried gives way on its other half. */
export function pick(k: Notes, plan: Plan, c: Card): Plan {
  const next = c < RING ? { ...plan, stall: c } : { ...plan, who: c };
  if (next.solve && ready(next) && !fits(k, next.stall, next.who)) {
    if (c < RING) next.who = -1;
    else next.stall = -1;
  }
  return next;
}

export const ready = (plan: Plan) => plan.stall >= 0 && plan.who >= 0;

/** The latest turn `me` took part in. */
export function lastOf(v: View, me: number | null): Turn | undefined {
  for (let i = v.log.length - 1; i >= 0; i--)
    if (v.log[i].by === me || (me !== null && v.log[i].to === me)) return v.log[i];
  return undefined;
}

/** The two hidden cards, once the game is over. */
export function answerOf(v: View): [Card, Card] | null {
  if (!v.over) return null;
  const n = v.at.length;
  return [v.known.indexOf(n), v.known.lastIndexOf(n)];
}
