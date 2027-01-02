// Keeps players' names out of what a model reads of answered input.
import { type MiniAnswered, nameSeats, type Observation } from 'zolvery/runtime';
import { describeChoice, distinctLabels } from 'zolvery/voice';
import { type Choice, type Moment, seatNames, toldOf } from './choices';

/** The words of results as the model may read them, with seats numbered. */
export function unnamedWords(m: Moment, list: readonly MiniAnswered[]) {
  const names = seatNames(m.frame.seats);
  const fill = (t: string, upper = false) => nameSeats(t, m.frame.me, names, upper);
  const words = list.map((r) => {
    const w = r.unnamed ?? r;
    return {
      label: w.label.includes('{') ? fill(w.label, true) : w.label,
      about: w.about?.map((t) => fill(t)),
      aliases: w.aliases?.map((t) => fill(t)),
    };
  });
  const labels = distinctLabels(words);
  return words.map((w, i) => describeChoice({ ...w, label: labels[i] }));
}

/** Hides names the player spoke inside an answer that became several choices. */
export function hideSpoken(list: Choice[], m: Moment, o: Pick<Observation, 'seats' | 'me'>) {
  const names = (o.seats ?? []).map((x) => x.name);
  for (const c of list) c.text = toldOf(m, c.text, names, o.me);
  return list;
}
