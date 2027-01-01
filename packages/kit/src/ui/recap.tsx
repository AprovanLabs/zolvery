import type { ReactNode } from 'react';
import type { Outcome, Seat } from '../api';
import { plainScore, signedScore } from '../play/bidding';
import { Button, cx } from './base';
import { useKeys } from './keys';
import { SeatTag } from './named';
import { Heading, type Tone } from './pieces';
import { useSend } from './table';

/** One player's or one side's line in a `<HandRecap>`. */
export interface RecapRow {
  /** Whose line this is. */
  seat?: Seat;
  /** The seats of a side that scored together, in place of `seat`. */
  seats?: readonly Seat[];
  /** A name for the line, such as "Us". */
  name?: ReactNode;
  /** A few words beside the seat, such as "Partner" or "Made it". */
  note?: ReactNode;
  /** One value for each of `columns`. */
  values?: readonly ReactNode[];
  /** Points won or lost in this hand. */
  change?: number;
  /** The score after this hand. */
  total?: number;
  /** Colors `change`. Defaults to good for a gain and bad for a loss. */
  tone?: Tone;
}

/**
 * What each player or side scored in the hand just played, with a button to
 * go on. Put it in the `<CardTable>` once `useTrick` is no longer busy.
 * `<HandRecap kicker="Hand 2" title="You made your bid" columns={['Bid', 'Took']}
 * rows={seats.map((seat) => ({ seat, values: [bid[seat], took[seat]], change: won[seat], total: score[seat] }))}
 * onNext={myTurn ? () => move('next') : undefined} />`
 */
export function HandRecap({
  title = 'Hand over',
  kicker,
  detail,
  columns = [],
  rows,
  changeLabel = 'Hand',
  totalLabel = 'Total',
  low,
  onNext,
  next = 'Next hand',
  waiting,
  className,
  children,
}: {
  /** How the hand went for this player, such as "You made your bid". */
  title?: ReactNode;
  /** A small line over the title, such as "Hand 2 of 4". */
  kicker?: ReactNode;
  /** A sentence under the title. */
  detail?: ReactNode;
  /** Short headings for the `values` of each row. Keep to two or three. */
  columns?: readonly ReactNode[];
  rows: readonly RecapRow[];
  /** Heading over `change`. */
  changeLabel?: ReactNode;
  /** Heading over `total`. */
  totalLabel?: ReactNode;
  /** True when the lowest score wins. */
  low?: boolean;
  /** Goes on to the next hand. Leave out while waiting and at the end of the game. */
  onNext?: () => Promise<Outcome> | void;
  /** Words on the button. */
  next?: ReactNode;
  /** Keeps the button's place, greyed out with these words, while others get ready. */
  waiting?: ReactNode;
  className?: string;
  /** Shown between the scores and the button. */
  children?: ReactNode;
}) {
  const send = useSend();
  const go = () =>
    onNext &&
    send(() => {
      const out = onNext();
      return out && typeof out.then === 'function' ? out : Promise.resolve({ ok: true });
    });
  useKeys(
    onNext
      ? (k) => {
          if (k !== 'Enter') return;
          go();
          return true;
        }
      : undefined,
  );
  const changes = rows.some((r) => r.change !== undefined);
  const totals = rows.some((r) => r.total !== undefined);
  const toneOf = (r: RecapRow): Tone | undefined => {
    if (r.tone) return r.tone;
    if (!r.change) return undefined;
    return r.change > 0 !== !!low ? 'good' : 'bad';
  };
  const cell = (v: ReactNode) => (typeof v === 'number' ? plainScore(v) : v);
  return (
    <div className={cx('z-hand-recap', className)}>
      <Heading kicker={kicker} detail={detail}>
        {title}
      </Heading>
      <table>
        <thead>
          <tr>
            <th scope="col">
              <span className="z-hidden">Player</span>
            </th>
            {columns.map((c, i) => (
              <th key={i} scope="col">
                {c}
              </th>
            ))}
            {changes && <th scope="col">{changeLabel}</th>}
            {totals && <th scope="col">{totalLabel}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => {
            const seats = r.seats ?? (r.seat === undefined ? [] : [r.seat]);
            return (
              <tr key={i}>
                <th scope="row">
                  <span className="z-recap-who">
                    {seats.length > 0 && (
                      <span className="z-recap-seats">
                        {seats.map((s) => (
                          <SeatTag key={s} seat={s} />
                        ))}
                      </span>
                    )}
                    {(r.name != null || r.note != null) && (
                      <span className="z-recap-words">
                        {r.name != null && <b>{r.name}</b>}
                        {r.note != null && <small>{r.note}</small>}
                      </span>
                    )}
                  </span>
                </th>
                {columns.map((_, c) => (
                  <td key={c}>{cell(r.values?.[c])}</td>
                ))}
                {changes && (
                  <td>
                    {r.change !== undefined && (
                      <b className="z-recap-change" data-tone={toneOf(r)}>
                        {signedScore(r.change)}
                      </b>
                    )}
                  </td>
                )}
                {totals && (
                  <td>
                    {r.total !== undefined && (
                      <b className="z-recap-total">{plainScore(r.total)}</b>
                    )}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
      {children}
      {onNext ? (
        <Button primary onClick={go}>
          {next}
        </Button>
      ) : (
        waiting != null && (
          <Button primary disabled>
            {waiting}
          </Button>
        )
      )}
    </div>
  );
}
