import { type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import type { Seat } from '../api';
import {
  type Bout,
  boutTargets,
  isOpenBout,
  seatsInPlay,
  shedOrdinal,
  shedPlace,
} from '../play/bouts';
import { cardName, type Play, type PlayingCard } from '../play/cards';
import { SPEEDS } from '../runtime/prefer';
import { MatchContext, useMatch } from '../view/context';
import { useHold } from '../view/ending';
import { quicken, useSpeed } from '../view/prefer';
import { useRoom } from '../view/room';
import { sound } from '../view/sound';
import { cx, seatColor, vars } from './base';
import { type HandDrop, Spread } from './cards';
import { type CardFaces, Face } from './face';
import { useKeys } from './keys';
import { animate, keysOf, slide, still, useCardMotion } from './motion';
import { SeatTag } from './named';
import { advance, arrive, goal, type Pace, start, type Table, waiting } from './pace';
import { Heading } from './pieces';
import { Controls } from './puzzle';
import { useDraft, useTable } from './table';

/** How far a defense sits from its attack, in card widths. */
const OFFSET = {
  over: [0.22, 0.5],
  beside: [1.1, 0],
  under: [0, 1.5],
  reply: [0, 1.5],
  'reply-across': [1.1, 0],
  single: [0, 0],
} as const;

const nameOf = (card: string | null | undefined, faces?: CardFaces) =>
  card == null
    ? (faces?.back ?? 'Face-down card')
    : faces
      ? faces.name(card)
      : cardName(card as PlayingCard);

/**
 * Attacks on the table, each with the card that beat it laid over it. Room is
 * kept for `most` of them, so the table holds still as attacks are added.
 * With `onPick`, open attacks can be chosen, and cards can be dragged onto them.
 */
export function Bouts<T extends string = PlayingCard>({
  bouts: all,
  faces,
  most,
  latest,
  columns,
  layout = 'over',
  size,
  onPick,
  target,
  mark,
  tags,
  note,
  past,
  sweep,
  taken,
  onSkip,
  deal,
  label = 'Attacks',
  empty,
  className,
}: {
  bouts: readonly Bout<T>[];
  /** Draws your own cards or tiles. */
  faces?: CardFaces<T>;
  /** The most attacks shown at once. Defaults to how many there are. */
  most?: number;
  /** Shows only the latest `most` attacks, letting older ones go. */
  latest?: boolean;
  /** Attacks in a row. Defaults to three or four, or up to six on a wide screen. */
  columns?: number;
  /**
   * Where the defense goes: `over` the attack, `beside` it, or `under` it.
   * `single` keeps no room for one, for cards that stand alone. `reply` shows
   * one player's turn, with the defense above the attack that followed it,
   * and `reply-across` puts the defense to its left.
   */
  layout?: 'over' | 'beside' | 'under' | 'reply' | 'reply-across' | 'single';
  /** Card width in pixels before the board grows it. Cards shrink to fit the table. */
  size?: number;
  /** Hears the index of the attack chosen. */
  onPick?: (index: number) => void;
  /** Which attacks may be chosen. Defaults to the open ones. */
  target?: (index: number) => boolean;
  /** Points out one attack, such as the latest. */
  mark?: (index: number) => boolean;
  /** Shows the mark of the seat that attacked under each attack. */
  tags?: boolean;
  /** A few words under an attack. */
  note?: (index: number) => ReactNode;
  /** Fades attacks that are over. */
  past?: boolean;
  /** Sweeps the cards away. */
  sweep?: boolean;
  /** The seat that takes the cards when they are swept. Without it they are thrown away. */
  taken?: Seat | null;
  /** Called when the attacks are pressed, to hurry them along. */
  onSkip?: () => void;
  /** A new value starts over. */
  deal?: string | number;
  label?: string;
  empty?: ReactNode;
  className?: string;
}) {
  const match = useContext(MatchContext);
  const ref = useRef<HTMLDivElement>(null);
  const skip = latest && most ? Math.max(0, all.length - most) : 0;
  const bouts = skip ? all.slice(skip) : all;
  const n = Math.max(1, most ?? bouts.length, bouts.length);
  const { height: room, portrait } = useRoom();
  const across = layout === 'reply-across';
  const alone = layout === 'single' || layout === 'reply';
  // Wide screens keep a few more in one row, where height is short.
  const cols = Math.max(
    1,
    Math.min(
      n,
      columns ??
        (!portrait && n <= 6 && layout !== 'beside' && !across
          ? n
          : alone
            ? n > 4 && n <= 6
              ? 3
              : 4
            : n === 4
              ? 2
              : 3),
    ),
  );
  const rows = Math.ceil(n / cols);
  const ratio = faces?.ratio ?? 1.4;
  const [dx, dy0] = OFFSET[layout];
  const reply = layout === 'reply' || across;
  const dy = layout === 'under' || layout === 'reply' ? ratio + 0.1 : dy0;
  const wide = 1 + dx;
  const tall = ratio + dy;
  const noted = !!tags || !!note;
  // Starts small enough to leave room for seats, a hand, and controls. The
  // board grows the cards into whatever height is spare.
  const spare = Math.max(130, room - 470) - rows * (noted ? 30 : 0) - (rows - 1) * 12;
  const base = Math.round(
    Math.max(36, Math.min(size ?? (n <= 1 ? 110 : n <= 2 ? 96 : 88), spare / (rows * tall))),
  );

  const flat: (string | null)[] = [];
  let gone = 0;
  const at = (latest ? all : bouts).map((b, i) => {
    if (i === skip) gone = flat.length;
    const a = b.attack != null ? flat.push(b.attack) - 1 : -1;
    const d = isOpenBout(b) ? -1 : flat.push(b.hidden && !reply ? null : (b.defense ?? null)) - 1;
    return [a, d];
  });
  if (skip) at.splice(0, skip);
  const ids = keysOf(flat);
  useCardMotion(ref, gone ? ids.slice(gone) : ids, `${cols}:${layout}`, {
    round: deal,
    deal: false,
    copies: true,
    gap: 160,
    enter: (el, delay) => {
      slide(el, 0, el.dataset.mine ? 60 : -40, 260, delay, true);
    },
  });

  const local = match?.seats.filter((s) => s.local) ?? [];
  const bottom = local[0]?.seat ?? match?.me ?? 0;
  const mine = (s: Seat | undefined) =>
    s !== undefined && match?.seats[s]?.local ? true : undefined;
  useEffect(() => {
    const box = ref.current;
    if (!sweep || !box) return;
    sound('sweep');
    const all = [...box.querySelectorAll<HTMLElement>('.z-bout')];
    const mid = box.getBoundingClientRect();
    const [ox, oy] = taken == null ? [70, 0] : taken === bottom ? [0, 90] : [0, -70];
    const runs = all.map((el) => {
      const r = el.getBoundingClientRect();
      const x = mid.left + mid.width / 2 - (r.left + r.width / 2);
      const y = mid.top + mid.height / 2 - (r.top + r.height / 2);
      return animate(
        el,
        [
          { translate: '0 0', opacity: 1 },
          { translate: `${x}px ${y}px`, opacity: 1, offset: 0.5 },
          { translate: `${x + ox}px ${y + oy}px`, opacity: 0, scale: '0.8' },
        ],
        280,
        0,
        'forwards',
      );
    });
    return () => {
      for (const a of runs) a?.cancel();
    };
  }, [sweep, taken, bottom]);

  const who = (s: Seat | undefined) =>
    s === undefined ? '' : `${match?.seats[s]?.name ?? `Player ${s + 1}`}: `;

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would fight the layout
    // biome-ignore lint/a11y/useKeyWithClickEvents: skipping is optional and the wait is short
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={cx('z-bouts', className)}
      data-layout={layout}
      data-lone={n === 1 || undefined}
      data-past={past || undefined}
      data-skip={onSkip ? true : undefined}
      data-noted={noted || undefined}
      onClick={onSkip}
      style={vars({
        '--z-bout-max': `${base}px`,
        '--z-bout-cols': cols,
        '--z-bout-rows': rows,
        '--z-bout-wide': wide,
        '--z-bout-tall': tall,
        '--z-bout-dx': dx,
        '--z-bout-dy': dy,
        '--z-bout-ratio': ratio,
      })}
    >
      <div className="z-bout-grid">
        {!bouts.length && empty && <span className="z-empty">{empty}</span>}
        {bouts.map((b, k) => {
          const [a, d] = at[k];
          const i = skip + k;
          const open = isOpenBout(b);
          const can = !!onPick && !reply && (target ? target(i) : open);
          const attack = `${who(b.by)}${nameOf(b.attack, faces)}`;
          // A player may see the card they laid face down themselves.
          const known = reply && !!b.hidden && b.defense != null;
          const defense = `${who(b.foe)}${nameOf(b.hidden && !known ? null : b.defense, faces)}${known ? ', face down' : ''}`;
          const words = note?.(i);
          const seat = b.by ?? b.foe;
          return (
            <div
              key={`${deal ?? ''}:${i}:${b.attack ?? ''}`}
              className="z-bout"
              data-open={open || undefined}
              data-target={can || undefined}
              data-drop={can ? `bout${i}` : undefined}
              data-marked={mark?.(i) || undefined}
              data-off={(!!onPick && !can) || undefined}
              style={vars({ '--z-seat': seat === undefined ? undefined : seatColor(seat) })}
            >
              <div className="z-bout-cards">
                {reply && d >= 0 && (
                  <Face
                    card={b.hidden && !known ? null : (b.defense as PlayingCard)}
                    own={faces}
                    className="z-bout-defense"
                    label={defense}
                    more={{
                      'data-card': ids[d],
                      'data-mine': mine(seat),
                      'data-veiled': known || undefined,
                    }}
                  />
                )}
                {a >= 0 ? (
                  <Face
                    card={b.attack as PlayingCard}
                    own={faces}
                    className="z-bout-attack"
                    label={open && layout !== 'single' ? `${attack}, attack` : attack}
                    onClick={can ? () => onPick!(i) : undefined}
                    more={{
                      'data-card': ids[a],
                      'data-mine': mine(b.by),
                      'data-across': (layout === 'over' && !open && !faces) || undefined,
                    }}
                  />
                ) : (
                  <Face slot own={faces} className="z-bout-attack" />
                )}
                {d >= 0 && !reply && (
                  <Face
                    card={b.hidden ? null : (b.defense as PlayingCard)}
                    own={faces}
                    className="z-bout-defense"
                    label={a >= 0 ? `${defense}, beats ${nameOf(b.attack, faces)}` : defense}
                    more={{ 'data-card': ids[d], 'data-mine': mine(b.foe) }}
                  />
                )}
              </div>
              {noted && (
                <span className="z-bout-note">
                  {tags && seat !== undefined && <SeatTag seat={seat} />}
                  {words}
                </span>
              )}
            </div>
          );
        })}
      </div>
      {/* Comes last, so the attack under a dragged card wins over the table. */}
      {onPick && !onSkip && <span className="z-bout-floor" data-drop="bouts" />}
    </div>
  );
}

