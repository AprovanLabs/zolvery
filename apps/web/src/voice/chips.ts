// The compact form choices take in the pill, and how much of it fits.
import { type CardLook, cardsOf, type Look, looksOf } from 'zolvery/locate';
import type { Choice, Moment } from './choices';

/** One choice as the pill draws it. */
export interface Chip {
  /** The whole of it, as spoken. */
  label: string;
  /** What is written on it. */
  text: string;
  /** Drawn as a small playing card, die, or tile. Otherwise a chip of words. */
  look?: 'card' | 'die' | 'tile';
  card?: CardLook;
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A label with cards drawn and movement written as an arrow. */
export function brief(label: string): (string | CardLook)[] {
  return cardsOf(
    label.replace(
      /(?:\bfrom )?\b(row \d+, column \d+|[a-z]\d{1,2}) to (?=(?:row \d+, column \d+|[a-z]\d{1,2})\b)/gi,
      '$1 → ',
    ),
  );
}

/** About how wide text is drawn in a chip, in pixels at 13px. */
function widthIn(text: string) {
  let n = 0;
  for (const p of brief(text)) {
    if (typeof p !== 'string') {
      n += 16 + p.rank.length * 8;
      continue;
    }
    for (const ch of p)
      n += /[ iljtf.,:;'|!]/.test(ch) ? 3.6 : /[mwMW]/.test(ch) ? 11 : /[A-Z→]/.test(ch) ? 9 : 7;
  }
  return n;
}

/** Lines `text` takes when wrapped at `wide` pixels. */
function linesIn(text: string, wide: number) {
  let lines = 1;
  let at = 0;
  const space = 3.6;
  for (const w of text.replace(/ of (?=spades|hearts|diamonds|clubs)/gi, '_of_').split(' ')) {
    const x = widthIn(w.replace('_of_', ' of '));
    if (x > wide) return 9;
    if (at && at + space + x > wide) {
      lines++;
      at = x;
    } else at += (at ? space : 0) + x;
  }
  return lines;
}

const RANK = /^(ace|two|three|four|five|six|seven|eight|nine|ten|jack|queen|king)$/i;
/** Starts a part with a capital, leaving squares such as "d3" alone. */
const start = (t: string) => (/^[a-z]\d/.test(t) ? t : cap(t));

/** Options with the words they all start with said once. */
export function spread(labels: readonly string[]): { lead?: string; parts: string[] } {
  const whole = { parts: [...labels] };
  if (labels.length < 2) return whole;
  const all = labels.map((l) => l.split(' '));
  let n = 0;
  while (all.every((w) => n < w.length - 1 && w[n].toLowerCase() === all[0][n].toLowerCase())) n++;
  const w0 = all[0];
  // A place, a card, or a journey stays in one piece.
  for (let i = 1; i < n; i++) {
    const w = w0[i].toLowerCase();
    if (
      /^(rows?|columns?)$/.test(w) ||
      (w === 'from' && /^(row|[a-z]\d)/i.test(w0[i + 1] ?? '')) ||
      (RANK.test(w) && w0[i + 1] === 'of') ||
      /^[a-z]\d{1,2}$/.test(w)
    ) {
      n = i;
      break;
    }
  }
  if (n && /^(with|and|or)$/i.test(w0[n])) n++;
  if (all.some((w) => n >= w.length)) n--;
  while (n > 0 && /^(and|or|of)$/i.test(w0[n - 1])) n--;
  if (!n) return whole;
  const lead = w0.slice(0, n).join(' ').replace(/[,:]$/, '');
  const parts = all.map((w) =>
    start(
      w
        .slice(n)
        .join(' ')
        .replace(/^(the|an?) (?=\S)/i, ''),
    ),
  );
  if (lead.length > 20) return whole;
  return { lead, parts };
}

const LEAD = 76;
/** Room a chip takes besides its text. */
const EDGE = 35;

/** Whether options fit one row, two lines each at most. */
function rowFits(parts: readonly string[], wide: number) {
  const room = wide - parts.length * EDGE - (parts.length - 1) * 4;
  if (room <= 0) return false;
  const natural = parts.map(widthIn);
  if (natural.reduce((a, b) => a + b, 0) <= room) return true;
  // Narrow chips keep their width and the rest share what is left.
  let left = room;
  let open = [...parts.keys()];
  for (;;) {
    const share = left / open.length;
    const small = open.filter((i) => natural[i] <= share);
    if (!small.length) return open.every((i) => linesIn(parts[i], share) <= 2);
    for (const i of small) left -= natural[i];
    open = open.filter((i) => !small.includes(i));
    if (!open.length) return true;
  }
}

/** How options sit on one row of a pill `wide` pixels across, or null when they can't. */
export function optionsRow(
  labels: readonly string[],
  wide: number,
): { lead?: string; parts: string[] } | null {
  // Wide pills draw options a little larger.
  const room = wide > 480 ? (wide - 60) / 1.12 : wide - 52;
  if (labels.length === 1) return rowFits(labels, room - 84) ? { parts: [...labels] } : null;
  if (rowFits(labels, room)) return { parts: [...labels] };
  const cut = spread(labels);
  return cut.lead && rowFits(cut.parts, room - LEAD) ? cut : null;
}

const looks = new WeakMap<Moment, Map<number, Look>>();
function lookAt(c: Choice): Look | undefined {
  const t = c.touch;
  if (t?.targets.length !== 1) return;
  let m = looks.get(t.m);
  if (!m) {
    m = looksOf(t.m.frame, t.m.seen);
    looks.set(t.m, m);
  }
  return m.get(t.targets[0]);
}

const says = (label: string, text: string) =>
  label.toLowerCase() === text.toLowerCase() ||
  new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s,:(])`, 'i').test(label);

/** Chips for things that can be picked. */
export function pickChips(list: readonly Choice[]): Chip[] {
  const chips = list.map((c): Chip => {
    const label = cap(c.thing ?? c.label.replace(/^Choose /, ''));
    const look = lookAt(c);
    if (look?.card) return { label, text: look.card.rank, look: 'card', card: look.card };
    if (look?.die !== undefined) return { label, text: `${look.die}`, look: 'die' };
    const face = look?.text?.trim();
    if (face && face.length <= 3 && says(label, face)) return { label, text: face, look: 'tile' };
    if (/^\d{1,3}$/.test(label)) return { label, text: label, look: 'tile' };
    const text = face && face.length < label.length && says(label, face) ? face : label;
    return { label, text: cap(text) };
  });
  const key = (c: Chip) => `${c.text}${c.card?.suit ?? ''}`;
  const alike = (l: Chip[]) => new Set(l.map(key)).size < l.length;
  // Detail after a comma goes when the start alone tells each apart.
  const heads = chips.map((c) =>
    c.look || c.text.length <= 18 ? c : { ...c, text: c.text.split(/, | \(/)[0] },
  );
  const out = alike(heads) ? chips : heads;
  return alike(out) ? out.map((c) => ({ label: c.label, text: c.label })) : out;
}

/** Whether a row of cards is long enough to overlap them like a hand. */
export const fanned = (chips: readonly Chip[]) =>
  chips.length > 10 && chips.every((c) => c.look === 'card');

/** Whether chips sit side by side on one row beside a short prompt. */
export function chipsFit(chips: readonly Chip[], wide: number) {
  if (fanned(chips)) return chips.length * 19 + 5 <= wide - 12 - 64;
  const need = chips.reduce(
    (n, c) =>
      n +
      2 +
      (c.look === 'card'
        ? 21
        : c.look === 'die'
          ? 28
          : c.look
            ? Math.max(22, 8 + c.text.length * 8)
            : 18 + widthIn(c.text)),
    0,
  );
  return need <= wide - 12 - 76;
}

/** Chips for a few of the moves that can be said. */
export const helpChips = (list: readonly Choice[]): Chip[] =>
  list.map((c) => ({ label: c.label, text: c.label }));
