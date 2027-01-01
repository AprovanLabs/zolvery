import { useContext, useRef, useState, useSyncExternalStore } from 'react';
import type { Outcome, Seat } from '../api';
import { MatchContext, useMatch } from '../view/context';
import {
  draftTurn,
  keepDraft,
  keepsDrafts,
  keptDraft,
  noteDraft,
  watchDrafts,
} from '../view/drafts';
import { useKeys, useTouch } from './keys';
import { SendGate } from './send';

const still = () => () => {};

/**
 * State that lasts for one position and resets after every accepted move.
 * With `key`, it lasts until `key` changes instead. Name it with `keep` to
 * hold on to it across a reload of an online match, and to share it with the
 * `draft` of the game's mini view. Kept drafts are plain data, and null drops one.
 */
export function useDraft<T>(
  empty: T,
  key?: string | number,
  keep?: string,
): [T, (value: T) => void] {
  const at = useContext(MatchContext)?.seq ?? 0;
  const seq = key ?? at;
  const now = useRef(seq);
  now.current = seq;
  const [draft, set] = useState<{ seq: string | number; value: T; turn: number } | null>(null);
  const named = keep?.slice(0, 100);
  const name = named !== undefined && keepsDrafts() ? named : null;
  const turnNow = () => (named === undefined ? 0 : draftTurn(named));
  const turn = useSyncExternalStore(named === undefined ? still : watchDrafts, turnNow, turnNow);
  const kept = name === null ? undefined : (keptDraft(name, seq) as T | undefined);
  return [
    draft && draft.seq === seq && draft.turn === turn
      ? draft.value
      : kept === undefined
        ? empty
        : kept,
    (value) => {
      // A late write from an earlier position leaves the current draft alone.
      if (now.current !== seq) return;
      if (named !== undefined) (keepsDrafts() ? keepDraft : noteDraft)(named, seq, value);
      set({ seq, value, turn: turnNow() });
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

/** Words for the seats of the current match. A lone player on this device is `You`. */
export function useTable() {
  const { seats, me, turn, result } = useMatch();
  const local = seats.filter((s) => s.local);
  const shared = local.length > 1;
  const you = (seat: Seat) => !shared && !!seats[seat]?.local;
  const name = (seat: Seat) => (you(seat) ? 'You' : (seats[seat]?.name ?? ''));
  const active = !result && me !== null && turn.includes(me);
  // With one opponent, "them" is as clear as a name.
  const rival = (seat: Seat) => seats.length === 2 && local.length === 1 && !you(seat);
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
    /** Mid-sentence: `you`, `them` for a lone opponent, else `Ada`. */
    them: (seat: Seat) => (you(seat) ? 'you' : rival(seat) ? 'them' : name(seat)),
    /** Mid-sentence: `your`, `their` for a lone opponent, else `Ada's`. */
    their: (seat: Seat) => (you(seat) ? 'your' : rival(seat) ? 'their' : `${name(seat)}'s`),
    /** `Your turn.` or `Ada's turn.` */
    turnOf: (seat: Seat) => `${you(seat) ? 'Your' : `${name(seat)}'s`} turn.`,
    /** What to say while another seat plays. `Status` drops the name where `Seats` shows it. */
    waiting: turn.length ? `${name(turn[0])} is playing…` : '',
  };
}

/**
 * Guards a costly press on touch screens, as on a crowded board. A finger's
 * first tap holds the choice in `held` for a preview and a second tap on it
 * acts. A mouse or keyboard acts at once. Escape lets go. With `key`, the
 * choice lasts until `key` changes, as when others move at the same time.
 */
export function useConfirm<T>(act: (choice: T) => void, key?: string | number) {
  const touch = useTouch();
  const [held, setHeld] = useDraft<T | null>(null, key);
  const clear = () => setHeld(null);
  const confirm = (choice: T | null = held) => {
    if (choice === null) return;
    clear();
    act(choice);
  };
  useKeys(
    held === null
      ? undefined
      : (k) => {
          if (k !== 'Escape') return;
          clear();
          return true;
        },
  );
  return {
    held,
    press: (choice: T) => (held === choice || !touch.current ? confirm(choice) : setHeld(choice)),
    confirm: () => confirm(),
    clear,
  };
}