/**
 * Answers attacks from a hand. A card that beats one attack goes there at
 * once. A card that beats several is held until the player chooses which.
 * Spread `hand` into `<Hand>` and `table` into `<Bouts>`.
 *
 * `other` gives some cards a second use, such as passing an attack on. Such a
 * card that beats nothing is used at once. One that also beats an attack is
 * held, so the game can offer that use while `held` is set.
 */
export function useBoutPick<T extends string = PlayingCard>(
  bouts: readonly Bout<T>[],
  can: (card: T, attack: T, index: number) => boolean,
  play: (card: T, index: number) => void,
  on = true,
  other?: { can: (card: T) => boolean; play: (card: T) => void },
) {
  const [held, setHeld] = useDraft<T | null>(null);
  const [dragged, setDragged] = useState<T | null>(null);
  const card = on ? held : null;
  const targets = (c: T) => boutTargets(bouts, c, can);
  useKeys(
    card === null
      ? undefined
      : (k) => {
          if (k !== 'Escape') return;
          setHeld(null);
          return true;
        },
  );
  const send = (c: T, i: number) => {
    setHeld(null);
    play(c, i);
  };
  const press = (c: T) => {
    const list = targets(c);
    const also = !!other?.can(c);
    if (card === c) setHeld(null);
    else if (list.length === 1 && !also) send(c, list[0]);
    else if (list.length) setHeld(c);
    else if (also) other!.play(c);
  };
  // Anywhere else on the table does what a press does.
  const drop: HandDrop<T> = {
    accepts: (c, t) =>
      t === 'bouts'
        ? !!other?.can(c) || targets(c).length > 0
        : targets(c).some((i) => t === `bout${i}`),
    onDrop: (c, t) => (t === 'bouts' ? card !== c && press(c) : send(c, Number(t.slice(4)))),
    onDrag: (c) => setDragged(c),
  };
  const aimed = card ?? (on ? dragged : null);
  const open = aimed === null ? [] : targets(aimed);
  return {
    /** The card waiting for an attack to be chosen. */
    held: card,
    clear: () => setHeld(null),
    /** Whether `c` beats any open attack. */
    can: (c: T) => targets(c).length > 0,
    /** Plays `c`, or holds it when it could go to several attacks. */
    press,
    hand: {
      drop: on ? drop : undefined,
      selected: card === null ? undefined : (c: T) => c === card,
    },
    table: {
      onPick: aimed === null ? undefined : (i: number) => send(aimed, i),
      target: (i: number) => open.includes(i),
    },
  };
}

