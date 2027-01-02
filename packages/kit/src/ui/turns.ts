import { useContext, useEffect, useRef, useState } from 'react';
import type { Seat } from '../api';
import type { PlayingCard, TrickRules } from '../play/cards';
import { judgeTrick } from '../play/tricks';
import { SPEEDS } from '../runtime/prefer';
import { MatchContext } from '../view/context';
import { useHold } from '../view/ending';
import { quicken, useSpeed } from '../view/prefer';
import { still } from './motion';
import {
  advance,
  arrive,
  dequeue,
  enqueue,
  goal,
  type Pace,
  pause,
  type Queue,
  settled,
  start,
  type Table,
  type Taken,
  type TrickHand,
  type TrickPlay,
  waiting,
} from './pace';

/** Stretches a pause to the speed the player chose. */
function useStretch() {
  const speed = useSpeed();
  const { scale, ms: gap } = SPEEDS[speed];
  return {
    scale: quicken(scale),
    /** The pause between plays that arrive together. */
    step: (ms: number) =>
      speed === 'fast' ? quicken(ms) : Math.min(2600, Math.max(ms * scale, gap * 0.8)),
  };
}

/**
 * Shows tricks at a pace people can follow. Cards that arrive together land
 * one by one, and a finished trick stays a moment before it is swept to its
 * winner. Spread `trick` into `<Trick>` and hold moves back while `busy`.
 *
 * `last` is `{ plays, winner }` and comes back as `taken`. A tied trick has a
 * null `winner`.
 * `id` names the latest finished trick, such as `${hand}:${count}`, and is
 * null before the first trick of a hand.
 */
export function useTrick<T extends Taken>(
  plays: readonly TrickPlay[],
  last: T | null | undefined,
  id: string | number | null,
  {
    rules,
    hold = 1100,
    step = 320,
    hands,
    turn: due,
  }: {
    rules?: TrickRules;
    hold?: number;
    step?: number;
    /** The places at the table, from the bottom clockwise, when they aren't the match's seats. */
    hands?: readonly TrickHand[];
    /** The place to play next, given with `hands`. */
    turn?: Seat | null;
  } = {},
) {
  const match = useContext(MatchContext);
  const table: Table<T> = { plays, last: last ?? null, id: last ? id : null };
  const [kept, setKept] = useState<Pace<T>>(() => start(table));
  const pace = arrive(kept, table, (s) => !!(hands ? hands[s]?.mine : match?.seats[s]?.local));
  if (pace !== kept) setKept(pace);
  const latest = useRef(table);
  latest.current = table;

  const busy = waiting(pace);
  useHold(busy);
  const stretch = useStretch();
  const rest = Math.min(Math.max(hold, 2600), hold * stretch.scale);
  const gap = stretch.step(step);
  useEffect(() => {
    if (!waiting(kept)) return;
    const ms =
      kept.stage === 'hold' ? rest : kept.stage === 'sweep' ? (still() ? 0 : quicken(280)) : gap;
    const t = setTimeout(() => setKept(advance(kept, latest.current)), ms);
    return () => clearTimeout(t);
  }, [kept, rest, gap]);

  const past = !pace.held && !pace.shown.length && !!table.last;
  const done = pace.held ? (pace.stage === 'play' ? null : pace.held) : past ? table.last : null;
  const shown = past ? table.last!.plays : pace.shown;
  const now = hands ? (due ?? null) : match?.turn.length === 1 ? match.turn[0] : null;
  const turn = !busy && match && !match.result ? now : null;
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
    lit: busy
      ? done
        ? done.winner === null
          ? []
          : [done.winner]
        : next !== undefined
          ? [next]
          : []
      : undefined,
    /** What to say while late cards land. Empty otherwise. */
    waiting: next !== undefined ? `${(hands ?? match?.seats)?.[next]?.name ?? ''} is playing…` : '',
    /** Jumps to the present. */
    skip,
    trick: {
      plays: shown,
      winner: done?.winner ?? null,
      ...(done && done.winner === null ? { tied: true } : {}),
      leading: !done && rules && shown.length > 1 ? (judgeTrick(shown, rules)?.seat ?? null) : null,
      turn,
      past,
      sweep: pace.stage === 'sweep',
      label: done ? 'Last trick' : 'Trick',
      onSkip: busy ? skip : undefined,
      ...(hands ? { hands } : {}),
    },
  };
}

/**
 * Counts up to `count` one step at a time, to reveal cards in turn. A new
 * `key` starts again from `from`. What is there at first shows at once.
 * The result of a match waits until the count is reached.
 */
export function useReveal(count: number, key: string | number = 0, ms = 380, from = 0) {
  const { scale } = useStretch();
  const [at, setAt] = useState({ key, n: count });
  const n = Math.min(at.key === key ? at.n : from, count);
  if (at.key !== key || n !== at.n) setAt({ key, n });
  useHold(n < count && ms > 0);
  useEffect(() => {
    if (at.n >= count) return;
    const t = setTimeout(() => setAt({ key: at.key, n: at.n + 1 }), ms * scale);
    return () => clearTimeout(t);
  }, [at, count, ms, scale]);
  return n;
}

/**
 * Shows a growing list of plays, such as discards, at a pace people can
 * follow. Plays that arrive together land one by one, and one's own land at
 * once. A long backlog skips ahead. Hold moves back while `busy`. A new `key`
 * starts over. `ms` is the pause at the fastest speed; slower speeds stretch it.
 * With `beats`, a `useBeat` tells the plays at slower speeds and this holds
 * nothing back there.
 */
export function usePace(
  plays: readonly { seat: Seat }[],
  key: string | number = 0,
  ms = 420,
  beats = false,
) {
  const match = useContext(MatchContext);
  const count = plays.length;
  const told = useSpeed() !== 'fast' && beats;
  const [at, setAt] = useState<Queue>(() => settled(key, count));
  const now = told
    ? at.key === key && at.n === count && !at.rest
      ? at
      : settled(key, count)
    : enqueue(at, key, count, (i) => !!match?.seats[plays[i].seat]?.local);
  if (now !== at) setAt(now);
  const busy = now.n < count || now.hold;
  useHold(busy);
  const latest = useRef(count);
  latest.current = count;
  const gap = useStretch().step(ms);
  // Plays that arrive meanwhile leave the wait alone.
  useEffect(() => {
    if (!at.rest) return;
    const t = setTimeout(() => setAt(dequeue(at, latest.current)), pause(at, latest.current, gap));
    return () => clearTimeout(t);
  }, [at, gap]);
  return {
    /** How many plays show. */
    shown: now.n,
    busy,
    /** The seat about to play while `busy`. */
    next: (now.n < count ? plays[now.n].seat : null) as Seat | null,
    skip: () => setAt(settled(key, count)),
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
    /** Replaces the choice, as when one press picks a whole group. */
    set: (next: readonly PlayingCard[]) => setDraft({ key, cards: next.slice(0, max) }),
    clear: () => setDraft({ key, cards: [] }),
    hand: {
      onPlay: toggle,
      selected: has,
      playable: (c: PlayingCard) => max === 1 || !full || has(c),
    },
  };
}
