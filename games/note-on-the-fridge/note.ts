// What a note is made of and how it reads.
import { cleanText, type TextLimits, textProblem } from 'zolvery';

export const ACCENT = 'sand';
export const TILES = 30;
export const FEWEST = 3;
export const MOST = 12;
export const LONGEST_TILE = 16;
export const LONGEST_NOTE = 140;
export const ASK = 'Which note is your favorite?';
export const MARKS = [',', '.', '?', '!'] as const;
export type Mark = (typeof MARKS)[number] | '';
export const MARK_NAMES: Record<string, string> = {
  ',': 'comma',
  '.': 'period',
  '?': 'question mark',
  '!': 'exclamation mark',
};

/** One tile in a note: its index among the day's tiles and the mark after it. */
export type Piece = [tile: number, mark: Mark];

const LIMITS: TextLimits = { longest: LONGEST_NOTE, words: MOST * 3, noun: 'note' };

export const count = (n: number) => `${n} ${n === 1 ? 'tile' : 'tiles'}`;

/** Whether `v` is a list of pieces from these tiles, of any length a note may hold. */
export function isDraft(v: unknown, tiles: readonly string[]): v is Piece[] {
  return (
    Array.isArray(v) &&
    v.length <= MOST &&
    v.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        Number.isInteger(p[0]) &&
        p[0] >= 0 &&
        p[0] < tiles.length &&
        (p[1] === '' || (MARKS as readonly unknown[]).includes(p[1])),
    )
  );
}

const ends = (m: string) => m === '.' || m === '?' || m === '!';

/** Each piece as written, with capitals where sentences start. */
export function written(pieces: readonly Piece[], tiles: readonly string[]): string[] {
  let fresh = true;
  return pieces.map(([t, m]) => {
    const w = tiles[t];
    const out = (fresh ? w.charAt(0).toUpperCase() + w.slice(1) : w) + m;
    fresh = ends(m);
    return out;
  });
}

/** The finished note. It always ends a sentence. */
export function noteText(pieces: readonly Piece[], tiles: readonly string[]): string {
  if (!pieces.length) return '';
  const last = pieces[pieces.length - 1];
  const closed: Piece[] = ends(last[1]) ? [...pieces] : [...pieces.slice(0, -1), [last[0], '.']];
  return written(closed, tiles).join(' ');
}

/** Why a note can't go up, or null when it can. */
export function noteProblem(v: unknown, tiles: readonly string[]): string | null {
  if (Array.isArray(v) && v.length > MOST) return `A note holds ${MOST} tiles at most`;
  if (!isDraft(v, tiles)) return "Use only today's tiles";
  if (v.length < FEWEST) return `Use at least ${FEWEST} tiles`;
  return textProblem(noteText(v, tiles), LIMITS);
}

/** The pieces that spell `text`, or null when the tiles can't. */
export function piecesOf(text: string, tiles: readonly string[]): Piece[] | null {
  const words = cleanText(text).split(' ');
  const forms = tiles.map((t) => t.toLowerCase().split(' '));
  const failed = new Set<number>();
  const from = (at: number): Piece[] | null => {
    if (at === words.length) return [];
    if (failed.has(at)) return null;
    for (let t = 0; t < forms.length; t++) {
      const f = forms[t];
      if (at + f.length > words.length) continue;
      let mark: Mark = '';
      let fits = true;
      for (let k = 0; k < f.length && fits; k++) {
        let w = words[at + k].toLowerCase();
        const tail = w.charAt(w.length - 1);
        if (k === f.length - 1 && (MARKS as readonly string[]).includes(tail)) {
          mark = tail as Mark;
          w = w.slice(0, -1);
        }
        fits = w === f[k];
      }
      if (!fits) continue;
      const rest = from(at + f.length);
      if (rest) return [[t, mark], ...rest];
    }
    failed.add(at);
    return null;
  };
  return from(0);
}

/** A note with `piece` put in at `at`. */
export const insert = (d: readonly Piece[], piece: Piece, at = d.length): Piece[] => [
  ...d.slice(0, at),
  piece,
  ...d.slice(at),
];
export const without = (d: readonly Piece[], at: number): Piece[] => d.filter((_, i) => i !== at);
export const shift = (d: readonly Piece[], from: number, to: number): Piece[] =>
  insert(without(d, from), d[from], to);
/** Sets the mark after the last piece, or takes it off when it is already there. */
export const marked = (d: readonly Piece[], m: Mark): Piece[] =>
  d.map((p, i) => (i === d.length - 1 ? [p[0], p[1] === m ? '' : m] : p));

/** The name and key the draft is kept under, shared with the mini view. */
export const DRAFT = 'note';
export const draftKey = (prompt: string) => prompt;

/** What one line under the note says while it is written. */
export function guidance(d: readonly Piece[], tiles: readonly string[]): string {
  if (!d.length) return `Tap ${FEWEST} to ${MOST} tiles to write your note.`;
  if (d.length < FEWEST) return `${count(FEWEST - d.length)} more to go.`;
  const why = noteProblem(d, tiles);
  if (why) return `${why}.`;
  if (d.length === MOST) return 'The note is full. Tap a tile in it to make room.';
  return 'Tap a tile in the note to remove it. Drag to move it.';
}