/** A finished round of attacks. `taken` is the seat that picks the cards up. */
export interface BoutRound<T extends string = PlayingCard> {
  bouts: readonly Bout<T>[];
  taken?: Seat | null;
}

interface Held<R> {
  plays: readonly Play[];
  winner: Seat;
  round: R;
}

const slotOf = (p: Play) => p.card as string;

/** The cards of `bouts` in the order they arrived, those in `known` first. */
function arrivals(bouts: readonly Bout<string>[], known: readonly Play[]): Play[] {
  const all = new Map<string, Play>();
  bouts.forEach((b, i) => {
    const add = (side: string, seat: Seat | undefined) => {
      const card = `${i}${side}` as PlayingCard;
      all.set(card, { seat: seat ?? -1, card });
    };
    if (b.attack != null) add('a', b.by);
    if (!isOpenBout(b)) add('d', b.foe);
  });
  const out = known.filter((p) => all.get(slotOf(p))?.seat === p.seat);
  const seen = new Set(out.map(slotOf));
  for (const [k, p] of all) if (!seen.has(k)) out.push(p);
  return out;
}

function arrived<T extends string>(bouts: readonly Bout<T>[], shown: readonly Play[]): Bout<T>[] {
  const seen = new Set(shown.map(slotOf));
  const out: Bout<T>[] = [];
  bouts.forEach((b, i) => {
    const a = seen.has(`${i}a`);
    const d = seen.has(`${i}d`);
    if (!a && !d) return;
    if (d) out.push(b);
    else out.push({ attack: b.attack, ...(b.by === undefined ? {} : { by: b.by }) });
  });
  return out;
}

