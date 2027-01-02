// Tells apart moves that touch the same targets.
import type { Screen } from './near';
import { plain } from './words';

/**
 * The control that finishes one of several moves over the same targets, such
 * as "Ask Theo" for "Ask Theo about the Mayor". Each of those moves has to
 * open with the name of a different control.
 */
export function byOpening(labels: string[], sc: Screen, taken: Set<number>): number[] | null {
  const ctl = sc.open.filter((i) => {
    const b = sc.read[i].head;
    return (
      sc.seen.spots[i].kind === 'control' &&
      !taken.has(i) &&
      !sc.read[i].place &&
      b.includes(' ') &&
      /[a-z]{2}/.test(b)
    );
  });
  if (ctl.length < labels.length) return null;
  const out: number[] = [];
  for (const l of labels) {
    const a = plain(l);
    const hits = ctl.filter((i) => a.startsWith(`${sc.read[i].head} `));
    if (hits.length !== 1 || out.includes(hits[0])) return null;
    out.push(hits[0]);
  }
  return out;
}
