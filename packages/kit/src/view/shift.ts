// Judges whether the main parts of a view stay put from one move to the next.

export interface Part {
  name: string;
  top: number;
  height: number;
  /** True for a part whose own change of height is what moves the rest. */
  grows?: boolean;
}

/** Pixels a part must move to count. */
export const NUDGE = 12;
/** Moves that must shift something before it is worth reporting. One change of phase is fine. */
export const OFTEN = 3;

/** The part that moved furthest between two looks, if any moved noticeably. */
export function shiftOf(was: readonly Part[], now: readonly Part[]) {
  let worst: { name: string; by: number } | null = null;
  for (const a of was) {
    const b = now.find((p) => p.name === a.name);
    if (!b) continue;
    const by = Math.max(Math.abs(b.top - a.top), a.grows ? Math.abs(b.height - a.height) : 0);
    if (by >= NUDGE && (!worst || by > worst.by)) worst = { name: a.name, by: Math.round(by) };
  }
  return worst;
}

/** What to tell a maker about the looks taken before and after each of several moves. */
export function judgeShifts(looks: readonly (readonly Part[])[]): string | null {
  const shifts = looks.slice(1).flatMap((l, i) => shiftOf(looks[i], l) ?? []);
  if (shifts.length < OFTEN) return null;
  const worst = shifts.reduce((a, b) => (b.by > a.by ? b : a));
  return `The layout moved on ${shifts.length} of ${looks.length - 1} moves, ${worst.name} by up to ${worst.by}px. Keep changing parts in Controls or Steady.`;
}