/**
 * Shows rounds of attacks at a pace people can follow. Cards that arrive
 * together land one by one, and a finished round stays a moment before it is
 * swept away. Spread `table` into `<Bouts>` and hold moves back while `busy`.
 * `id` names the latest finished round and is null before the first. Give
 * each `Bout` its `by` and `foe`, so one's own cards land at once. With
 * `keep`, the finished round stays faded until the next attack.
 */
export function useBoutRound<R extends BoutRound<any>>(
  bouts: R['bouts'],
  last: R | null | undefined,
  id: string | number | null,
  { hold = 1100, step = 380, keep = false }: { hold?: number; step?: number; keep?: boolean } = {},
) {
  const match = useContext(MatchContext);
  const [kept, setKept] = useState<Pace<Held<R>> | null>(null);
  const now = last?.bouts.length ? id : null;
  const known = kept?.shown ?? [];
  const same = kept?.id === now;
  const done: Held<R> | null =
    now === null || !last
      ? null
      : same && kept?.held
        ? kept.held
        : { plays: arrivals(last.bouts, known), winner: last.taken ?? -1, round: last };
  const table: Table<Held<R>> = {
    plays: arrivals(bouts, same && !kept?.held ? known : []),
    last: done,
    id: now,
  };
  const pace = kept ? arrive(kept, table, (s) => !!match?.seats[s]?.local) : start(table);
  if (pace !== kept) setKept(pace);
  const latest = useRef(table);
  latest.current = table;

  const busy = waiting(pace);
  useHold(busy);
  const speed = useSpeed();
  const { scale, ms } = SPEEDS[speed];
  const rest = Math.min(Math.max(hold, 2600), hold * quicken(scale));
  const gap = speed === 'fast' ? quicken(step) : Math.min(2600, Math.max(step * scale, ms * 0.8));
  useEffect(() => {
    if (!kept || !waiting(kept)) return;
    const wait =
      kept.stage === 'hold' ? rest : kept.stage === 'sweep' ? (still() ? 0 : quicken(280)) : gap;
    const t = setTimeout(() => setKept(advance(kept, latest.current)), wait);
    return () => clearTimeout(t);
  }, [kept, rest, gap]);

  const held = pace.held?.round ?? null;
  const landed = held && pace.stage !== 'play' ? held : null;
  const past = !held && keep && !pace.shown.length && !!done;
  const shown: R | null = held ?? (past ? last! : null);
  const next = busy && !landed ? goal(pace, table)[pace.shown.length]?.seat : undefined;
  const skip = () => setKept(start(latest.current));
  return {
    /** True while a finished round or late cards are being shown. */
    busy,
    /** The finished round being shown, even before all its cards have landed. */
    held,
    /** The finished round once all its cards have landed. */
    landed,
    /** The finished round on the table, held or left over. */
    shown,
    past,
    /** Seats to fill while `busy`, for `<Seats turn>`. */
    lit: busy
      ? landed
        ? landed.taken == null
          ? []
          : [landed.taken]
        : next !== undefined && next >= 0
          ? [next]
          : []
      : undefined,
    skip,
    table: {
      bouts: (past
        ? last!.bouts
        : busy
          ? arrived(held ? held.bouts : bouts, pace.shown)
          : bouts) as R['bouts'],
      sweep: pace.stage === 'sweep',
      taken: shown?.taken ?? null,
      past,
      onSkip: busy ? skip : undefined,
    },
  };
}

