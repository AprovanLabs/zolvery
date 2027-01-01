import { type KeyboardEvent, type ReactNode, useRef } from 'react';
import type { Outcome } from '../api';
import { plainScore } from '../play/bidding';
import { type Suit, suitName } from '../play/cards';
import { Button, cx, vars } from './base';
import { SuitMark } from './face';
import { useKeys } from './keys';
import { plain } from './named';
import { Heading } from './pieces';
import { useDraft, useSend } from './table';

/** A bid being chosen, and the suit that goes with it. */
export interface BidChoice {
  bid: number | null;
  suit?: Suit | null;
}

type Sent = Promise<Outcome> | void;

/** More bids than this show as one number to step through. */
const MOST_TILES = 16;

const NONE: BidChoice = { bid: null, suit: null };
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Columns that split `n` tiles into even rows. */
function columnsFor(n: number, most: number) {
  const rows = Math.ceil(n / most);
  return Math.max(1, Math.ceil(n / rows));
}

/** Moves focus among the enabled buttons of a group with the arrow keys. */
function arrows(e: KeyboardEvent<HTMLElement>, cols: number) {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[e.key];
  if (!by) return;
  const all = [...e.currentTarget.querySelectorAll('button')];
  const at = all.indexOf(e.target as HTMLButtonElement);
  if (at < 0) return;
  e.preventDefault();
  for (let i = at + by; i >= 0 && i < all.length; i += by)
    if (!all[i].disabled) {
      all[i].focus();
      return;
    }
}

/**
 * Chooses a bid. The player picks a number, and a suit when `suits` is given,
 * then confirms. Put it in a `<CardTable steady>` above the hand.
 * `<BidPicker bids={bidRange(0, 13)} onBid={(n) => move('bid', n)} />`
 * In an auction, keep every bid in `bids` and pass `open={(n) => n > high}`
 * with `onPass`, so the layout holds still. Without `onBid` it shows the bids
 * greyed out while others choose. Number keys pick and Enter confirms.
 */
