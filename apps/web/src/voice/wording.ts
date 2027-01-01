// How choices read in the pill and to the model.
import type { MiniAction, MiniFrame } from 'zolvery/runtime';
import { joinOnce } from 'zolvery/voice';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Words that lose their capital mid-sentence. Names such as "Florida" and lone letters keep it. */
const PLAIN =
  /^(The|A(?= \p{L})|An|Your|My|Their|This|That|Ace|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Jack|Queen|King|Die|Dice|Row|Column|Card|Tile|Stone|Piece|Left|Right|Top|Bottom|Middle|First|Second|Third|Last)\b/u;
export const inLine = (t: string) => (PLAIN.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t);

/** A numbered thing's name without the comma, so "10, the King" reads "10 (King)" in a list. */
export const thingName = (t: string) => t.replace(/^(\d{1,3}), (?:the |an? )?([^,]+)$/i, '$1 ($2)');

/** The label of one number in a range, such as "Stake 20". */
export function rangeLabel(a: MiniAction, n: number, frame?: MiniFrame) {
  const span = `${a.min}–${a.max}`;
  if (a.label.includes(span)) return cap(a.label.replace(span, `${n}`));
  const p = frame?.shown?.parts[a.of ?? -1];
  const form = p?.kind === 'choices' ? p.range?.label : undefined;
  if (form?.includes('{n}') && /\p{L}/u.test(form) && !form.replace('{n}', '').includes('{'))
    return cap(form.replace('{n}', `${n}`));
  const what = a.label
    .replace(new RegExp(`[,:]?\\s*(from |between )?${a.min}\\s*(to|and|-|–)\\s*${a.max}\\b.*$`), '')
    .replace(/[.:]$/, '');
  return what && /\p{L}/u.test(what) ? `${cap(what)}: ${n}` : `Choose ${n}`;
}

/** What to say for an action waiting for input. */
export function inputHint(a: MiniAction): string {
  if (a.kind === 'range') return `Say a number from ${a.min} to ${a.max}`;
  const digits = a.keys?.every((k) => /^\d$/.test(k));
  const what = digits ? 'digit' : a.keys?.every((k) => k.length === 1) ? 'letter' : 'word';
  if (a.min === a.max) return `Say ${a.max} ${what}${a.max === 1 ? '' : 's'}`;
  return `Say ${a.min} to ${a.max} ${what}s`;
}

/** The status of a moment as sentences, each once. */
export const statusLine = (status: string) => joinOnce(status.split(' · '));

/** A few choices that show the range of what can be said, one of each kind first. */
export function sample<T extends { label: string; icon: string }>(list: readonly T[], most = 6) {
  const kind = (c: T) => `${c.icon}:${c.label.split(' ')[0].toLowerCase()}`;
  const seen = new Set<string>();
  const out = new Set<T>();
  for (const c of list) {
    if (out.size >= most) break;
    if (seen.has(kind(c))) continue;
    seen.add(kind(c));
    out.add(c);
  }
  for (const c of list) {
    if (out.size >= most) break;
    out.add(c);
  }
  return [...out];
}
