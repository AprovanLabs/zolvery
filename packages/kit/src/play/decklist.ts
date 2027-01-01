// Rules for decks that players build themselves before a match.
import type { Random } from '../api';
import { refuse } from '../core';
import { without } from './cards';

/** What deck building needs to know about one kind of card. */
export interface DeckCard {
  cost: number;
  /** The faction or family it belongs to. Cards without one fit any deck. */
  group?: string;
  /** Most copies of this card. Overrides the deck's limit, and 0 keeps it out of decks. */
  copies?: number;
}

export interface DeckLimits<C extends DeckCard = DeckCard> {
  /** Every card by its id. */
  cards: Readonly<Record<string, C>>;
  /** How many cards a deck holds. */
  size: number;
  /** Most copies of one card. Defaults to 2. */
  copies?: number;
  /** Most groups one deck may mix. Defaults to 1. */
  groups?: number;
}

/** A ready-made deck that players can take as it is or change. */
export interface ReadyDeck {
  id: string;
  name: string;
  /** A few words on how it plays. */
  about?: string;
  cards: readonly string[];
}

export interface DeckRules {
  readonly size: number;
  /** Most groups one deck may mix. */
  readonly mixes: number;
  /** Ids of every card a deck may hold, cheapest first. */
  readonly pool: readonly string[];
  /** Most copies of `id` a deck may hold. */
  limit(id: string): number;
  /** Copies of `id` in `deck`. */
  count(deck: readonly string[], id: string): number;
  /** The groups in `deck`. */
  groups(deck: readonly string[]): string[];
  /** Whether one more `id` fits in `deck`. */
  canAdd(deck: readonly string[], id: string): boolean;
  /** A sorted copy with one more `id`, or the same cards when it doesn't fit. */
  add(deck: readonly string[], id: string): string[];
  /** A copy with one `id` fewer. */
  remove(deck: readonly string[], id: string): string[];
  /** A copy sorted cheapest first. */
  sort(deck: readonly string[]): string[];
  /** Why `deck` isn't a finished deck, or null when it is. */
  problem(deck: unknown): string | null;
  /** Checks a deck sent in a move and returns it sorted. Refuses a bad one. */
  read(deck: unknown): string[];
  /** Whether two decks hold the same cards. */
  same(a: readonly string[], b: readonly string[]): boolean;
  /** How many cards have each cost, from the cheapest cost in the pool to the dearest. */
  curve(deck: readonly string[]): { cost: number; count: number }[];
  /**
   * Completes `deck`, taking from `prefer` first and then from the rest of
   * the pool in `group`, or in the deck's own groups. `random` varies the rest.
   */
  fill(
    deck: readonly string[],
    o?: { prefer?: readonly string[]; group?: string; random?: Random },
  ): string[];
}

/** Writes a deck compactly: `deckOf({ imp: 2, giant: 1 })` is `['imp', 'imp', 'giant']`. */
export function deckOf(counts: Readonly<Record<string, number>>): string[] {
  const out: string[] = [];
  for (const id of Object.keys(counts)) for (let i = 0; i < counts[id]; i++) out.push(id);
  return out;
}

/**
 * The rules for building decks from a pool of cards. A deck is a list of card
 * ids. Use the same rules in the view's `<DeckBuilder>` and in the move that
 * takes the deck.
 */
export function deckRules<C extends DeckCard>(o: DeckLimits<C>): DeckRules {
  const { cards, size } = o;
  const copies = o.copies ?? 2;
  const most = o.groups ?? 1;
  const limit = (id: string) =>
    typeof id === 'string' && Object.hasOwn(cards, id) ? (cards[id].copies ?? copies) : 0;
  const order = Object.keys(cards);
  const place: Record<string, number> = {};
  order
    .slice()
    .sort((a, b) => cards[a].cost - cards[b].cost || order.indexOf(a) - order.indexOf(b))
    .forEach((id, i) => {
      place[id] = i;
    });
  const pool = order.filter((id) => limit(id) > 0).sort((a, b) => place[a] - place[b]);
  const sort = (deck: readonly string[]) => deck.slice().sort((a, b) => place[a] - place[b]);
  const count = (deck: readonly string[], id: string) => {
    let n = 0;
    for (const c of deck) if (c === id) n++;
    return n;
  };
  const groups = (deck: readonly string[]) => {
    const out: string[] = [];
    for (const c of deck) {
      const g = cards[c]?.group;
      if (g !== undefined && !out.includes(g)) out.push(g);
    }
    return out;
  };
  const joins = (deck: readonly string[], id: string) => {
    const g = cards[id].group;
    if (g === undefined) return true;
    const have = groups(deck);
    return have.includes(g) || have.length < most;
  };
  const canAdd = (deck: readonly string[], id: string) =>
    deck.length < size && count(deck, id) < limit(id) && joins(deck, id);

  const problem = (deck: unknown): string | null => {
    if (!Array.isArray(deck)) return 'Send a list of cards';
    if (deck.length !== size) return `A deck needs ${size} cards`;
    const seen: Record<string, number> = {};
    for (const c of deck) {
      const max = limit(c);
      if (max <= 0) return 'That deck has an unknown card';
      seen[c] = (Object.hasOwn(seen, c) ? seen[c] : 0) + 1;
      if (seen[c] > max) return `A deck holds at most ${max} of one card`;
    }
    if (groups(deck).length > most)
      return most === 1 ? 'A deck draws from one group' : `A deck mixes at most ${most} groups`;
    return null;
  };

  const costs = pool.map((id) => cards[id].cost);
  const low = costs.length ? Math.min(...costs) : 0;
  const high = costs.length ? Math.max(...costs) : -1;

  return {
    size,
    mixes: most,
    pool,
    limit,
    count,
    groups,
    canAdd,
    add: (deck, id) => sort(canAdd(deck, id) ? [...deck, id] : deck),
    remove: (deck, id) => without(deck, id),
    sort,
    problem,
    read: (deck) => {
      const bad = problem(deck);
      if (bad) refuse(bad);
      return sort(deck as string[]);
    },
    same: (a, b) => {
      if (a.length !== b.length) return false;
      const x = sort(a);
      const y = sort(b);
      return x.every((c, i) => c === y[i]);
    },
    curve: (deck) => {
      const out: { cost: number; count: number }[] = [];
      for (let cost = low; cost <= high; cost++) out.push({ cost, count: 0 });
      for (const c of deck) {
        const at = out[cards[c].cost - low];
        if (at) at.count++;
      }
      return out;
    },
    fill: (deck, { prefer = [], group, random } = {}) => {
      const out = deck.slice();
      const fits = (id: string) =>
        canAdd(out, id) &&
        (group === undefined || cards[id].group === undefined || cards[id].group === group);
      const wanted = prefer.slice();
      for (const c of out) {
        const i = wanted.indexOf(c);
        if (i >= 0) wanted.splice(i, 1);
      }
      for (const c of wanted) if (fits(c)) out.push(c);
      const rest = random ? random.shuffle(pool) : pool;
      // One copy of each before a second, so filled decks stay varied.
      for (let round = 1; out.length < size; round++) {
        let more = false;
        for (const c of rest) {
          if (limit(c) >= round) more = true;
          if (count(out, c) < round && fits(c)) out.push(c);
        }
        if (!more) break;
      }
      return sort(out);
    },
  };
}
