import { useContext, useEffect, useRef, useState } from 'react';
import type { Seat } from '../api';
import { type Play, type PlayingCard, type TrickRules, trickWinner } from '../play/cards';
import { MatchContext } from '../view/context';
import { still } from './motion';
import { advance, arrive, goal, type Pace, start, type Table, type Taken, waiting } from './pace';

/**
 * Shows tricks at a pace people can follow. Cards that arrive together land
 * one by one, and a finished trick stays a moment before it is swept to its
 * winner. Spread `trick` into `<Trick>` and hold moves back while `busy`.
 *
 * `last` is `{ plays, winner }` and comes back as `taken`.
 * `id` names the latest finished trick, such as `${hand}:${count}`, and is
 * null before the first trick of a hand.
 */
export function useTrick<T extends Taken>(
  plays: readonly Play[],
  last: T | null | undefined,
  id: string | number | null,
  { rules, hold = 1100, step = 320 }: { rules?: TrickRules; hold?: number; step?: number } = {},
) {
  const match = useContext(MatchContext);
  const table: Table<T> = { plays, last: last ?? null, id: last ? id : null };
  const [kept, setKept] = useState<Pace<T>>(() => start(table));
  const pace = arrive(kept, table, (s) => !!match?.seats[s]?.local);
  if (pace !== kept) setKept(pace);
  const latest = useRef(table);
  latest.current = table;

  const busy = waiting(pace);
  useEffect(() => {
    if (!waiting(kept)) return;
    const ms = kept.stage === 'hold' ? hold : kept.stage === 'sweep' ? (still() ? 0 : 280) : step;
    const t = setTimeout(() => setKept(advance(kept, latest.current)), ms);
    return () => clearTimeout(t);
  }, [kept, hold, step]);

  const past = !pace.held && !pace.shown.length && !!table.last;
  const done = pace.held ? (pace.stage === 'play' ? null : pace.held) : past ? table.last : null;
  const shown = past ? table.last!.plays : pace.shown;
  const turn = !busy && match && !match.result && match.turn.length === 1 ? match.turn[0] : null;
  const next = busy && !done ? goal(pace, table)[pace.shown.length]?.seat : undefined;
  const skip = () => setKept(start(latest.current));
  return {
    /** True while a finished trick or late cards are being shown. */
    busy,
    /** The finished trick being shown, even before all its cards have landed. */
    held: pace.held,
    /** The finished trick on the table, if any. */
    taken: done,
    /** True when that trick is over and the table waits for the next lead. */
    past,
    /** The seat whose turn the table shows. */
    turn: turn as Seat | null,
    /** Seats to fill while `busy`, for `<Seats turn>`. */
    lit: busy ? (done ? [done.winner] : next !== undefined ? [next] : []) : undefined,
    /** What to say while late cards land. Empty otherwise. */
    waiting: next !== undefined ? `${match?.seats[next]?.name ?? ''} is playing…` : '',
    /** Jumps to the present. */
    skip,
    trick: {
      plays: shown,
      winner: done?.winner ?? null,
      leading: !done && rules && shown.length > 1 ? trickWinner(shown, rules)!.seat : null,
      turn,
      past,
      sweep: pace.stage === 'sweep',
      label: done ? 'Last trick' : 'Trick',
      onSkip: busy ? skip : undefined,
    },
  };
}

/**
 * Counts up to `count` one step at a time, to reveal cards in turn. A new
 * `key` starts again from `from`. What is there at first shows at once.
 */
export function useReveal(count: number, key: string | number = 0, ms = 380, from = 0) {
  const [at, setAt] = useState({ key, n: count });
  const n = Math.min(at.key === key ? at.n : from, count);
  if (at.key !== key || n !== at.n) setAt({ key, n });
  useEffect(() => {
    if (at.n >= count) return;
    const t = setTimeout(() => setAt({ key: at.key, n: at.n + 1 }), ms);
    return () => clearTimeout(t);
  }, [at, count, ms]);
  return n;
}

/**
 * Shows a growing list of plays, such as discards, at a pace people can
 * follow. Plays that arrive together land one by one, and one's own land at
 * once. Hold moves back while `busy`. A new `key` starts over.
 */
export function usePace(plays: readonly { seat: Seat }[], key: string | number = 0, ms = 420) {
  const match = useContext(MatchContext);
  const count = plays.length;
  // `rest` holds the next play back for a moment after one lands.
  const [at, setAt] = useState({ key, n: count, rest: false, hold: false });
  let now = at.key === key && at.n <= count ? at : { key, n: 0, rest: false, hold: false };
  if (now.n < count && !now.rest) {
    const n = Math.max(now.n, count - 12) + 1;
    // One play on a settled table lands at once and holds nothing up.
    now = { key, n, rest: n < count || !!match?.seats[plays[n - 1].seat]?.local, hold: false };
  }
  if (now !== at) setAt(now);
  useEffect(() => {
    if (!at.rest) return;
    const wait = count - at.n > 5 ? ms / 2 : ms;
    const t = setTimeout(
      () =>
        setAt(
          at.n < count
            ? { key: at.key, n: at.n + 1, rest: true, hold: at.n + 1 === count }
            : { key: at.key, n: at.n, rest: false, hold: false },
        ),
      wait,
    );
    return () => clearTimeout(t);
  }, [at, count, ms]);
  const busy = now.n < count || now.hold;
  return {
    /** How many plays show. */
    shown: now.n,
    busy,
    /** The seat about to play while `busy`. */
    next: (now.n < count ? plays[now.n].seat : null) as Seat | null,
    skip: () => setAt({ key, n: count, rest: false, hold: false }),
  };
}

/**
 * Chooses up to `max` cards from a hand. The choice lasts while other seats
 * move, and starts over when `key` changes. Spread `hand` into `<Hand>`.
 */
export function usePick(cards: readonly PlayingCard[], max: number, key: string | number = 0) {
  const [draft, setDraft] = useState<{ key: string | number; cards: PlayingCard[] }>({
    key,
    cards: [],
  });
  const chosen = draft.key === key ? draft.cards : [];
  const picked = cards.filter((c) => chosen.includes(c));
  const full = picked.length >= max;
  const has = (c: PlayingCard) => picked.includes(c);
  const toggle = (c: PlayingCard) => {
    let next: PlayingCard[];
    if (has(c)) next = chosen.filter((x) => x !== c);
    else if (max === 1) next = [c];
    else if (full) return;
    else next = [...picked, c];
    setDraft({ key, cards: next });
  };
  return {
    picked,
    full,
    has,
    toggle,
    clear: () => setDraft({ key, cards: [] }),
    hand: {
      onPlay: toggle,
      selected: has,
      playable: (c: PlayingCard) => max === 1 || !full || has(c),
    },
  };
}
