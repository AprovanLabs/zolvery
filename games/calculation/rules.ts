import {
  aceLow,
  budget,
  deck,
  type PlayingCard,
  type Random,
  type Rank,
  type Result,
  refuse,
  SUITS,
} from 'zolvery';

/** Piles are numbered: foundations 0 to 3, then the waste piles, then the turned card. */
export const WASTE = 4;
export const DECK = 8;
export const LENGTH = 13;

/** The ranks of each foundation. Each counts up by one more than the last and wraps past the king. */
export const SEQUENCES: number[][] = [0, 1, 2, 3].map((f) =>
  Array.from({ length: LENGTH }, (_, i) => (((f + 1) * (i + 1) - 1) % 13) + 1),
);

const LETTERS = 'A23456789TJQK';
export const letter = (r: number) => (r === 10 ? '10' : LETTERS[r - 1]);

export interface Step {
  from: number;
  to: number;
}

export interface Table {
  homes: PlayingCard[][];
  waste: PlayingCard[][];
  /** The card turned up from the deck. */
  card: PlayingCard | null;
  /** Moves that can be taken back, latest last. */
  undo: Step[];
  /** Whether undo stops at the last card turned. */
  strict: boolean;
  done: boolean;
}

export interface State extends Table {
  stock: PlayingCard[];
}

export interface View extends Table {
  left: number;
}

export function start(piles: number, strict: boolean, random: Random): State {
  const suits = random.shuffle(SUITS);
  const homes = [0, 1, 2, 3].map((f) => [`${LETTERS[f] as Rank}${suits[f]}` as PlayingCard]);
  const used = homes.flat();
  const stock = deck('standard', random).filter((c) => !used.includes(c));
  const card = stock.shift()!;
  return {
    homes,
    waste: Array.from({ length: piles }, () => []),
    card,
    stock,
    undo: [],
    strict,
    done: false,
  };
}

export function see({ stock, ...t }: State): View {
  return { ...t, left: stock.length };
}

export const built = (t: Table) => t.homes.reduce((n, h) => n + h.length, 0);

/** The rank foundation `f` takes next, or 0 once it is full. */
export const wants = (t: Table, f: number) => SEQUENCES[f][t.homes[f].length] ?? 0;

export function top(t: Table, pile: number): PlayingCard | null {
  if (pile === DECK) return t.card;
  const p = pile < WASTE ? t.homes[pile] : t.waste[pile - WASTE];
  return p?.[p.length - 1] ?? null;
}

export function legal(t: Table): Step[] {
  const out: Step[] = [];
  const up = (from: number) => {
    const c = top(t, from);
    if (!c) return;
    for (let f = 0; f < 4; f++) if (wants(t, f) === aceLow(c)) out.push({ from, to: f });
  };
  for (let i = 0; i < t.waste.length; i++) up(WASTE + i);
  if (t.card) {
    up(DECK);
    for (let i = 0; i < t.waste.length; i++) out.push({ from: DECK, to: WASTE + i });
  }
  return out;
}

export const stuck = (t: Table) => !t.card && legal(t).length === 0;

export function apply(s: State, step: unknown) {
  const { from, to } = (step ?? {}) as Step;
  if (!legal(s).some((m) => m.from === from && m.to === to)) {
    const c = Number.isInteger(from) && from >= WASTE ? top(s, from) : null;
    if (c && Number.isInteger(to) && to >= 0 && to < 4) {
      const w = wants(s, to);
      refuse(
        w
          ? `That foundation needs ${w === 1 || w === 8 ? 'an' : 'a'} ${letter(w)}`
          : 'That foundation is finished',
      );
    }
    refuse("That card can't go there");
  }
  const card = top(s, from)!;
  if (from === DECK) {
    s.card = s.stock.shift() ?? null;
    // Taking this back would let a player peek at the next card.
    if (s.strict && s.card) s.undo = [];
  } else s.waste[from - WASTE].pop();
  (to < WASTE ? s.homes[to] : s.waste[to - WASTE]).push(card);
  if (!(s.strict && from === DECK && s.card)) s.undo.push({ from, to });
  if (built(s) === 52) s.done = true;
}

