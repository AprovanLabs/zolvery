import { type ReactNode, useContext, useLayoutEffect, useRef } from 'react';
import type { Outcome, Seat } from '../api';
import {
  keptDice,
  openDice,
  type Reroll,
  type RoundTally,
  rivalsOf,
  rollsLeft,
  roundWords,
} from '../play/rerolls';
import { MatchContext } from '../view/context';
import { reopened } from '../view/sound';
import { type AutoOptions, AutoSwitch, useAuto } from './autoplay';
import { Button, cx, Die, seatColor, vars } from './base';
import { TableBar } from './cards';
import { Reference } from './council';
import { Choice } from './frame';
import { useKeepFocus, useKeys } from './keys';
import { animate, pending, rise, tumble } from './motion';
import { SeatTag } from './named';
import { Scorecard } from './pieces';
import { cue } from './sound';
import { useDraft, useSend, useTable } from './table';

export interface RerollOptions extends AutoOptions {
  /** Whether this player may act now. Defaults to whether it is their turn. */
  active?: boolean;
  /** Whether a die may be kept. */
  can?: (i: number) => boolean;
  /** Why the dice chosen may not be kept, as `rerollTurn`'s `check` says. */
  check?: (dice: number[], turn: Reroll) => string | null | undefined | false;
  /** Dice chosen to begin with. Defaults to those kept on the last roll. */
  start?: number[];
  /** The next roll keeps nothing and follows automatic rolling, like the first. */
  forced?: boolean;
}

/**
 * Lets the player choose dice to keep in a turn run by `rerollTurn`. Number
 * keys choose dice and R rolls. The first roll of a turn follows the player's
 * choice of automatic rolling. Spread `dice` into `<RerollDice>` and `button`
 * into `<RollButton>`.
 */
export function useReroll(
  turn: Reroll,
  onRoll: (keep: number[]) => Promise<Outcome>,
  { active, can, check, start, forced = false, auto = false, wait = 450 }: RerollOptions = {},
) {
  const match = useContext(MatchContext);
  const send = useSend();
  const mine = !!match && !match.result && match.me !== null && match.turn.includes(match.me);
  const live = mine && (active ?? true);
  const rolled = turn.dice.length > 0;
  const left = rollsLeft(turn);
  const open = openDice(turn);
  const first = start ?? (turn.lock ? [] : open.filter((i) => turn.kept[i]));
  const [picked, setPicked] = useDraft<number[]>(first, turn.throws);
  const choosing = live && rolled && !forced && (left > 0 || turn.lock);
  const chosen = choosing ? picked : [];
  const faces = chosen.map((i) => turn.dice[i]);
  const why = choosing && chosen.length >= turn.least ? check?.(faces, turn) || null : null;
  const ready = choosing && chosen.length >= turn.least && !why;
  const rest = open.length - chosen.length;
  const canRoll = live && left > 0 && (!rolled || forced || (ready && rest > 0));

  const allowed = (i: number) => choosing && open.includes(i) && (!can || can(i));
  const toggle = (i: number) => {
    if (!allowed(i)) return;
    setPicked(
      picked.includes(i) ? picked.filter((k) => k !== i) : [...picked, i].sort((a, b) => a - b),
    );
  };
  const roll = () => {
    if (canRoll) return send(() => onRoll(chosen));
  };
  const on = useAuto(live && (!rolled || forced) && left > 0 && roll, { auto, wait });
  useKeepFocus(live && `${match?.seq}`);
  useKeys(
    live
      ? (k, e) => {
          if (e.repeat) return;
          if (k.toLowerCase() === 'r' && canRoll) roll();
          else if (/^[1-9]$/.test(k) && allowed(Number(k) - 1)) toggle(Number(k) - 1);
          else return;
          return true;
        }
      : undefined,
  );
  return {
    /** Indexes of the dice chosen now. */
    picked: chosen,
    /** Their faces. */
    faces,
    /** Every face kept so far, with those chosen now. */
    held: turn.lock ? keptDice(turn).concat(faces) : faces,
    /** How many dice the next roll would throw. */
    rest: rolled ? rest : turn.count,
    /** Rolls left this turn. */
    left,
    /** Whether the dice chosen now may be kept. */
    ready,
    /** Why they may not, from `check`. */
    problem: why,
    canRoll,
    /** Whether automatic rolling is on. */
    auto: on,
    roll: () => void roll(),
    pick: setPicked,
    /** Sends another move, such as ending the turn, one at a time with rolls. */
    send,
    dice: {
      turn,
      picked: choosing ? chosen : undefined,
      onPick: choosing ? toggle : undefined,
      can: can && allowed,
      lit: forced || undefined,
    } as RerollDiceProps,
    button: {
      onClick: () => void roll(),
      disabled: !canRoll,
      children: !rolled
        ? 'Roll'
        : !left
          ? 'No rolls left'
          : canRoll
            ? `Roll ${rest}`
            : 'Roll again',
    } as RollButtonProps,
  };
}

