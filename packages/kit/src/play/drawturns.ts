// The draw-and-discard turn of rummy, golf, and adding games: a stock, a
// discard pile, hands around a table, and the order of steps in a turn.
import type { Random, Seat } from '../api';
import { refuse } from '../core';
import { deal, type PlayingCard } from './cards';

export type DrawStep = 'draw' | 'discard';
/** Where to draw from: `'stock'`, `'pile'` for the top discard, or one card on offer. */
export type DrawFrom<C extends string = PlayingCard> = 'stock' | 'pile' | C;

/** One turn as everyone at the table saw it. */
export interface DrawPlay<C extends string = PlayingCard, N = any> {
  seat: Seat;
  /** How many cards came unseen from the stock. */
  drew: number;
  /** The card taken from the discard pile, or null. */
  took: C | null;
  /** Cards laid on the discard pile, in the order they landed. */
  discarded: C[];
  /** The place in hand a held card was swapped into. */
  at?: number;
  /** Whatever the game adds about the turn, such as a running total. */
  note?: N;
}

interface DrawCommon<C extends string, N> {
  turn: Seat;
  /** 1 goes up through the seats and -1 goes down. */
  direction: 1 | -1;
  /** What the seat to move does next. */
  step: DrawStep;
  /** The discard pile, top card last. */
  pile: C[];
  /** How many cards the latest finished discard left on the pile. */
  latest: number;
  /** The turn under way, or null before its first step. */
  current: DrawPlay<C, N> | null;
  /** Finished turns, oldest first. Fits `usePace`. */
  plays: DrawPlay<C, N>[];
  /** How many times discards were shuffled back into the stock. */
  reshuffles: number;
  /** Turns left, this one included, once `lastRound` was called. */
  closing: number | null;
  /** True once the round is over. */
  over: boolean;
}

/** The part of a game's state that `drawTurns` keeps. Hide it with `see`. */
export interface DrawTable<C extends string = PlayingCard, N = any> extends DrawCommon<C, N> {
  hands: C[][];
  /** Face-down cards. The first is drawn next. */
  stock: C[];
  /** Cards each seat drew on its latest turn. */
  drawn: C[][];
}

/** What one seat sees of a `DrawTable`. */
export interface DrawView<C extends string = PlayingCard, N = any> extends DrawCommon<C, N> {
  /** This seat's hand. Empty for spectators. */
  cards: C[];
  /** How many cards each seat holds. */
  counts: number[];
  /** How many cards are in the stock. */
  stock: number;
  /** Cards this seat drew on its latest turn. */
  drawn: C[];
}

export interface DrawRules<S extends DrawTable<any, any>, C extends string = PlayingCard> {
  /** The step that opens each turn. Defaults to `'draw'`. */
  first?: DrawStep;
  /** Cards drawn from the stock in one turn. Defaults to 1. */
  draws?: number | ((state: S) => number);
  /**
   * Which discards may be taken: the `'top'` card (the default), `'none'`,
   * any card of the `'latest'` discard, or only its two `'ends'`.
   */
  take?: 'top' | 'none' | 'latest' | 'ends';
  /** Draws from the stock without being asked, as in games that only refill hands. */
  auto?: boolean;
  /** Keeps the drawn card aside for `swap` or `discard`, in place of adding it to the hand. */
  hold?: boolean;
  /** Lets a card taken from the pile go straight back in the same turn. */
  throwBack?: boolean;
  /** Most cards discarded together. Defaults to 1. */
  most?: number;
  /**
   * Judges a discard. Call `refuse()` to forbid it, or return the cards in
   * the order they should land.
   */
  check?: (cards: C[], state: S) => readonly C[] | void;
  /** Hears each discard before the turn goes on, to score it, `reverse`, or `end`. */
  onDiscard?: (state: S, play: S['plays'][number]) => void;
  /** Hears each finished turn before the next begins. */
  onFinish?: (state: S, play: S['plays'][number]) => void;
  /** How many times an empty stock is refilled from the discards. Defaults to never. */
  reshuffles?: number;
  /** Whether a seat still takes turns. Defaults to every seat. */
  active?: (state: S, seat: Seat) => boolean;
}