export function undo(s: State) {
  const m = s.undo.pop();
  if (!m) refuse(s.strict ? "A card can't come back once the next is turned" : 'Nothing to undo');
  const card = (m.to < WASTE ? s.homes[m.to] : s.waste[m.to - WASTE]).pop()!;
  if (m.from === DECK) {
    if (s.card) s.stock.unshift(s.card);
    s.card = card;
  } else s.waste[m.from - WASTE].push(card);
}

export function outcome(s: State): Result | null {
  if (!s.done) return null;
  const n = built(s);
  return n === 52
    ? { winners: [0], label: 'All 52 cards built' }
    : { winners: [], label: `Built ${n} of 52 cards` };
}

// The computer player works on ranks alone.

interface Board {
  at: number[];
  waste: number[][];
}

/** For each rank, the place it takes on each foundation. */
const PLACE: number[][] = Array.from({ length: 14 }, (_, r) => SEQUENCES.map((q) => q.indexOf(r)));

const need = (b: Board, f: number) => (b.at[f] < LENGTH ? SEQUENCES[f][b.at[f]] : 0);
const copy = (b: Board): Board => ({ at: b.at.slice(), waste: b.waste.map((w) => w.slice()) });

/** How soon some foundation wants rank `r`, in cards. */
function wait(b: Board, r: number) {
  let best = 13;
  for (let f = 0; f < 4; f++) {
    const d = PLACE[r][f] - b.at[f];
    if (d >= 0 && d < best) best = d;
  }
  return best;
}

/** Plays every waste card that fits, preferring the foundation that frees another. */
function clear(b: Board) {
  let n = 0;
  for (let again = true; again; ) {
    again = false;
    for (const w of b.waste) {
      const len = w.length;
      if (!len) continue;
      const r = w[len - 1];
      let pick = -1;
      for (let f = 0; f < 4; f++) {
        if (PLACE[r][f] !== b.at[f]) continue;
        if (pick < 0) pick = f;
        else if (len > 1 && PLACE[w[len - 2]][f] === b.at[f] + 1) pick = f;
      }
      if (pick < 0) continue;
      w.pop();
      b.at[pick]++;
      n++;
      again = true;
    }
  }
  return n;
}

/** The cost of parking rank `r` on waste pile `i`. Lower is better. */
function cost(b: Board, r: number, i: number) {
  const w = b.waste[i];
  const len = w.length;
  const under = len ? w[len - 1] : 0;
  if (r === 13) {
    if (under === 13) return -20;
    const kept = b.waste.some((x) => x.length > 0 && x[x.length - 1] === 13);
    if (!len) return kept ? 10 : -5;
    return 20 + wait(b, under) * -1 + len;
  }
  const mine = wait(b, r);
  if (!len) return 3 + mine * 0.5;
  if (under === 13) return 16 - mine;
  if (under === r) return 0.5;
  // The best case: this card goes up and the one beneath follows it.
  let chain = 0;
  for (let f = 0; f < 4; f++) {
    const d = PLACE[r][f] - b.at[f];
    const gap = PLACE[under][f] - PLACE[r][f];
    if (d >= 0 && gap > 0 && gap <= 2) chain = Math.max(chain, (gap === 1 ? 6 : 2.5) - d * 0.3);
  }
  const theirs = wait(b, under);
  const c = theirs >= mine ? 2.5 + (theirs - mine) * 0.25 : 5 + (mine - theirs) * 1.5;
  return c - chain + len * 0.3;
}