/**
 * The status line and the buttons that go with it, such as taking cards.
 * They share one row on a wide board and stack on a narrow one, and keep
 * their room so nothing moves. With `inline`, for one short button, they
 * share a row on a narrow board too.
 */
export function BoutActions({
  status,
  inline,
  children,
}: {
  status: ReactNode;
  inline?: boolean;
  children?: ReactNode;
}) {
  const over = !!useContext(MatchContext)?.result;
  return (
    <div className="z-bout-actions" data-inline={inline || undefined}>
      <div>
        {status}
        {!over && <Controls height={48}>{children}</Controls>}
      </div>
    </div>
  );
}

/**
 * Props for `<Seats>` in a game where players go out: the cards each holds,
 * and the place of each seat that got out. `notes` replaces the line under a
 * seat still in play.
 */
export function shedSeats(
  left: readonly number[],
  out: readonly Seat[],
  o: {
    notes?: readonly (ReactNode | null | undefined)[];
    /** What is held. Defaults to `card`. */
    unit?: string;
    /** The word under a seat that got out. Defaults to `out`. */
    word?: string;
    /** Names the seat left holding cards once the game is over. */
    loser?: Seat | null;
  } = {},
) {
  const unit = o.unit ?? 'card';
  return {
    compact: true,
    label: `${unit[0].toUpperCase()}${unit.slice(1)}s left`,
    scores: left.map((n, s) => {
      const place = shedPlace(out, s);
      return place ? (
        <span className="z-shed-out" role="img" aria-label={`${shedOrdinal(place)} out`}>
          {shedOrdinal(place)}
        </span>
      ) : (
        n
      );
    }) as ReactNode[],
    notes: left.map((n, s): ReactNode => {
      if (shedPlace(out, s)) return o.word ?? 'out';
      if (o.loser === s) return 'last';
      return o.notes?.[s] ?? (n === 1 ? unit : `${unit}s`);
    }),
  };
}