export function BidPicker({
  bids,
  open,
  onBid,
  onPass,
  passLabel = 'Pass',
  title,
  kicker,
  text = plainScore,
  caption,
  about,
  suits,
  suitCaption,
  suitLabel = 'Suit',
  start,
  value,
  onChange,
  instant,
  confirm,
  verb = 'Bid',
  label = 'Bid',
  hold,
  className,
  children,
}: {
  /** Every bid to show, lowest first. Up to 16 show as tiles, more as a number to step through. */
  bids: readonly number[];
  /** Whether a bid may be made now. Others show greyed out. */
  open?: (bid: number) => boolean;
  /** Makes the bid. `suit` is null without `suits`. Leave out while it isn't this player's turn. */
  onBid?: (bid: number, suit: Suit | null) => Sent;
  /** Adds a Pass button. */
  onPass?: () => Sent;
  passLabel?: string;
  /** A heading over the bids, such as "Your bid". */
  title?: ReactNode;
  /** A small line over the heading. */
  kicker?: ReactNode;
  /** The words on a bid's tile, such as "Nil" for 0. */
  text?: (bid: number) => string;
  /** A small line under each bid, such as what it is worth. */
  caption?: (bid: number) => ReactNode;
  /** One line under the bids saying what the chosen bid means. Its room is kept before any is chosen. */
  about?: (bid: number | null, suit: Suit | null) => ReactNode;
  /** Suits to choose with the bid, or the suits that go with each bid. */
  suits?: readonly Suit[] | ((bid: number) => readonly Suit[]);
  /** A small line under each suit, such as how many cards of it the player holds. */
  suitCaption?: (suit: Suit, bid: number | null) => ReactNode;
  /** Names the row of suits for screen readers. */
  suitLabel?: string;
  /** The bid chosen at first, such as the lowest raise. */
  start?: number | null;
  /** Holds the choice yourself, as when tapping a card in the hand also chooses. Use with `onChange`. */
  value?: BidChoice;
  /** Hears each change of choice. */
  onChange?: (choice: BidChoice) => void;
  /** Makes a bid on the first press, for a few bids that are easy to judge. Ignored with `suits`. */
  instant?: boolean;
  /** Words for the confirm button. Defaults to "Confirm 4". */
  confirm?: (bid: number, suit: Suit | null) => ReactNode;
  /** The word for bidding, such as "Bet" or "Call". */
  verb?: string;
  /** Names the bids for screen readers. */
  label?: string;
  /** Keeps the choice while others move, until this changes. */
  hold?: string | number;
  className?: string;
  /** Shown between the bids and the buttons. */
  children?: ReactNode;
}) {
  const live = !!onBid;
  const [own, setOwn] = useDraft<BidChoice>(NONE, hold);
  const send = useSend();
  const typed = useRef({ digits: '', at: 0 });
  const run = (go: () => Sent) =>
    send(() => {
      const out = go();
      return out && typeof out.then === 'function' ? out : Promise.resolve({ ok: true });
    });

  const suitsFor = (n: number | null): readonly Suit[] =>
    !suits ? [] : typeof suits !== 'function' ? suits : n === null ? [] : suits(n);
  const can = (n: number) =>
    bids.includes(n) && (!open || open(n)) && (!suits || suitsFor(n).length > 0);
  const allowed = bids.filter(can);
  const steps = bids.length > MOST_TILES;
  const quick = !!instant && !suits && !steps;

  const given = value ?? own;
  const first = start ?? (steps ? (allowed[0] ?? null) : null);
  const bid = !live
    ? null
    : given.bid !== null && can(given.bid)
      ? given.bid
      : first !== null && can(first)
        ? first
        : steps
          ? (allowed[0] ?? null)
          : null;
  const row = typeof suits === 'function' ? [...new Set(bids.flatMap((n) => suits(n)))] : suits;
  // A suit may be chosen before the bid.
  const fitting =
    bid === null && live
      ? (row ?? []).filter((s) => allowed.some((n) => suitsFor(n).includes(s)))
      : suitsFor(bid);
  const suit: Suit | null = !suits
    ? null
    : given.suit && fitting.includes(given.suit)
      ? given.suit
      : fitting.length === 1 && bid !== null
        ? fitting[0]
        : null;
  const ready = bid !== null && (!suits || suit !== null);

  const choose = (c: BidChoice) => {
    if (!value) setOwn(c);
    onChange?.(c);
  };
  const place = (n: number, s: Suit | null) => onBid && run(() => onBid(n, s));
  const press = (n: number) => {
    if (!live || !can(n)) return;
    if (quick) place(n, null);
    else choose({ bid: n, suit: given.suit ?? null });
  };
  const pass = () => live && onPass && run(onPass);
  const at = bid === null ? -1 : allowed.indexOf(bid);
  const step = (by: number) => {
    const n = allowed[Math.max(0, Math.min(allowed.length - 1, at + by))];
    if (n !== undefined) press(n);
  };

  useKeys(
    live
      ? (k, e) => {
          if (e.repeat && !steps) return;
          if (/^[0-9]$/.test(k)) {
            // A number typed in one press can't wait for a second digit.
            if (quick && allowed.some((n) => n > 9 || n < 0)) return;
            const t = typed.current;
            const joined = Date.now() - t.at < 700 ? t.digits + k : k;
            const pick = [joined, k].find((d) => can(Number(d)));
            typed.current = { digits: joined, at: Date.now() };
            if (pick === undefined) return;
            press(Number(pick));
          } else if (k === 'Enter' && ready && !quick) place(bid!, suit);
          else if ((k === 'p' || k === 'P') && onPass) pass();
          else if (steps && (k === 'ArrowUp' || k === '+')) step(1);
          else if (steps && (k === 'ArrowDown' || k === '-')) step(-1);
          else return;
          return true;
        }
      : undefined,
  );

  const cols = columnsFor(bids.length, caption ? 4 : 7);
  const stop = bid ?? allowed[0];
  const said = (n: number) => `${verb} ${text(n)}`;
  const heard = (n: number) => {
    const more = caption && plain(caption(n));
    return more ? `${said(n)}, ${more}` : said(n);
  };
  const heardSuit = (s: Suit) => {
    const more = suitCaption && plain(suitCaption(s, bid));
    return capital(suitName(s)) + (more ? `, ${more}` : '');
  };

  return (
    <div
      className={cx('z-bidding', className)}
      data-idle={!live || undefined}
      data-steps={steps || undefined}
    >
      {title != null && <Heading kicker={kicker}>{title}</Heading>}
      {steps ? (
        <fieldset className="z-bid-steps" aria-label={label}>
          <button
            type="button"
            aria-label="Lower"
            disabled={!live || at <= 0}
            onClick={() => step(-1)}
          >
            −
          </button>
          <output aria-live="polite">
            <b>{bid === null ? '–' : text(bid)}</b>
            {caption && <small>{bid === null ? '' : caption(bid)}</small>}
          </output>
          <button
            type="button"
            aria-label="Higher"
            disabled={!live || at >= allowed.length - 1}
            onClick={() => step(1)}
          >
            +
          </button>
        </fieldset>
      ) : (
        <fieldset
          className="z-bids"
          aria-label={label}
          data-captioned={caption ? true : undefined}
          style={vars({ '--z-bid-cols': cols })}
          onKeyDown={(e) => arrows(e, cols)}
        >
          {bids.map((n) => {
            const words = text(n);
            return (
              <button
                key={n}
                type="button"
                disabled={!live || !can(n)}
                aria-pressed={quick ? undefined : bid === n}
                aria-label={heard(n)}
                tabIndex={n === stop ? 0 : -1}
                data-long={words.length > 2 || undefined}
                onClick={() => press(n)}
              >
                <b>{words}</b>
                {caption && <small>{caption(n)}</small>}
              </button>
            );
          })}
        </fieldset>
      )}
      {row && (
        <fieldset
          className="z-bids"
          aria-label={suitLabel}
          data-suits
          data-captioned={suitCaption ? true : undefined}
          style={vars({ '--z-bid-cols': row.length })}
          onKeyDown={(e) => arrows(e, row.length)}
        >
          {row.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!live || !fitting.includes(s)}
              aria-pressed={suit === s}
              aria-label={heardSuit(s)}
              onClick={() => choose({ bid, suit: s })}
            >
              <SuitMark suit={s} />
              {suitCaption && <small>{suitCaption(s, bid)}</small>}
            </button>
          ))}
        </fieldset>
      )}
      {about && (
        <p className="z-bid-about" aria-live="polite">
          {about(bid, suit)}
        </p>
      )}
      {children}
      {(!quick || onPass) && (
        <div className="z-bid-actions">
          {onPass && (
            <Button disabled={!live} onClick={pass}>
              {passLabel}
            </Button>
          )}
          {!quick && (
            <Button
              primary
              disabled={!ready}
              aria-label={
                ready && suit && !confirm ? `Confirm ${text(bid!)} in ${suitName(suit)}` : undefined
              }
              onClick={() => ready && place(bid!, suit)}
            >
              {ready
                ? (confirm?.(bid!, suit) ?? (
                    <>
                      Confirm {text(bid!)}
                      {suit && <SuitMark suit={suit} />}
                    </>
                  ))
                : bid !== null
                  ? `Choose a ${suitLabel.toLowerCase()}`
                  : `Choose a ${verb.toLowerCase()}`}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