/**
 * Runs the draw-and-discard cycle: `const turns = drawTurns({ first: 'discard' })` (pass your state type as its type parameter).
 * Extend `DrawTable` in state, start from `turns.deal()`, and return
 * `turns.see(state, seat)` from `view`. Every step changes `state` in place.
 */
export function drawTurns<
  S extends DrawTable<any, any> = DrawTable,
  C extends string = S['pile'][number],
  N = Exclude<S['plays'][number]['note'], undefined>,
>(rules: DrawRules<S, C> = {}) {
  type Play = DrawPlay<C, N>;
  type Table = DrawTable<C, any> | DrawView<C, any>;
  const first: DrawStep = rules.first ?? 'draw';
  const second: DrawStep = first === 'draw' ? 'discard' : 'draw';
  const take = rules.take ?? 'top';
  const most = Math.max(1, rules.most ?? 1);
  const limit = rules.reshuffles ?? 0;
  const active = (s: S, seat: Seat) => rules.active?.(s, seat) ?? true;

  const stockOf = (t: Table) => (typeof t.stock === 'number' ? t.stock : t.stock.length);
  /** Cards discarded in the turn under way that lie on top of the pile. */
  const laid = (t: Table) => (first === 'discard' ? (t.current?.discarded.length ?? 0) : 0);
  /** Where the discards from before this turn end. */
  const edge = (t: Table) => t.pile.length - laid(t);
  const kept = (t: Table) => Math.min(t.pile.length, Math.max(1, laid(t) + t.latest));

  const canDraw = (t: Table) => stockOf(t) > 0 || (t.reshuffles < limit && t.pile.length > kept(t));

  /** Indexes in the pile of the cards that may be taken. */
  const offered = (t: Table): number[] => {
    const end = edge(t);
    if (take === 'none' || end <= 0) return [];
    const n = take === 'top' ? 1 : Math.min(t.latest, end);
    const all = Array.from({ length: n }, (_, i) => end - n + i);
    return take === 'ends' && n > 2 ? [all[0], all[n - 1]] : all;
  };

  const refill = (s: S, random: Random) => {
    if (s.stock.length || !canDraw(s)) return;
    const cut = s.pile.length - kept(s);
    s.stock = random.shuffle(s.pile.slice(0, cut));
    s.pile = s.pile.slice(cut);
    s.reshuffles++;
  };

  const next = (s: S, from: Seat = s.turn): Seat => {
    const n = s.hands.length;
    for (let k = 1; k <= n; k++) {
      const seat = (((from + k * s.direction) % n) + n) % n;
      if (active(s, seat)) return seat;
    }
    return from;
  };

  const begin = (s: S): Play => {
    if (s.over) refuse('This round is over');
    if (!s.current) {
      s.current = { seat: s.turn, drew: 0, took: null, discarded: [] };
      s.drawn[s.turn] = [];
    }
    return s.current;
  };

  const expect = (s: S, step: DrawStep) => {
    if (s.over) refuse('This round is over');
    if (s.step !== step) refuse(step === 'draw' ? 'Discard a card first' : 'Draw a card first');
  };

  const receive = (s: S, cards: C[]) => {
    s.drawn[s.turn] = cards;
    if (!rules.hold) s.hands[s.turn] = s.hands[s.turn].concat(cards);
  };

  const fromStock = (s: S, random: Random) => {
    const play = begin(s);
    const want = typeof rules.draws === 'function' ? rules.draws(s) : (rules.draws ?? 1);
    const got: C[] = [];
    while (got.length < want) {
      refill(s, random);
      if (!s.stock.length) break;
      got.push(s.stock.shift());
    }
    play.drew = got.length;
    receive(s, got);
  };

  const fromPile = (s: S, from: unknown) => {
    const open = offered(s);
    if (!open.length) refuse('Draw from the stock');
    const at = from === 'pile' ? open[open.length - 1] : open.find((i) => s.pile[i] === from);
    if (at === undefined) refuse("That card can't be taken");
    const play = begin(s);
    const card: C = s.pile[at];
    s.pile = s.pile.filter((_, i) => i !== at);
    s.latest = Math.max(0, s.latest - 1);
    play.took = card;
    receive(s, [card]);
  };

  const open = (s: S, random: Random) => {
    s.current = null;
    s.step = first;
    if (!s.over && rules.auto && first === 'draw') {
      fromStock(s, random);
      s.step = second;
    }
  };

  const finish = (s: S, random: Random) => {
    const play = begin(s);
    if (rules.hold && s.drawn[s.turn].length) {
      // A held card nobody placed goes back on the pile.
      play.discarded = play.discarded.concat(s.drawn[s.turn]);
      s.pile = s.pile.concat(s.drawn[s.turn]);
      s.drawn[s.turn] = [];
    }
    if (play.discarded.length) s.latest = play.discarded.length;
    s.plays.push(play);
    s.current = null;
    rules.onFinish?.(s, play);
    if (s.closing !== null && --s.closing <= 0) s.over = true;
    if (!s.over) s.turn = next(s);
    open(s, random);
  };

  const close = (s: S) => {
    if (!s.current) return;
    if (s.current.discarded.length) s.latest = s.current.discarded.length;
    s.plays.push(s.current);
    s.current = null;
  };

  const advance = (s: S, random: Random) => {
    if (s.over) return close(s);
    if (s.step === second) return finish(s, random);
    s.step = second;
    if (second === 'draw' && (rules.auto || (!canDraw(s) && !offered(s).length))) {
      fromStock(s, random);
      finish(s, random);
    }
  };

  const lay = (s: S, cards: C[], random: Random) => {
    const play = begin(s);
    play.discarded = cards.slice();
    s.pile = s.pile.concat(cards);
    rules.onDiscard?.(s, play);
    advance(s, random);
  };

  const draw = (s: S, from: unknown, random: Random) => {
    expect(s, 'draw');
    if (from === 'stock' || from === undefined || from === null) {
      if (!canDraw(s)) refuse('The stock is empty');
      fromStock(s, random);
    } else fromPile(s, from);
    advance(s, random);
  };

  const discard = (s: S, cards: unknown, random: Random) => {
    expect(s, 'discard');
    const asked: unknown[] = Array.isArray(cards) ? cards : [cards];
    if (!asked.length) refuse('Choose a card to discard');
    if (asked.length > (rules.hold ? 1 : most))
      refuse(most === 1 || rules.hold ? 'Discard one card' : `Discard at most ${most} cards`);
    const rest: C[] = (rules.hold ? s.drawn[s.turn] : s.hands[s.turn]).slice();
    for (const c of asked) {
      const i = rest.indexOf(c as C);
      if (i < 0) refuse(rules.hold ? 'Swap the card you drew' : "That card isn't in your hand");
      rest.splice(i, 1);
    }
    let out = asked as C[];
    const took = s.current?.took ?? null;
    if (took !== null && !rules.throwBack && out.includes(took))
      refuse("You can't discard the card you just took");
    const judged = rules.check?.(out.slice(), s);
    if (judged) out = judged.slice();
    if (rules.hold) s.drawn[s.turn] = [];
    else s.hands[s.turn] = rest;
    lay(s, out, random);
  };

  return {
    /**
     * Deals `each` cards to every seat from a shuffled `cards` and turns up
     * `up` cards (1 by default) to start the discard pile.
     */
    deal(
      cards: readonly C[],
      o: { seats: number; each: number; up?: number; turn?: Seat; random?: Random },
    ): DrawTable<C, N> {
      const { hands, rest } = deal(cards, o.seats, o.each);
      const up = Math.min(rest.length, o.up ?? 1);
      const t: DrawTable<C, any> = {
        turn: o.turn ?? 0,
        direction: 1,
        step: first,
        pile: rest.slice(0, up),
        latest: up,
        current: null,
        plays: [],
        reshuffles: 0,
        closing: null,
        over: false,
        hands,
        stock: rest.slice(up),
        drawn: hands.map(() => []),
      };
      if (rules.auto && first === 'draw') {
        if (!o.random) throw new Error('drawTurns: pass random to deal when draws are automatic');
        open(t as S, o.random);
      }
      return t;
    },
    /** Draws from the stock or takes a discard. Checks `from`, which may come from a player. */
    draw,
    /** Discards one card, or a list of up to `most`. Checks what a player sent. */
    discard,
    /** Makes both steps of a turn in one move. */
    play(s: S, cards: unknown, from: unknown, random: Random) {
      expect(s, first);
      if (first === 'draw') draw(s, from, random);
      discard(s, cards, random);
      if (first === 'discard' && !s.over && s.step === 'draw') draw(s, from, random);
    },
    /** Puts the held card in place `at` of the hand and discards the card that was there. */
    swap(s: S, at: unknown, random: Random) {
      expect(s, 'discard');
      const held: C | undefined = rules.hold ? s.drawn[s.turn][0] : undefined;
      if (held === undefined) refuse('Draw a card first');
      const hand: C[] = s.hands[s.turn];
      if (typeof at !== 'number' || !Number.isInteger(at) || at < 0 || at >= hand.length)
        refuse('Choose a card in your hand');
      const old = hand[at];
      rules.check?.([old], s);
      hand[at] = held;
      s.drawn[s.turn] = [];
      begin(s).at = at;
      lay(s, [old], random);
    },
    /** Ends the turn where it stands. */
    pass(s: S, random: Random) {
      finish(s, random);
    },
    /** Refuses unless the seat to move has yet to act, as before calling the round. */
    ready(s: S) {
      if (s.over) refuse('This round is over');
      const opening = rules.auto && first === 'draw' ? second : first;
      if (s.step !== opening) refuse('Finish your turn first');
    },
    /** Adds the game's own facts, which everyone sees, to the turn under way. */
    note(s: S, note: N) {
      begin(s).note = note;
    },
    /** Turns play around. */
    reverse(s: S) {
      s.direction = s.direction === 1 ? -1 : 1;
    },
    /** The seat that plays after `from`, this turn's by default. */
    next,
    /** Lets every other seat take one more turn after this one, as after a knock. */
    lastRound(s: S) {
      if (s.closing !== null) return;
      s.closing = s.hands.filter((_, i) => i === s.turn || active(s, i)).length;
    },
    /** Ends the round now. */
    end(s: S) {
      s.over = true;
      close(s);
    },
    /** Whether the stock can give another card. Works on a view too. */
    canDraw,
    /** Discards the seat to move may take. Works on a view too. */
    offers: (t: Table): C[] => offered(t).map((i) => t.pile[i]),
    /** The card the seat to move may not discard. Works on a view too. */
    locked: (t: Table): C | null => (rules.throwBack ? null : (t.current?.took ?? null)),
    /** Cards `seat` is known to hold, because everyone saw them taken from the pile. */
    known(t: { plays: readonly DrawPlay<C, any>[] }, seat: Seat): C[] {
      const known: C[] = [];
      for (const p of t.plays) {
        if (p.seat !== seat) continue;
        if (p.took !== null) known.push(p.took);
        for (const c of p.discarded) {
          const i = known.indexOf(c);
          if (i >= 0) known.splice(i, 1);
        }
      }
      return known;
    },
    /** The cards of `all` that a view doesn't show, for bots that guess hidden hands. */
    unseen(v: DrawView<C, any>, all: readonly C[]): C[] {
      const gone = new Map<C, number>();
      const held = rules.hold && v.current ? v.drawn : [];
      for (const c of [...v.cards, ...v.pile, ...held]) gone.set(c, (gone.get(c) ?? 0) + 1);
      return all.filter((c) => {
        const n = gone.get(c) ?? 0;
        if (n) gone.set(c, n - 1);
        return !n;
      });
    },
    /** What `seat` may see. Keeps the game's own fields. */
    see(s: S, seat: Seat | null): Omit<S, 'hands' | 'stock' | 'drawn'> & DrawView<C, N> {
      const { hands, stock, drawn, ...rest } = s;
      return {
        ...rest,
        cards: seat === null ? [] : hands[seat],
        counts: hands.map((h) => h.length),
        stock: stock.length,
        drawn: seat === null ? [] : drawn[seat],
      } as any;
    },
  };
}
