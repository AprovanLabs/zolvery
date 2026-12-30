import { useContext, useEffect, useRef, useState } from 'react';
import type { Outcome, Seat } from '../api';
import { MatchContext, useMatch } from '../view/context';
import { SendGate } from './send';

/** State that lasts for one position and resets after every accepted move. */
export function useDraft<T>(empty: T): [T, (value: T) => void] {
  const seq = useContext(MatchContext)?.seq ?? 0;
  const now = useRef(seq);
  now.current = seq;
  const [draft, set] = useState<{ seq: number; value: T } | null>(null);
  return [
    draft && draft.seq === seq ? draft.value : empty,
    (value) => {
      // A late write from an earlier position leaves the current draft alone.
      if (now.current === seq) set({ seq, value });
    },
  ];
}

/**
 * Sends one move at a time and drops presses made while one is on its way.
 * `then` hears how each move went.
 */
export function useSend(then?: (outcome: Outcome) => void) {
  const match = useContext(MatchContext);
  const [gate] = useState(() => new SendGate());
  return (go: () => Promise<Outcome>) =>
    gate.send(go, match?.seq ?? 0, match?.turn.length === 1, then);
}

/**
 * True for `ms` after `key` changes to a new value while this view is open,
 * to keep a finished trick on the table. A null `key` shows nothing.
 */
export function useLinger(key: string | number | null, ms = 1200) {
  const [seen, setSeen] = useState(key);
  const lingering = key !== null && seen !== key;
  useEffect(() => {
    if (seen === key) return;
    if (!lingering) return setSeen(key);
    const t = setTimeout(() => setSeen(key), ms);
    return () => clearTimeout(t);
  }, [seen, key, lingering, ms]);
  return lingering;
}

/** Words for the seats of the current match. A lone player on this device is `You`. */
export function useTable() {
  const { seats, me, turn, result } = useMatch();
  const local = seats.filter((s) => s.local);
  const shared = local.length > 1;
  const you = (seat: Seat) => !shared && !!seats[seat]?.local;
  const name = (seat: Seat) => (you(seat) ? 'You' : (seats[seat]?.name ?? ''));
  const active = !result && me !== null && turn.includes(me);
  return {
    /** True when several people share this device. */
    shared,
    /** The seat that sits at the bottom of the board. It stays put on a shared device. */
    bottom: local[0]?.seat ?? me ?? 0,
    active,
    name,
    /** `Your` or `Ada's`. */
    whose: (seat: Seat) => (you(seat) ? 'Your' : `${name(seat)}'s`),
    /** `You have` or `Ada has`. */
    say: (seat: Seat, plain: string, third: string) => `${name(seat)} ${you(seat) ? plain : third}`,
    /** `Your turn.` or `Ada's turn.` */
    turnOf: (seat: Seat) => `${you(seat) ? 'Your' : `${name(seat)}'s`} turn.`,
    /** What to say while another seat plays. */
    waiting: turn.length ? `${name(turn[0])} is playing…` : '',
  };
}