/** What `useReroll` returns. */
export type Rerolling = ReturnType<typeof useReroll>;

interface RollButtonProps {
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
  children?: ReactNode;
}

/** The button that rolls, also pressed with R through `useReroll`. */
export function RollButton({ primary = true, disabled, ...rest }: RollButtonProps) {
  return (
    <Button
      className="z-reroll-go"
      primary={primary && !disabled}
      disabled={disabled}
      aria-keyshortcuts="R"
      {...rest}
    />
  );
}

interface RerollDiceProps {
  turn: Reroll;
  /** Dice chosen now. Without it, the dice kept on the last roll are marked. */
  picked?: readonly number[];
  onPick?: (i: number) => void;
  can?: (i: number) => boolean;
  /** Dice shown faded before the first roll, such as those of the last turn. */
  last?: readonly number[] | null;
  /** Whether each of `last` was kept. */
  lastKept?: readonly boolean[];
  /** Shows locked dice as hits in place of fading them. */
  lit?: boolean;
  /** Dice in a row. Defaults to all of them up to five, and rows of three beyond. */
  columns?: number;
  /** What a screen reader calls the dice. */
  label?: string;
  className?: string;
}

/** The dice of a turn run by `rerollTurn`. Only the dice rolled again tumble. */
export function RerollDice({
  turn,
  picked,
  onPick,
  can,
  last,
  lastKept,
  lit,
  columns,
  label = 'Dice',
  className,
}: RerollDiceProps) {
  const box = useRef<HTMLDivElement>(null);
  const seen = useRef(turn.throws);
  const ghost = !turn.dice.length && !!last?.length;
  const shown = ghost ? last! : turn.dice;
  const kept = ghost ? (lastKept ?? []) : turn.kept;
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = turn.throws;
    if (turn.throws <= was || !box.current) return;
    const wait = Math.min(pending(), 300);
    let n = 0;
    const stops = [...box.current.querySelectorAll<HTMLElement>('.z-die')].flatMap((d, i) =>
      (turn.lock && turn.still !== undefined ? i < turn.still : kept[i])
        ? []
        : [tumble(d, shown[i], n++, wait)],
    );
    return () => {
      seen.current = was;
      for (const stop of stops) stop();
    };
  }, [turn.throws]);
  const cols = columns ?? (turn.count <= 5 ? turn.count : Math.ceil(turn.count / 2));
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    <div
      ref={box}
      role="group"
      aria-label={label}
      className={cx('z-reroll', className)}
      data-ghost={ghost || undefined}
      data-many={cols > 3 || undefined}
      style={vars({ '--z-cols': cols })}
    >
      {shown.length
        ? shown.map((v, i) => {
            const locked = turn.lock && !!kept[i];
            const press = !locked && !ghost && onPick ? () => onPick(i) : undefined;
            const chosen = !locked && (picked ? picked.includes(i) : !!kept[i]);
            return (
              <Die
                key={i}
                value={v}
                spent={locked}
                className={locked ? (lit ? 'z-reroll-lit' : 'z-reroll-locked') : undefined}
                selected={press ? chosen : chosen || undefined}
                disabled={!!press && !!can && !can(i)}
                onClick={press}
              />
            );
          })
        : Array.from({ length: turn.count }, (_, i) => <i key={i} className="z-dice-empty" />)}
    </div>
  );
}

/**
 * A dice cup over hidden dice. With `dice` and `open` the cup lifts to show
 * them. A new `roll` shakes the cup. `onPress` makes it a button, as for
 * peeking or lifting. `seat` colors the cup after whoever holds it.
 */
