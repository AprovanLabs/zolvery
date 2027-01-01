import { useContext, useEffect, useRef, useState } from 'react';
import type { Outcome, Seat } from '../api';
import type { Race } from '../play/dice';
import { MatchContext } from '../view/context';
import { attended, prefer, quicken, usePreferences } from '../view/prefer';
import { cx } from './base';
import { type Hold, hold, holding, open, release, shownRace } from './hold';
import { pending } from './motion';

export interface AutoOptions {
  /** Whether the step happens by itself until the player chooses. */
  auto?: boolean;
  /** Milliseconds to wait first, so players can follow. */
  wait?: number;
}

export const useChoice = (fallback = false) => usePreferences().auto ?? fallback;

/** Runs `act` once per position. True while it is on its way. */
function useDue(act: (() => unknown) | false | null | undefined, on: boolean, wait: number) {
  const match = useContext(MatchContext);
  const latest = useRef(act);
  latest.current = act;
  const tried = useRef<number | null>(null);
  const [late, setLate] = useState<number | null>(null);
  const seq = match?.seq ?? 0;
  const due = on && !!act && !!match && !match.result && attended();
  useEffect(() => {
    if (!due) return;
    // Once per position, so a refused step is left to the player.
    if (tried.current === seq) return setLate(seq);
    let timer = setTimeout(
      () => {
        tried.current = seq;
        timer = setTimeout(() => setLate(seq), 2000);
        const sent = latest.current ? latest.current() : null;
        Promise.resolve(sent).then(
          (o) => (o as Outcome | undefined)?.ok === false && setLate(seq),
          () => setLate(seq),
        );
      },
      quicken(wait + pending()),
    );
    return () => clearTimeout(timer);
  }, [due, seq, wait]);
  return due && late !== seq;
}

/**
 * Runs a step that needs no decision, such as the first roll of a turn, when
 * the player wants such steps automatic. Pass `act` only while the step is due
 * for this player. Show an `<AutoSwitch>` nearby. Returns the choice.
 */
export function useAuto(
  act: (() => unknown) | false | null | undefined,
  { auto = false, wait = 450 }: AutoOptions = {},
): boolean {
  const on = useChoice(auto);
  useDue(act, on, wait);
  return on;
}

/**
 * A quiet switch for whether steps like rolling dice happen by themselves.
 * The choice is remembered for every game. Give it the same `auto` as `useAuto`.
 */
export function AutoSwitch({
  label = 'Auto-roll',
  auto = false,
  className,
}: {
  label?: string;
  auto?: boolean;
  className?: string;
}) {
  const match = useContext(MatchContext);
  const on = useChoice(auto);
  if (match && (match.result || !match.seats.some((s) => s.local))) return null;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={cx('z-auto', className)}
      onClick={() => prefer({ auto: !on })}
    >
      <i aria-hidden="true" />
      {label}
    </button>
  );
}

export interface RollOptions extends AutoOptions {
  /** True while a choice may come before this roll, so it waits for a press. */
  manual?: boolean;
  /** True for a throw that shows at once, such as a shared opening roll. */
  instant?: boolean;
}

/**
 * Rolls for a race game the way the player prefers, by itself or by hand.
 * Works with or without `auto` in `raceTurns`. Read dice and passed throws
 * from the returned `race` and spread `dice` into `<Dice>`.
 */
export function useRoll<R extends Race>(
  race: R,
  onRoll: () => unknown,
  { auto = true, wait = 450, manual = false, instant = false }: RollOptions = {},
) {
  const match = useContext(MatchContext);
  const on = useChoice(auto);
  const mine = (s: Seat) => !!match?.seats[s]?.local;
  const live = !!match && !match.result;
  const holds = live && !on && !instant;
  const [kept, setKept] = useState<{ hold: Hold; race: Race; asked: boolean }>(() => ({
    hold: holds && match.seq === 0 ? hold(race, { throws: 0, thrown: null }, mine) : open(race),
    race,
    asked: false,
  }));

  let now = kept;
  if (kept.hold.throws !== race.throws) {
    let h = holds ? hold(race, kept.race, mine) : open(race);
    // The player already pressed Roll for this one.
    if (kept.asked && holding(h) && mine(h.queue[h.shown].seat)) h = release(h, mine);
    now = { hold: h, race, asked: false };
  } else if (holding(kept.hold) && (on || !live)) now = { hold: open(race), race, asked: false };
  if (now !== kept) setKept(now);

  const held = holding(now.hold);
  const shown = shownRace(race, now.hold);
  const due = live && !race.dice.length && match.me === race.turn && match.turn.includes(race.turn);
  const ask = () => {
    setKept({ hold: open(race), race, asked: true });
    return onRoll();
  };
  const coming = useDue(due && !manual && !held && ask, on, wait);
  const roll: (() => void) | undefined = held
    ? () => setKept({ hold: release(now.hold, mine), race, asked: false })
    : due && !coming
      ? () => void ask()
      : undefined;
  return {
    /** The race as the player should see it. `dice` is empty until they roll. */
    race: shown,
    /** Rolls now. Undefined when no roll is due. */
    roll,
    /** Props for `<Dice>`, which adds the Roll button and the switch. */
    dice: { race: shown as Race, onRoll: roll, auto },
  };
}
