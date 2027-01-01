import type { Seat } from 'zolvery';
import { CLASHES, type Clash, type Fought, leader, SEATS, TOTAL, type View } from './rules';

/** One moment of a clash as the table shows it. */
export interface Frame {
  /** Which clash. */
  k: number;
  clash: Clash;
  down?: boolean;
  done?: Fought;
}

/** The spares of a clash in the order they came in. Both come together after a tie. */
export function spareOrder(c: Clash): Seat[][] {
  const sent = SEATS.filter((s) => c.spares[s] !== null);
  if (sent.length < 2) return sent.map((s) => [s]);
  const first = leader({ cards: c.cards, spares: [null, null] });
  return first === null ? [sent] : [[1 - first], [first]];
}

/** Every moment so far, in order. */
export function timeline(v: View): Frame[] {
  const out: Frame[] = [];
  const all: (Clash | Fought)[] = v.open ? [...v.fought, v.open] : v.fought;
  all.forEach((c, k) => {
    // The last clash of a round follows at once, so hold the result before it.
    if (k % CLASHES === CLASHES - 1) out.push(out[out.length - 1]);
    let clash: Clash = { cards: c.cards, spares: [null, null] };
    out.push({ k, clash, down: true }, { k, clash });
    for (const sent of spareOrder(c)) {
      clash = {
        cards: c.cards,
        spares: clash.spares.map((s, i) => (sent.includes(i) ? c.spares[i] : s)),
      };
      out.push({ k, clash });
    }
    if ('winner' in c) out.push({ k, clash, done: c });
  });
  // Let the last result sink in before the record takes its place.
  if (v.fought.length === TOTAL) out.push(out[out.length - 1]);
  return out;
}