export function DiceCup({
  dice,
  open = false,
  count = 2,
  roll,
  seat,
  onPress,
  label,
  secret,
  className,
}: {
  /** The dice under the cup, when this player may see them. */
  dice?: readonly number[] | null;
  open?: boolean;
  count?: number;
  /** Names the latest shake, such as the number of rolls so far. */
  roll?: number | string;
  seat?: Seat;
  onPress?: () => void;
  /** What pressing does, such as "Peek under the cup". */
  label?: string;
  /** Marks open dice as seen by this player alone. */
  secret?: boolean;
  className?: string;
}) {
  const cup = useRef<SVGSVGElement>(null);
  const under = useRef<HTMLDivElement>(null);
  const showing = open && !!dice?.length;
  const seen = useRef({ roll, showing });
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = { roll, showing };
    if (roll !== undefined && was.roll !== undefined && roll !== was.roll) {
      if (!reopened()) cue('rattle');
      animate(
        cup.current,
        [0, -9, 8, -6, 4, 0].map((x, i) => ({
          translate: `${x}px ${i % 2 ? -10 : 0}px`,
          rotate: `${x}deg`,
        })),
        460,
        0,
        'none',
      );
    } else if (showing !== was.showing && !reopened()) cue(showing ? 'open' : 'close');
    if (showing && !was.showing) rise(under.current, 80, 4);
  }, [roll, showing]);

  const n = dice?.length || count;
  const inside = (
    <>
      <div ref={under} className="z-cup-dice" aria-hidden={!showing || undefined}>
        {showing
          ? dice!.map((v, i) => <Die key={i} value={v} />)
          : Array.from({ length: n }, (_, i) => <i key={i} />)}
      </div>
      <svg ref={cup} className="z-cup-cover" viewBox="0 0 160 120" aria-hidden="true">
        <path d="M50 10h60c5 0 8 3 9 8l17 84H24l17-84c1-5 4-8 9-8z" />
        <path className="z-cup-band" d="M31 70h98M28 84h104" />
        <rect x="16" y="100" width="128" height="14" rx="7" />
      </svg>
      <i className="z-cup-base" />
    </>
  );
  const common = {
    className: cx('z-cup', className),
    'data-open': showing || undefined,
    'data-secret': (showing && secret) || undefined,
    style: vars({ '--z-cup': seat === undefined ? undefined : seatColor(seat), '--z-cols': n }),
  };
  const said = showing
    ? `Dice showing ${dice!.join(' and ')}${secret ? ', only you see them' : ''}`
    : 'Dice hidden under the cup';
  return onPress ? (
    <button
      type="button"
      {...common}
      aria-label={label ? `${said}. ${label}` : said}
      onClick={onPress}
    >
      {inside}
    </button>
  ) : (
    <div {...common} role="img" aria-label={said}>
      {inside}
    </div>
  );
}

/** The line above the table that says which round it is, with one more fact at the right. */
export function RoundBar({ tally, children }: { tally: RoundTally; children?: ReactNode }) {
  return (
    <TableBar className="z-rounds">
      <span>{roundWords(tally)}</span>
      {children != null && <span>{children}</span>}
    </TableBar>
  );
}

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

/** How each score changed, round by round, for the end of a match. */
export function RoundSheet({ tally, className }: { tally: RoundTally; className?: string }) {
  const table = useTable();
  const solo = tally.scores.length === 1;
  const plain = tally.scoring === 'penalties' && tally.start === 0;
  return (
    <Scorecard
      className={className}
      columns={solo ? undefined : tally.scores.map((_, i) => table.name(i))}
      rows={[
        ...tally.past.map((row, k) => ({
          label: `Round ${k + 1}`,
          value: row.map((n) => (plain ? n : signed(n))),
        })),
        { label: 'Total', value: tally.scores, total: true },
      ]}
    />
  );
}

/**
 * Chooses one of the other players, each shown by their mark and score. With
 * `confirm`, such as "Give 4", the chosen player's button shows those words
 * and a second press calls `onConfirm`.
 */
export function RivalChoice({
  tally,
  seat = tally.turn,
  value,
  onChange,
  confirm,
  onConfirm,
  label = 'Choose a player',
  disabled,
}: {
  tally: RoundTally;
  /** Who chooses. Defaults to the seat to move. */
  seat?: Seat;
  value: Seat | null;
  onChange: (seat: Seat) => void;
  confirm?: string;
  onConfirm?: (seat: Seat) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <div className="z-rivals">
      <Choice
        label={label}
        value={value}
        onChange={(s) => (s === value && onConfirm ? onConfirm(s) : onChange(s))}
        disabled={disabled}
        options={rivalsOf(tally, seat).map((s) => ({
          value: s,
          label: <SeatTag seat={s}>{confirm && s === value ? confirm : tally.scores[s]}</SeatTag>,
        }))}
      />
    </div>
  );
}

/** The quiet row under the buttons for a `Reference` and the automatic rolling switch. */
export function DiceFoot({
  auto,
  children,
}: {
  /** Adds the switch for automatic rolling, with the same default as `useReroll`. */
  auto?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="z-reroll-foot">
      {children}
      {auto !== undefined && <AutoSwitch auto={auto} />}
    </div>
  );
}

export interface DiceRank {
  /** Example dice. */
  dice: readonly number[];
  name: string;
  /** What the roll is worth, such as "8". */
  value?: ReactNode;
  /** Marks the roll on the table now. */
  now?: boolean;
}

/** The order of rolls, best first, folded away under the buttons. */
export function DiceRanking({
  ranks,
  title = 'Ranking of rolls',
  children,
}: {
  ranks: readonly DiceRank[];
  title?: string;
  /** A line under the list. */
  children?: ReactNode;
}) {
  return (
    <Reference title={title}>
      <ol className="z-ranks">
        {ranks.map((r) => (
          <li key={r.name} data-now={r.now || undefined}>
            <span className="z-ranks-dice" aria-hidden="true">
              {r.dice.map((v, i) => (
                <Die key={i} value={v} />
              ))}
            </span>
            <span>{r.name}</span>
            {r.value != null && <b>{r.value}</b>}
          </li>
        ))}
      </ol>
      {children && <p className="z-ranks-note">{children}</p>}
    </Reference>
  );
}