/** The most cards that can still go up once the deck is empty, and the first move. */
function endgame(b: Board, nodes: number): { n: number; move: Step | null } {
  const left = budget(nodes);
  const memo = new Map<string, number>();
  const walk = (): number => {
    const key = `${b.at.join()}|${b.waste.map((w) => w.length).join()}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    let best = 0;
    for (const w of b.waste) {
      if (!w.length || left.done) continue;
      for (let f = 0; f < 4; f++) {
        if (need(b, f) !== w[w.length - 1]) continue;
        left.spend();
        const r = w.pop()!;
        b.at[f]++;
        best = Math.max(best, 1 + walk());
        b.at[f]--;
        w.push(r);
      }
    }
    memo.set(key, best);
    return best;
  };
  let out: { n: number; move: Step | null } = { n: 0, move: null };
  b.waste.forEach((w, i) => {
    for (let f = 0; f < 4 && w.length; f++) {
      if (need(b, f) !== w[w.length - 1]) continue;
      const r = w.pop()!;
      b.at[f]++;
      const n = 1 + walk();
      b.at[f]--;
      w.push(r);
      if (n > out.n) out = { n, move: { from: WASTE + i, to: f } };
    }
  });
  return out;
}

function park(b: Board, r: number) {
  let pick = 0;
  let low = Infinity;
  for (let i = 0; i < b.waste.length; i++) {
    const c = cost(b, r, i);
    if (c < low) [low, pick] = [c, i];
  }
  b.waste[pick].push(r);
}

function playOut(b: Board, deck: number[]) {
  clear(b);
  for (const r of deck) {
    let f = 0;
    while (f < 4 && need(b, f) !== r) f++;
    if (f < 4) {
      b.at[f]++;
      clear(b);
    } else park(b, r);
  }
  return b.at[0] + b.at[1] + b.at[2] + b.at[3];
}

/** A repeatable stream of numbers, so the same table gets the same advice. */
function stream(seed: number) {
  let x = seed | 1;
  return (n: number) => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return (x >>> 0) % n;
  };
}

export function suggest(v: View, tries = 16): Step | null {
  const moves = legal(v);
  if (moves.length <= 1) return moves[0] ?? null;
  const b: Board = {
    at: v.homes.map((h) => h.length),
    waste: v.waste.map((w) => w.map(aceLow)),
  };
  if (!v.card) return endgame(b, 600).move ?? moves[0];
  const r = aceLow(v.card);

  const unseen = Array<number>(14).fill(4);
  for (const c of [...v.homes.flat(), ...v.waste.flat(), v.card]) unseen[aceLow(c)]--;
  const rest: number[] = [];
  for (let k = 1; k <= 13; k++) for (let n = unseen[k]; n > 0; n--) rest.push(k);
  const rand = stream(built(v) * 7919 + v.left * 104729 + r * 31 + v.waste[0].length);
  const decks: number[][] = [];
  for (let t = 0; t < (v.left ? tries : 0); t++) {
    const d = rest.slice(0, v.left);
    for (let i = d.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [d[i], d[j]] = [d[j], d[i]];
    }
    decks.push(d);
  }

  let best = moves[0];
  let top = -Infinity;
  let empty = false;
  for (const m of moves) {
    const c = copy(b);
    let prior: number;
    if (m.to < WASTE) {
      if (m.from !== DECK) c.waste[m.from - WASTE].pop();
      c.at[m.to]++;
      prior = 0.5 + clear(c) * 0.5;
    } else {
      const i = m.to - WASTE;
      if (!b.waste[i].length) {
        if (empty) continue;
        empty = true;
      }
      prior = -cost(b, r, i) * 0.1;
      c.waste[i].push(r);
    }
    let score = prior;
    if (!v.left) score += (c.at[0] + c.at[1] + c.at[2] + c.at[3] + endgame(c, 150).n) * 10;
    else {
      const ahead = m.from === DECK ? null : r;
      let sum = 0;
      for (const d of decks) sum += playOut(copy(c), ahead === null ? d : [ahead, ...d]);
      score += sum / Math.max(1, decks.length);
    }
    if (score > top) [top, best] = [score, m];
  }
  return best;
}
