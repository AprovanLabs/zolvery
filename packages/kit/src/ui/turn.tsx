// Whose turn it is, shown inside a status line where nothing else on the page says it.
import {
  Children,
  Fragment,
  isValidElement,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type { Seat } from '../api';
import { MatchContext, WhoseContext } from '../view/context';
import { useHolding } from '../view/ending';
import { seatColor, vars } from './base';
import { rise, settle, useChange } from './motion';
import { plain, useOthers, useSeatsShown } from './named';
import { type Standing, type TurnLine, turnLine, waitFor, yourTurn } from './whose';

/** Where play stands, when this view alone says whose turn it is. */
export function useStanding(): (Standing & { me: Seat }) | null {
  const whose = useContext(WhoseContext);
  const match = useContext(MatchContext);
  const seats = useSeatsShown();
  const { names } = useOthers();
  if (!whose || !match || match.result || match.me === null || match.run) return null;
  const { me, turn } = match;
  const name = (s: Seat) => match.seats[s]?.name ?? '';
  return {
    me,
    mine: turn.includes(me),
    up: turn.filter((s) => s !== me).map(name),
    others: names,
    duel: !!seats && seats.names.length === 2 && seats.you !== null,
    together: turn.length > 1,
    inviting: whose !== 'turns',
    opening: whose === 'opening',
  };
}

export interface Shown {
  mine: boolean;
  me: Seat;
  line: TurnLine;
  /** Words with pictures among them, which stay as they are. */
  rich?: ReactNode;
}

/** The parts of a fragment, or null. */
function partsOf(node: ReactNode): ReactNode[] | null {
  if (Array.isArray(node)) return Children.toArray(node);
  if (isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment)
    return Children.toArray(node.props.children);
  return null;
}

/** Folds whose turn it is into `node`. Null leaves the line as it is. */
export function useWhose(node: ReactNode, on: boolean, always = false): Shown | null {
  const s = useStanding();
  const busy = useHolding();
  if (!s || !on || (busy && !always)) return null;
  const { mine, me } = s;
  const empty = node == null || node === false;
  const text = empty ? '' : plain(node);
  if (text !== null) return { mine, me, line: turnLine(text, s) };
  if (!mine) return { mine, me, rich: node, line: { before: '', lead: waitFor(s), after: '' } };
  // News with a picture in it, then a plain prompt: the turn goes between them.
  const parts = partsOf(node) ?? [];
  let at = parts.length;
  while (at > 0 && plain(parts[at - 1]) !== null) at--;
  const tail = plain(parts.slice(at)) ?? '';
  const prompt = at > 0 && /^\s+[A-Z]/.test(tail) && !s.together ? tail.trim() : '';
  if (prompt)
    return {
      mine,
      me,
      rich: parts.slice(0, at),
      line: { before: '', lead: yourTurn(s), after: prompt },
    };
  return { mine, me, rich: node, line: { before: '', lead: '', after: '' } };
}

const stop = (s: string) => (/[.!?…:]$/.test(s) ? '' : '.');

/** The inside of a status line that says whose turn it is. */
export function WhoseWords({ mine, line, rich }: Shown) {
  const { before, lead, after } = line;
  const mark = (
    <i className="z-whose" aria-hidden="true">
      {!mine && (
        <>
          <i />
          <i />
          <i />
        </>
      )}
    </i>
  );
  const told = rich ?? before;
  if (!lead)
    return (
      <>
        {mark}
        <span className="z-hidden">Your turn. </span>
        {rich ?? after}
      </>
    );
  return (
    <>
      {told}
      {told ? ' ' : null}
      <b>
        {mark}
        {lead}
        {after && stop(lead)}
      </b>
      {after && ` ${after}`}
    </>
  );
}

/** Attributes of a status line that says whose turn it is. */
export const whoseMarks = (w: Shown) => ({
  'data-whose': w.mine ? 'mine' : 'theirs',
  style: w.mine ? vars({ '--z-seat': seatColor(w.me) }) : undefined,
});

// Status lines on screen, so a view without one still says whose turn it is.
let lines = 0;
const heard = new Set<() => void>();
const count = (by: number) => {
  lines += by;
  for (const f of heard) f();
};
const listen = (f: () => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** Notes that a status line is on screen. */
export function useLine() {
  const on = !!useContext(WhoseContext);
  useLayoutEffect(() => {
    if (!on) return;
    count(1);
    return () => count(-1);
  }, [on]);
}

/** Says whose turn it is beneath a view that has no status line. */
export function WhoseAlone() {
  const taken = useSyncExternalStore(
    listen,
    () => lines > 0,
    () => true,
  );
  const [seen, setSeen] = useState(false);
  useLayoutEffect(() => setSeen(true), []);
  const shown = useWhose('', seen && !taken, true);
  const ref = useRef<HTMLSpanElement>(null);
  useChange(shown ? shown.mine : null, (was) => {
    if (was === null || !ref.current) return;
    settle(ref.current);
    rise(ref.current, 0, 4);
  });
  if (!shown) return null;
  return (
    <p className="z-status z-alone" role="status" {...whoseMarks(shown)}>
      <span ref={ref}>
        <WhoseWords {...shown} />
      </span>
    </p>
  );
}
