import { type Race, sumDice, type Throw } from '../play/dice';
import { Button, cx, Die, seatColor, vars } from './base';
import { useKeys } from './keys';
import { useTable } from './table';

/**
 * A throw of dice. Give it a race game's state and it shows the waiting dice,
 * or the last throw faded. `onRoll` adds a Roll button, also pressed with R.
 */
export function Dice({
  race,
  values,
  count = 2,
  spent,
  pyramid,
  total,
  onRoll,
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
  /** Shows the sum beside the dice. */
  total?: boolean;
  onRoll?: () => void;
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
  const sum = sumDice(shown);
  return (
    <div
      className={cx('z-dice', className)}
      style={vars({ '--z-seat': owner === undefined ? undefined : seatColor(owner) })}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout */}
      <div
        key={race?.throws ?? 0}
        role="group"
        aria-label={total && shown.length ? `Dice, total ${sum}` : 'Dice'}
        className="z-dice-row"
        data-faded={faded || undefined}
        data-thrown={(race && !faded) || undefined}
        data-pyramid={pyramid || undefined}
      >
        {shown.length
          ? shown.map((v, i) => (
              <span key={i} style={vars({ '--i': i })}>
                <Die value={v} pyramid={pyramid} spent={spent?.[i]} />
              </span>
            ))
          : Array.from({ length: count }, (_, i) => <i key={i} className="z-dice-empty" />)}
        {total && shown.length > 0 && (
          <b className="z-dice-total" aria-hidden="true">
            {sum}
          </b>
        )}
      </div>
      {onRoll && (
        <Button primary onClick={onRoll} aria-keyshortcuts="R">
          Roll
        </Button>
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
