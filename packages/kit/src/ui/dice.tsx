import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type Race, sumDice, type Throw } from '../play/dice';
import { MatchContext } from '../view/context';
import { quicken } from '../view/prefer';
import { AutoSwitch, useChoice } from './autoplay';
import { Button, cx, Die, seatColor, vars } from './base';
import { useKeepFocus, useKeys } from './keys';
import { animate, land, pending, rise, tumble } from './motion';
import { useTable } from './table';

/**
 * A throw of dice that tumbles whenever it changes. Give it a race game's
 * state and it shows the waiting dice, or the last throw faded. `onRoll` adds
 * a Roll button, also pressed with R.
 */
export function Dice({
  race,
  values,
  count = 2,
  spent,
  pyramid,
  sticks,
  kernels,
  cowries,
  long,
  total,
  roll,
  onRoll,
  auto,
  className,
}: {
  race?: Race;
  /** Dice to show in place of `race.dice`. */
  values?: readonly number[];
  /** Empty places shown before the first throw. */
  count?: number;
  /** Which dice have been played. */
  spent?: readonly boolean[];
  pyramid?: boolean;
  /** Draws each die as a throwing stick that shows 0 or 1. */
  sticks?: boolean;
  /** Draws each die as a kernel that shows 0 or 1. */
  kernels?: boolean;
  /** Draws each die as a cowrie shell that shows 0 or 1. */
  cowries?: boolean;
  /** Draws long dice with pointed ends. 1 to 3 show as strokes and any higher value as a cross. */
  long?: boolean;
  /** Shows the sum beside the dice, or what a function makes of the throw. */
  total?: boolean | ((dice: readonly number[]) => number | string);
  /** Names the throw when `values` is used without `race`, so a repeated throw tumbles too. */
  roll?: string | number;
  onRoll?: () => void;
  /** Set by `useRoll`. Adds the switch for automatic rolling. */
  auto?: boolean;
  className?: string;
}) {
  const live = values ?? race?.dice ?? [];
  const shown = live.length ? live : (race?.thrown?.dice ?? []);
  const owner = live.length ? race?.turn : race?.thrown?.seat;
  const faded = !live.length && shown.length > 0;
  useKeys(
    onRoll &&
      ((k, e) => {
        if (k.toLowerCase() !== 'r' || e.repeat) return;
        onRoll();
        return true;
      }),
  );
  const sum = typeof total === 'function' && shown.length ? total(shown) : sumDice(shown);

  const row = useRef<HTMLDivElement>(null);
  const tray = useRef<HTMLDivElement>(null);
  const match = useContext(MatchContext);
  const seq = match?.seq ?? 0;
  // Rolling by hand puts the button where the dice are, so nothing below it jumps.
  const byHand = !useChoice(auto) && auto !== undefined && !match?.result;
  const id = race ? race.throws : (roll ?? live.join());
  const seen = useRef(seq === 0 && race ? -1 : id);

  // A throw with no move stays in view for a moment before the button takes its place.
  const [read, setRead] = useState({ id, reading: false });
  let now = read;
  if (read.id !== id) {
    const back = race && Number(id) < Number(read.id);
    now = { id, reading: byHand && !!onRoll && faded && !back };
    setRead(now);
  }
  const reading = now.reading && !!onRoll;
  useEffect(() => {
    if (!read.reading) return;
    const timer = setTimeout(
      () => setRead({ id: read.id, reading: false }),
      quicken(Math.min(pending(), 450) * 0.8 + 900),
    );
    return () => clearTimeout(timer);
  }, [read]);
  const press = reading ? undefined : onRoll;
  useKeepFocus(auto === undefined ? false : press ? 'roll' : reading ? false : 'play');
  const swapped = byHand && !!press;
  useLayoutEffect(() => {
    if (!swapped) return;
    const a = rise(tray.current?.querySelector('.z-button'), 0, 4);
    return () => a?.cancel();
  }, [swapped]);
  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = id;
    const box = row.current;
    if (!box || was === id || !shown.length) return;
    if (typeof was === 'number' && typeof id === 'number' && race && id < was) return;
    // Pieces finish moving before the next throw.
    const wait = Math.min(pending(), 450) * 0.8;
    const stops = [...box.querySelectorAll<HTMLElement>('.z-die')].map((d, i) =>
      tumble(d, shown[i], i, wait),
    );
    const runs = [land(box.querySelector('.z-dice-total'), wait + 260)];
    // A throw with no move shows in full before it fades.
    if (faded && !(byHand && onRoll))
      runs.push(
        animate(
          box,
          [{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: getComputedStyle(box).opacity }],
          900,
          wait,
        ),
      );
    return () => {
      seen.current = was;
      for (const stop of stops) stop();
      for (const r of runs) r?.cancel();
    };
  }, [id]);

  const button = press && (
    <Button primary onClick={press} aria-keyshortcuts="R">
      Roll
    </Button>
  );
  return (
    <div
      className={cx('z-dice', className)}
      data-auto={auto === undefined ? undefined : true}
      data-hand={byHand || undefined}
      style={vars({ '--z-seat': owner === undefined ? undefined : seatColor(owner) })}
    >
      <div ref={tray} className="z-dice-tray">
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
        <div
          ref={row}
          role="group"
          aria-label={`${sticks ? 'Sticks' : cowries ? 'Shells' : 'Dice'}${total && shown.length ? `, total ${sum}` : ''}`}
          className="z-dice-row"
          data-faded={(faded && !reading) || undefined}
          aria-hidden={swapped || undefined}
          data-pyramid={pyramid || kernels || cowries || long || undefined}
          data-long={long || undefined}
          data-sticks={sticks || undefined}
        >
          {shown.length
            ? shown.map((v, i) => (
                <span key={i}>
                  <Die
                    value={v}
                    pyramid={pyramid}
                    stick={sticks}
                    kernel={kernels}
                    cowrie={cowries}
                    long={long}
                    spent={spent?.[i]}
                  />
                </span>
              ))
            : Array.from({ length: count }, (_, i) => <i key={i} className="z-dice-empty" />)}
          {total && shown.length > 0 && (
            <b className="z-dice-total" aria-hidden="true">
              {sum}
            </b>
          )}
        </div>
        {byHand && button}
      </div>
      {!byHand && button}
      {auto !== undefined && (
        <div className="z-dice-foot">
          <AutoSwitch auto={auto} />
        </div>
      )}
    </div>
  );
}

/** A sentence about throws that allowed no move, or an empty string. */
export function usePassed(
  passed: readonly Throw[],
  show: (dice: number[]) => string | number = (dice) => dice.join(' and '),
) {
  const { name } = useTable();
  if (!passed.length) return '';
  if (passed.length > 1) return `${passed.length} throws in a row had no move.`;
  return `${name(passed[0].seat)} rolled ${show(passed[0].dice)} and had no move.`;
}
