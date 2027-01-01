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

/** Text smaller than this is hard to read on any screen. */
export const SMALLEST = 10;

export interface Words {
  text: string;
  size: number;
  /** Pixels of text cut off sideways without an ellipsis. */
  cut: number;
}

/** What to tell a maker about text that is too small or cut off. */
export function judgeWords(words: readonly Words[]): string | null {
  const short = (t: string) => {
    const s = t.replace(/\s+/g, ' ').trim();
    return s.length > 30 ? `${s.slice(0, 29)}…` : s;
  };
  const small = words.filter((w) => w.size < SMALLEST && w.text.trim().length > 2);
  if (small.length)
    return `Text is only ${Math.round(small[0].size * 10) / 10}px, such as "${short(small[0].text)}". Use 12px or more, or the Text component.`;
  const cut = words.find((w) => w.cut > 4);
  return cut ? `"${short(cut.text)}" is cut off. Let it wrap or shorten it.` : null;
}
