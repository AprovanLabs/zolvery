// Facts about the moves of a race that players say aloud. Decision models
// subtract and rank poorly, so these are worked out here.

type Fact = string | false | null | undefined;

/** One move of a race, as `miniRaceFacts()` compares it with the others. */
export interface MiniRaceMove {
  /** How far along its path the moving piece is. Higher is further ahead. */
  step?: number;
  /** True when it brings a waiting piece onto the board. */
  enters?: boolean;
  /** The count it plays, where dice are played one by one. */
  by?: number;
  /** The two dice it spends together. */
  both?: readonly number[];
}

/** Joins facts into one, leaving out any that don't fit. */
export function factLine(facts: readonly Fact[], most = 100): string {
  let out = '';
  for (const f of facts) {
    if (!f) continue;
    const next = out ? `${out}, ${f}` : f;
    if (next.length <= most) out = next;
  }
  return out;
}

/** At most five facts, the most a move holds. Those past the fourth share a line. */
export function fitFacts(facts: readonly Fact[]): string[] {
  const all = [...new Set(facts.filter((f): f is string => !!f))];
  return all.length <= 5 ? all : [...all.slice(0, 4), factLine(all.slice(4))];
}

/**
 * For each move of a race, what voice control should read beside the game's
 * own facts: how far it goes when counts differ, and where its piece stands
 * among those on the board. `one` names a piece and `face` a count.
 * `miniRace()` adds these itself.
 */
export function miniRaceFacts(
  moves: readonly MiniRaceMove[],
  { one = 'piece', face = String }: { one?: string; face?(by: number): string } = {},
): string[][] {
  const steps = [
    ...new Set(moves.flatMap((m) => (m.step === undefined || m.enters ? [] : [m.step]))),
  ].sort((a, b) => b - a);
  const counts = new Set(moves.flatMap((m) => (m.by === undefined ? [] : [m.by])));
  const rank = (m: MiniRaceMove) => {
    if (m.enters) return `brings a new ${one} into play`;
    if (m.step === undefined || steps.length < 2) return '';
    const k = steps.indexOf(m.step);
    if (k === 0) return `your leading ${one}, the front one`;
    if (k === steps.length - 1) return `your rearmost ${one}, the back one`;
    return steps.length === 3 ? `your middle ${one}` : `one of your middle ${one}s`;
  };
  const far = (m: MiniRaceMove) => {
    if (m.by === undefined || counts.size < 2) return '';
    if (m.enters) return `uses the ${face(m.by)}`;
    const mine = moves.flatMap((x) =>
      x.by !== undefined && !x.enters && x.step === m.step ? [x.by] : [],
    );
    const [hi, lo] = [Math.max(...mine), Math.min(...mine)];
    const named = face(m.by);
    return factLine([
      named === String(m.by) ? `moves ${m.by} forward` : `uses ${named}`,
      m.both && `both dice, the total of ${m.both.join(' and ')}`,
      hi > lo && (m.by === hi ? 'as far as it can go' : m.by === lo && 'its shortest move'),
    ]);
  };
  return moves.map((m) => [far(m), rank(m)].filter(Boolean));
}
