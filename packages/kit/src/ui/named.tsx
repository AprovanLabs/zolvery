// What the seats on screen already tell, so the rest of a view needn't repeat it.
import { type ReactNode, useContext, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { Seat } from '../api';
import { MatchContext } from '../view/context';
import { seatColor, vars } from './base';
import { awaited, besideName, spareNames } from './names';

/** A shape for each seat, so color is not the only difference. */
export const EMBLEMS = [
  'M12 6a6 6 0 1 0 .01 0z',
  'M12 5l7 13H5z',
  'M6.5 6.5h11v11h-11z',
  'M12 4l7 8-7 8-7-8z',
  'M10 5h4v5h5v4h-5v5h-4v-5H5v-4h5z',
  'M12 4l2.4 5.2 5.6.6-4.2 3.8 1.2 5.6L12 16.4 7 19.2l1.2-5.6L4 9.8l5.6-.6z',
  'M4 16a8 8 0 0 1 16 0z',
  'M5 6h14v4H5zM5 14h14v4H5z',
];

export const Emblem = ({ seat }: { seat: Seat }) => (
  <svg className="z-emblem" viewBox="0 0 24 24" aria-hidden="true">
    <path d={EMBLEMS[seat % EMBLEMS.length]} />
  </svg>
);

interface Shown {
  names: readonly string[];
  /** The seat the viewer alone plays, if any. */
  you: Seat | null;
  lit: readonly Seat[];
  /** Whether the seats light whoever the status line waits for. */
  follows: boolean;
  over: boolean;
}

interface Known {
  seats: Shown | null;
  /** Whether anything in this view stands for a seat by its mark. */
  marked: boolean;
  /** Seats the status line waits for. */
  waits: readonly Seat[];
}

const NONE: Known = { seats: null, marked: false, waits: [] };
let known = NONE;
const owners = new Map<object, Shown>();
const heard = new Set<() => void>();

function tell(next: Partial<Known>) {
  const was = known;
  known = { ...known, ...next };
  if (JSON.stringify(was) === JSON.stringify(known)) {
    known = was;
    return;
  }
  for (const f of heard) f();
}
const listen = (f: () => void) => {
  heard.add(f);
  return () => {
    heard.delete(f);
  };
};
const useKnown = () =>
  useSyncExternalStore(
    listen,
    () => known,
    () => NONE,
  );

/** Lets `Seats` say what it shows. Returns what it should show in turn. */
export function useShowSeats(shown: Shown) {
  const me = useRef({});
  const key = JSON.stringify(shown);
  useLayoutEffect(() => {
    owners.set(me.current, JSON.parse(key));
    tell({ seats: owners.get(me.current) });
  }, [key]);
  useLayoutEffect(() => {
    const id = me.current;
    return () => {
      owners.delete(id);
      tell({ seats: [...owners.values()].pop() ?? null });
    };
  }, []);
  const { marked, waits } = useKnown();
  return { marked, waits };
}

/** The seats on screen, when there are several. */
export function useSeatsShown() {
  const match = useContext(MatchContext);
  const { seats } = useKnown();
  return match && !match.run && seats && seats.names.length > 1 ? seats : null;
}

/** Whether a seat may be shown by its mark alone. Asking for it marks the seats too. */
export function useMarks(want = true) {
  const seats = useSeatsShown();
  const on = want && !!seats;
  useLayoutEffect(() => {
    if (on && !known.marked) tell({ marked: true });
  }, [on]);
  return on ? seats : null;
}

const aliases = (s: Shown, seat: Seat) =>
  seat === s.you ? [s.names[seat], 'You'] : [s.names[seat] ?? ''];

/** The words left on a tag once the name gives way to a mark, or null to keep the tag as it is. */
export function useTagWords(seat: Seat, children: ReactNode) {
  const seats = useSeatsShown();
  const text = plain(children);
  let rest: string | null = null;
  if (seats && seats.names[seat] !== undefined) {
    if (children == null) rest = '';
    else if (text !== null) rest = besideName(text, aliases(seats, seat)) ?? text.trim();
  }
  useMarks(rest !== null);
  return rest === null ? null : { rest, name: seats!.names[seat] };
}

/** The text of children made only of words. */
export function plain(node: ReactNode): string | null {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node) && node.every((n) => typeof n === 'string' || typeof n === 'number'))
    return node.join('');
  return null;
}

/** Names that may be spared: everyone's but the viewer's own. */
export function useOthers() {
  const match = useContext(MatchContext);
  const seats = useSeatsShown();
  if (seats) return { seats, names: seats.names.filter((n, i) => i !== seats.you && n !== 'You') };
  if (!match || match.run || match.seats.length < 2) return { seats, names: [] };
  const alone = match.seats.filter((s) => s.local).length === 1;
  return { seats, names: match.seats.filter((s) => !(alone && s.local)).map((s) => s.name) };
}

/** Text with repeated names said once. */
export function useOnce(node: ReactNode): ReactNode {
  const { names } = useOthers();
  const text = names.length ? plain(node) : null;
  return text ? spareNames(text, names) : node;
}

/** A status line without the names the seats already tell. */
export function useSpared(node: ReactNode, on = true): ReactNode {
  const { seats, names } = useOthers();
  const text = on && names.length ? plain(node) : null;
  const ids = (who: string[]) => who.map((n) => seats?.names.indexOf(n) ?? -1);
  const waits = text && seats?.follows ? ids(awaited(text, names)).join() : '';
  useLayoutEffect(() => {
    if (!waits) return;
    tell({ waits: waits.split(',').map(Number) });
    return () => tell({ waits: [] });
  }, [waits]);
  if (!text) return node;
  if (!seats || seats.over) return spareNames(text, names);
  const duel = seats.names.length === 2 && seats.you !== null;
  return spareNames(
    text,
    names,
    (who) => duel || seats.follows || ids(who).every((s) => seats.lit.includes(s)),
  );
}

/**
 * Stands for a seat beside its cards or scores. Shows the seat's mark where
 * `Seats` already names players, else the name. Children add a word, as "+8".
 */
export function SeatTag({ seat, children }: { seat: Seat; children?: ReactNode }) {
  const match = useContext(MatchContext);
  const tag = useTagWords(seat, children);
  if (tag)
    return (
      <span
        className="z-tag"
        data-marked={tag.rest ? 'more' : 'only'}
        role="img"
        aria-label={tag.rest ? `${tag.name} ${tag.rest}` : tag.name}
        title={tag.name}
        style={vars({ '--z-seat': seatColor(seat) })}
      >
        <Emblem seat={seat} />
        {tag.rest}
      </span>
    );
  return (
    <span className="z-tag" style={vars({ '--z-seat': seatColor(seat) })}>
      {children ?? match?.seats[seat]?.name ?? `Player ${seat + 1}`}
    </span>
  );
}

/** The seat a heading names in full, where seats are shown. */
export function useSeatNamed() {
  const seats = useSeatsShown();
  return (node: ReactNode): Seat | null => {
    if (!seats || typeof node !== 'string') return null;
    const i = seats.names.findIndex((_, s) => aliases(seats, s).includes(node));
    return i < 0 ? null : i;
  };
}
