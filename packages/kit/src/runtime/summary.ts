// A game's summary travels after its rules program and runs apart from them,
// so it sees only what spectators see and leaves the rules themselves unchanged.
import type { Json } from '../api';
import type { Sketch, SketchCell, SketchPiece, Summary, SummaryContext } from '../summary';
import { check, isInt, isNum, isObject, oneOf } from './check';
import type { Match } from './protocol';

export { createSummary } from '../summary';

export const SUMMARY_LIMITS = {
  /** Cells along each side of a sketch. */
  side: 20,
  unit: 16,
  note: 40,
  label: 2,
  stones: 24,
  /** Characters of a compiled summary. */
  program: 256 * 1024,
} as const;

const LOOKS = ['tiles', 'framed', 'checkered', 'holes'] as const;
const ACCENTS = ['sky', 'leaf', 'sand', 'rose', 'lilac', 'sea', 'clay', 'stone'] as const;
const TONES = ['light', 'dark', 'hold'] as const;
const SHAPES = ['disc', 'square', 'diamond', 'cross', 'ring'] as const;

const END = ';globalThis.__run;';
const MARK = `${END}\n/*zolvery:summary*/\n`;

/** Carries a compiled summary after a rules program. */
export const withSummary = (program: string, summary: string) =>
  `${program}${MARK.slice(END.length)}${summary}`;

const WIDGET = '/*zolvery:widget*/\n';

/** Marks a compiled summary as one that also holds a widget. */
export const markWidget = (summary: string) => WIDGET + summary;

/** Whether a rules program carries a widget. */
export const hasWidget = (program: string) => program.includes(MARK + WIDGET);

const MINI = '/*zolvery:mini*/\n';
const ONLY = '/*zolvery:only*/\n';

/** Marks a compiled summary as one that also holds a mini view, or holds nothing else. */
export const markMini = (summary: string, only = false) =>
  summary.startsWith(WIDGET)
    ? WIDGET + MINI + summary.slice(WIDGET.length)
    : MINI + (only ? ONLY : '') + summary;

/** Whether a rules program carries a mini view. */
export const hasMini = (program: string) =>
  program.includes(MARK + MINI) || program.includes(MARK + WIDGET + MINI);

/** Whether what follows a rules program is a mini view and no summary. */
export const onlyMini = (program: string) => program.includes(MARK + MINI + ONLY);

/** Splits a rules program from the summary it carries. */
export function splitSummary(program: string): { rules: string; summary: string | null } {
  const at = program.indexOf(MARK);
  if (at < 0) return { rules: program, summary: null };
  return { rules: program.slice(0, at + END.length), summary: program.slice(at + MARK.length) };
}

/** What a summary may read of a match. `view` must be the spectator's. */
export interface SummaryInput {
  view: Json;
  ctx: SummaryContext;
}

export const summaryInput = (m: Match, view: Json): SummaryInput => ({
  view,
  ctx: {
    seats: m.seats.length,
    settings: m.settings,
    turn: m.result ? [] : m.turn,
    result: m.result,
    seq: m.seq,
  },
});

export function words(v: unknown, max: number, what: string): string {
  check(typeof v === 'string', `${what} must be text`);
  const one = (v as string)
    .slice(0, max * 4)
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim();
  check([...one].length <= max, `${what} has at most ${max} characters`);
  return one;
}

const flag = (v: unknown) => (v ? true : undefined);

export function piece(p: any, seats: number): SketchPiece {
  check(isObject(p), 'A piece must be an object');
  const out: SketchPiece = {};
  if (p.seat != null) {
    check(isInt(p.seat, 0, seats - 1), 'A piece names an invalid seat');
    out.seat = p.seat;
  }
  if (p.tone != null) out.tone = oneOf(p.tone, TONES, 'light', 'tone');
  if (p.shape != null) out.shape = oneOf(p.shape, SHAPES, 'disc', 'shape');
  if (flag(p.crowned)) out.crowned = true;
  if (p.label != null) {
    const label = words(p.label, SUMMARY_LIMITS.label, 'A piece label');
    if (label) out.label = label;
  }
  if (p.stones != null) {
    check(isNum(p.stones) && p.stones >= 0, 'stones must be a count');
    out.stones = Math.min(SUMMARY_LIMITS.stones, Math.trunc(p.stones));
  }
  return out;
}

function cell(c: any, seats: number, below: number): SketchCell | null {
  if (c == null) return null;
  check(isObject(c), 'A cell must be an object or null');
  const out: SketchCell = {};
  if (c.piece != null) out.piece = piece(c.piece, seats);
  if (c.tint != null) {
    check(c.tint === 'accent' || isInt(c.tint, 0, seats - 1), 'A tint names an invalid seat');
    out.tint = c.tint;
  }
  if (flag(c.last)) out.last = true;
  if (flag(c.won)) out.won = true;
  if (flag(c.off)) out.off = true;
  if (c.span != null) {
    check(isInt(c.span, 1, Math.min(4, below)), 'span must be from 1 to 4 and fit the board');
    out.span = c.span;
  }
  return out;
}

export function sketch(s: any, seats: number): Sketch {
  const most = SUMMARY_LIMITS.side;
  check(isObject(s), 'A board must be an object');
  check(
    isInt(s.rows, 1, most) && isInt(s.cols, 1, most),
    `A board has 1 to ${most} rows and columns`,
  );
  check(
    Array.isArray(s.cells) && s.cells.length === s.rows * s.cols,
    'A board needs one cell each',
  );
  const out: Sketch = {
    rows: s.rows,
    cols: s.cols,
    cells: s.cells.map((c: any, i: number) => cell(c, seats, s.rows - Math.floor(i / s.cols))),
  };
  if (s.look != null) out.look = oneOf(s.look, LOOKS, 'tiles', 'look');
  if (s.accent != null) out.accent = oneOf(s.accent, ACCENTS, 'stone', 'accent');
  return out;
}

/** Rebuilds a summary from untrusted output. Throws when it doesn't fit. */
export function checkSummary(v: any, seats: number): Summary | null {
  if (v == null) return null;
  check(isObject(v), 'A summary must be an object or null');
  const out: Summary = {};
  if (v.scores != null) {
    check(
      Array.isArray(v.scores) && v.scores.length === seats && v.scores.every(isNum),
      'scores needs one number for each seat',
    );
    out.scores = v.scores.map((n: number) =>
      Math.abs(n) < 1e9 ? Math.round(n * 100) / 100 || 0 : n,
    );
  }
  const unit = v.unit == null ? '' : words(v.unit, SUMMARY_LIMITS.unit, 'unit');
  if (unit) out.unit = unit;
  const note = v.note == null ? '' : words(v.note, SUMMARY_LIMITS.note, 'note');
  if (note) out.note = note;
  if (v.board != null) out.board = sketch(v.board, seats);
  return out;
}
