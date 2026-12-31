import {
  aceLow,
  deal,
  deck,
  type PlayingCard,
  RANKS,
  type Random,
  type Result,
  refuse,
  type Suit,
  suitOf,
} from 'zolvery';

export const LANES = 3;
/** Cards each lane shows. */
export const SIGHT = 2;
export const WATER = 20;

export type Kind = 'dune' | 'well' | 'cask';
export const DUNES: readonly Suit[] = ['H', 'D'];
export const WELL: Suit = 'S';
export const CASK: Suit = 'C';

export const kindOf = (card: PlayingCard): Kind => {
  const s = suitOf(card);
  return s === WELL ? 'well' : s === CASK ? 'cask' : 'dune';
};
export const value = aceLow;

/** Dunes from two to ten, wells and casks from two to eight. */
export const PACK: PlayingCard[] = [
  ...deck({ suits: DUNES, ranks: RANKS.slice(0, 9) }),
  ...deck({ suits: [WELL, CASK], ranks: RANKS.slice(0, 7) }),
];
export const LENGTH = PACK.length;

/** What the caravan carries. */
export interface Pack {
  water: number;
  /** The most water it can carry, which is also what it starts with. */
  most: number;
  cask: PlayingCard | null;
  /** The card taken last. */
  last: PlayingCard | null;
}

export interface Step {
  lane: number;
  /** Empties the cask on this dune. */
  cask?: boolean;
}

export interface Road extends Pack {
  /** Front card first. */
  lanes: PlayingCard[][];
  /** Every card taken so far. */
  trail: PlayingCard[];
}

export interface State extends Road {
  stock: PlayingCard[];
  /** Whether moves can be taken back. */
  free: boolean;
  /** The whole deal and the moves taken, kept only where moves can be taken back. */
  dealt: PlayingCard[];
  path: Step[];
}

export interface View extends Road {
  /** Cards not yet seen. */
  left: number;
  undo: boolean;
}

export const inStride = (p: Pack, card: PlayingCard) =>
  !!p.last && kindOf(card) === 'dune' && suitOf(p.last) === suitOf(card);

/** Water a dune costs before any cask. */
export function cost(p: Pack, card: PlayingCard) {
  if (kindOf(card) !== 'dune') return 0;
  return inStride(p, card) ? Math.abs(value(card) - value(p.last!)) : value(card);
}

export const canPour = (p: Pack, card: PlayingCard | undefined) =>
  !!p.cask && !!card && cost(p, card) > 0;

/** The caravan after taking `card`. */
export function take(p: Pack, card: PlayingCard, pour = false): Pack {
  const next: Pack = { water: p.water, most: p.most, cask: p.cask, last: card };
  const kind = kindOf(card);
  if (kind === 'well') next.water = Math.min(p.most, p.water + value(card));
  else if (kind === 'cask') {
    if (!p.cask || value(card) > value(p.cask)) next.cask = card;
  } else {
    let paid = cost(p, card);
    if (pour && p.cask) {
      paid = Math.max(0, paid - value(p.cask));
      next.cask = null;
    }
    next.water = Math.max(0, p.water - paid);
  }
  return next;
}

export function legal(r: Road): Step[] {
  const out: Step[] = [];
  r.lanes.forEach(([card], lane) => {
    if (!card) return;
    out.push({ lane });
    if (canPour(r, card)) out.push({ lane, cask: true });
  });
  return out;
}

export function lay(cards: PlayingCard[], most: number, free: boolean): State {
  const { hands, rest } = deal(cards, LANES, SIGHT);
  return {
    water: most,
    most,
    cask: null,
    last: null,
    lanes: hands,
    trail: [],
    stock: rest,
    free,
    dealt: free ? cards : [],
    path: [],
  };
}

export function apply(s: State, step: unknown) {
  const { lane, cask } = (step ?? {}) as Step;
  if (!Number.isInteger(lane) || lane < 0 || lane >= LANES) refuse('Pick one of the three lanes');
  if (cask !== undefined && typeof cask !== 'boolean') refuse('Pick one of the three lanes');
  const card = s.lanes[lane][0];
  if (!card) refuse('That lane is empty');
  if (cask) {
    if (!s.cask) refuse('You have no cask');
    if (kindOf(card) !== 'dune') refuse('A cask only helps on a dune');
    if (!cost(s, card)) refuse('That dune costs nothing');
  }
  Object.assign(s, take(s, card, !!cask));
  s.lanes[lane].shift();
  const drawn = s.stock.shift();
  if (drawn) s.lanes[lane].push(drawn);
  s.trail.push(card);
  if (s.free) s.path.push(cask ? { lane, cask } : { lane });
}

