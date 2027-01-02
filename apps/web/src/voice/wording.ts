// How choices read in the pill and to the model.
import type { MiniAction, MiniFrame } from 'zolvery/runtime';
import { joinOnce, placeName, placesIn, spread } from 'zolvery/voice';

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
  if (a.answer) {
    const s = a.answer;
    if (s.hint) return s.hint;
    if (s.kind === 'number') return 'Say a number';
    if (s.kind === 'span') return 'Say a range, like “20 to 50”';
    if (s.kind === 'letter') return 'Say a letter';
    return s.kind === 'custom' ? a.label : 'Say your answer';
  }
  if (a.kind === 'range') return `Say a number from ${a.min} to ${a.max}`;
  const digits = a.keys?.every((k) => /^\d$/.test(k));
  const what = digits ? 'digit' : a.keys?.every((k) => k.length === 1) ? 'letter' : 'word';
  if (a.min === a.max) return `Say ${a.max} ${what}${a.max === 1 ? '' : 's'}`;
  return `Say ${a.min} to ${a.max} ${what}s`;
}

/** The status of a moment as sentences, each once. */
export const statusLine = (status: string) => joinOnce(status.split(' · '));

const TOOL =
  /^(get a hint|take a hint|show a hint|reveal|check|undo|clear|start over|reset|resign|offer a draw|give up)\b/i;

/** The shape of a label without its numbers, such as "put # in row # column #". */
const shapeOf = (label: string) =>
  label
    .toLowerCase()
    .replace(/\d+/g, '#')
    .replace(/[^\p{L}# ]+/gu, ' ')
    .trim();
const numbersOf = (label: string) => label.match(/\d+/g) ?? [];

/** Up to `n` labels of one shape that differ in as many numbers as they can. */
function varied<T extends { label: string }>(list: readonly T[], n: number): T[] {
  if (list.length <= n) return [...list];
  const out: T[] = [];
  const used = new Set<string>();
  const fresh = (c: T) => numbersOf(c.label).filter((d, i) => !used.has(`${i}:${d}`)).length;
  const from = spread(list, Math.min(list.length, 60));
  for (let k = 0; k < n; k++) {
    // Start a little way in, so examples don't all sit in the first corner.
    const start = Math.floor(((k + 0.4) / n) * from.length);
    let best: T | undefined;
    for (let j = 0; j < from.length; j++) {
      const c = from[(start + j) % from.length];
      if (out.includes(c)) continue;
      if (!best || fresh(c) > fresh(best)) best = c;
      if (fresh(best) === numbersOf(best.label).length) break;
    }
    if (!best) break;
    out.push(best);
    for (const [i, d] of numbersOf(best.label).entries()) used.add(`${i}:${d}`);
  }
  return out.sort((a, b) => list.indexOf(a) - list.indexOf(b));
}

/** An example of picking places on a grid, such as "Row 2, column 3 to row 2, column 6". */
export function placeExample(labels: readonly string[], count: number): string | null {
  const at = labels.map((l) => placesIn(l).places[0]);
  if (count < 2 || count > 3 || at.length < 8 || at.some((p) => !p)) return null;
  const a = at[Math.floor(at.length / 5)];
  const line = at.filter((p) => p.row === a.row && p.col > a.col);
  const more = line.length >= count - 1 ? line : at.filter((p) => p !== a);
  const picked = [a];
  for (let k = 1; k < count; k++) picked.push(more[Math.min(more.length - count + k, k * 3 - 1)]);
  return cap(picked.map(placeName).join(count === 2 ? ' to ' : ', '));
}

/** A few choices that show the range of what can be said, one of each kind first. */
export function sample<T extends { label: string; icon: string }>(list: readonly T[], most = 6) {
  if (list.length <= most + 1) return [...list];
  // A handful of repeated shapes, such as "put a circle in row #, column #", each get a turn.
  const shapes = new Set(list.map((c) => shapeOf(c.label)));
  const shaped = shapes.size <= 8 && list.some((c) => /\d/.test(c.label));
  const kind = (c: T) =>
    shaped ? shapeOf(c.label) : `${c.icon}:${c.label.split(' ')[0].toLowerCase()}`;
  const groups = new Map<string, T[]>();
  for (const c of list) groups.set(kind(c), [...(groups.get(kind(c)) ?? []), c]);
  const tool = (g: T[]) => g.length === 1 && (TOOL.test(g[0].label) || g[0].icon === 'undo');
  const all = [...groups.values()];
  const tools = all.filter(tool);
  const main = all.filter((g) => !tool(g));
  // Ordinary moves lead, and tools keep a little room.
  const room = main.length
    ? Math.max(most - Math.min(tools.length, Math.max(2, Math.floor(most / 3))), 1)
    : 0;
  const share = new Map<T[], number>(main.slice(0, room).map((g) => [g, 1]));
  // Larger groups get more of what is left.
  const weight = (g: T[]) => Math.sqrt(g.length) / (share.get(g)! + 0.5);
  for (let left = room - share.size; left > 0; left--) {
    const open = [...share.keys()].filter((g) => share.get(g)! < g.length);
    if (!open.length) break;
    const g = open.reduce((a, b) => (weight(b) > weight(a) ? b : a));
    share.set(g, share.get(g)! + 1);
  }
  const out: T[] = [];
  const extra: T[] = [];
  for (const [g, n] of share) {
    const same = g.every((c) => shapeOf(c.label) === shapeOf(g[0].label));
    const [first, ...rest] = same && numbersOf(g[0].label).length ? varied(g, n) : spread(g, n);
    out.push(first);
    extra.push(...rest);
  }
  const rank = (g: T[]) =>
    /hint|reveal/i.test(g[0].label) ? 0 : /^(check|undo)/i.test(g[0].label) ? 1 : 2;
  out.push(
    ...tools
      .slice()
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, most - out.length - extra.length)
      .map((g) => g[0]),
  );
  return [...out, ...extra];
}