/** What to say in an empty hand once its player is out. */
export const shedEmpty = (out: readonly Seat[], seat: Seat | null, unit = 'card') => {
  const place = seat === null ? 0 : shedPlace(out, seat);
  return place ? `You got out ${shedOrdinal(place)}` : `No ${unit}s left`;
};

/** A status line for the end of a game settled by `shedResult` or `fewestWins`. */
export function useShedEnd(
  out: readonly Seat[],
  seats: number,
  unit = 'card',
): { loser: Seat | null; hint: string } {
  const { me, result } = useMatch();
  const table = useTable();
  const rest = seatsInPlay(seats, out);
  const loser = rest.length === 1 ? rest[0] : null;
  const won = result?.winners ?? [];
  let hint: string;
  if (result?.forfeit !== undefined) hint = 'The game ended early.';
  else if (!won.length) hint = rest.length ? 'Nobody came out ahead.' : 'Everyone got out.';
  else if (me === null || table.shared)
    hint = `${table.name(won[0])} ${out[0] === won[0] ? 'got out first' : `held the fewest ${unit}s`}.`;
  else if (won.includes(me))
    hint = out[0] === me ? 'You got out first.' : `You held the fewest ${unit}s.`;
  else if (shedPlace(out, me)) hint = 'You got out safely.';
  else hint = loser === me ? `You were left holding ${unit}s.` : 'The game is over.';
  return { loser, hint };
}

/**
 * The end of a game where players go out: who got out in what order, and the
 * cards still held.
 */
export function ShedRecap<T extends string = PlayingCard>({
  out,
  hands,
  faces,
  title,
  kicker,
  className,
}: {
  out: readonly Seat[];
  /** The cards each seat holds at the end. */
  hands: readonly (readonly T[])[];
  faces?: CardFaces<T>;
  title: ReactNode;
  kicker?: ReactNode;
  className?: string;
}) {
  const match = useContext(MatchContext);
  const name = (s: Seat) => match?.seats[s]?.name ?? `Player ${s + 1}`;
  const rest = hands.flatMap((h, s) => (h.length && !out.includes(s) ? [s] : []));
  return (
    <div className={cx('z-shed-recap', className)}>
      <Heading kicker={kicker}>{title}</Heading>
      {out.length > 0 && (
        <ol className="z-shed-order" aria-label="Order out">
          {out.map((s, i) => (
            <li key={s}>
              <SeatTag seat={s}>{shedOrdinal(i + 1)}</SeatTag>
            </li>
          ))}
        </ol>
      )}
      {rest.map((s) => (
        <div key={s} className="z-shed-left">
          <SeatTag seat={s}>{`${hands[s].length} left`}</SeatTag>
          <Spread
            cards={hands[s]}
            faces={faces}
            size={hands[s].length > 12 ? 30 : 38}
            label={`${name(s)}'s cards`}
          />
        </div>
      ))}
    </div>
  );
}