export function undo(s: State): State {
  if (!s.free) refuse("There's no going back on the daily crossing");
  if (!s.path.length) refuse('Nothing to undo');
  const back = lay(s.dealt, s.most, true);
  for (const step of s.path.slice(0, -1)) apply(back, step);
  return back;
}

export function see(s: State): View {
  const { water, most, cask, last, lanes, trail } = s;
  return {
    water,
    most,
    cask,
    last,
    lanes,
    trail,
    left: s.stock.length,
    undo: s.free && s.path.length > 0,
  };
}

export const crossed = (r: Road) => r.water > 0 && r.trail.length === LENGTH;
/** Cards crossed with water to spare. */
export const reached = (r: Road) => r.trail.length - (r.water > 0 ? 0 : 1);

export function outcome(s: State): Result | null {
  if (s.water <= 0) return { winners: [], label: `Ran dry after ${reached(s)} of ${LENGTH} cards` };
  return crossed(s) ? { winners: [0], label: `Crossed with ${s.water} water` } : null;
}

// Planning

/** How promising a position is. Cards still in view will have to be taken. */
function worth(p: Pack, lanes: PlayingCard[][], depth: number[], hidden: number) {
  if (p.water <= 0) return -1000;
  const held = p.cask ? value(p.cask) : 0;
  let score = p.water;
  let spare = held;
  let ahead = 0;
  // The dune that follows best is counted first, so a stride in hand has value.
  let stride = p;
  let first = -1;
  let saved = 0;
  for (let i = 0; i < LANES; i++) {
    const c = lanes[i][depth[i]];
    if (c && inStride(p, c) && value(c) - cost(p, c) > saved) {
      saved = value(c) - cost(p, c);
      first = i;
    }
  }
  for (let k = -1; k < LANES; k++) {
    const i = k < 0 ? first : k;
    if (i < 0 || (k >= 0 && i === first)) continue;
    for (let d = depth[i]; d < lanes[i].length; d++) {
      const c = lanes[i][d];
      const kind = kindOf(c);
      ahead++;
      if (kind === 'dune') score -= cost(stride, c) * 0.9;
      else if (kind === 'well') score += value(c) * 0.8;
      else if (value(c) > spare) {
        score += (value(c) - spare) * 0.5;
        spare = value(c);
      }
      stride = { ...stride, last: c };
    }
  }
  return score + held * (hidden + ahead > 0 ? 0.8 : 0);
}

function look(
  p: Pack,
  lanes: PlayingCard[][],
  depth: number[],
  plies: number,
  hidden: number,
): number {
  if (p.water <= 0 || plies <= 0) return worth(p, lanes, depth, hidden);
  let best = -Infinity;
  for (let i = 0; i < LANES; i++) {
    const c = lanes[i][depth[i]];
    if (!c) continue;
    depth[i]++;
    const plain = look(take(p, c), lanes, depth, plies - 1, hidden);
    if (plain > best) best = plain;
    if (canPour(p, c)) {
      const poured = look(take(p, c, true), lanes, depth, plies - 1, hidden);
      if (poured > best) best = poured;
    }
    depth[i]--;
  }
  return best === -Infinity ? worth(p, lanes, depth, hidden) : best;
}

/** The best step from what can be seen. `plies` counts the steps looked ahead. */
export function suggest(v: Road & { left: number }, plies = 3): Step | null {
  const moves = legal(v);
  if (moves.length <= 1) return moves[0] ?? null;
  let best = moves[0];
  let top = -Infinity;
  const depth = [0, 0, 0];
  for (const m of moves) {
    depth[m.lane] = 1;
    const next = take(v, v.lanes[m.lane][0], !!m.cask);
    // Emptying a cask early gives up choices, so ties keep it.
    const score = look(next, v.lanes, depth, plies - 1, v.left) - (m.cask ? 0.05 : 0);
    depth[m.lane] = 0;
    if (score > top) {
      top = score;
      best = m;
    }
  }
  return best;
}

/** Water left after a player who looks `plies` ahead crosses this deal. */
export function trial(cards: PlayingCard[], most: number, plies: number) {
  const s = lay(cards, most, false);
  while (s.water > 0 && s.trail.length < LENGTH)
    apply(s, suggest({ ...s, left: s.stock.length }, plies));
  return s.water;
}

/** A deal that a careful player can cross. */
export function start(most: number, free: boolean, random: Random): State {
  let cards = random.shuffle(PACK);
  let kept = cards;
  let high = -1;
  for (let i = 0; i < 12; i++) {
    if (i) cards = random.shuffle(PACK);
    const left = trial(cards, most, 2);
    if (left > high) {
      high = left;
      kept = cards;
    }
    if (left >= 3) break;
  }
  return lay(kept, most, free);
}
