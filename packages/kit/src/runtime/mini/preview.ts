// Draws one part of a spectator's mini view for link previews, and judges
// whether a game's view reads well there.
import type { Json, Seat } from '../../api';
import type { SceneMark } from '../../play/outline';
import type { Summary } from '../../summary';
import type { Accent } from '../../ui/pieces';
import type { PieceArt } from '../../widget';
import { stateSeen } from '../ahead';
import type { Seed } from '../chance';
import { forfeit } from '../host';
import { hasTables, seatsFor, tableMinimum } from '../manifest';
import type { Manifest, Match } from '../protocol';
import { type Rules, RulesError } from '../rules';
import { deriveSeed } from '../seed';
import { artsOf, type Cell, type Face, type MiniShown, type Part, type Piece } from './check';
import { nameSeats, teller } from './describe';
import { INK, measure, Pen, seatColor } from './paint';
import { type Ctx, layPart } from './parts';
import { showMini } from './play';
import { reach } from './select';

type Of<K extends Part['kind']> = Extract<Part, { kind: K }>;
/** The kinds of part a link preview draws. */
export type PreviewKind = 'grid' | 'track' | 'scene' | 'table' | 'dice';
type Subject = Of<PreviewKind>;

/** The room a preview has for its picture, in pixels. */
export const PREVIEW_ROOM = { side: { w: 540, h: 538 }, wide: { w: 1072, h: 300 } };
/** The most players listed under a wide picture. */
const MOST_ACROSS = 4;

/** What a game has to meet for its mini view to appear in link previews. */
export const PREVIEW_FIT = {
  /** Moves played at most, and moments looked at along the way. */
  moves: 60,
  moments: 20,
  /** The share of moments with something worth showing. */
  shown: 0.7,
  /** The same for cards and dice, which are cleared between rounds. */
  dealt: 0.6,
  /** The share of moments that may be hard to read. */
  small: 0.3,
  /** The fewest face-up cards, or dice, worth showing. */
  cards: 2,
  dice: 3,
  /** The smallest cells, the smallest usual cards in a scene, and the smallest usual words, in pixels. */
  cell: 28,
  card: 80,
  text: 23,
  /** The share of a scene that may be text, and the most words anywhere, before it reads as a list. */
  wordy: 0.5,
  words: 12,
  /** The most pieces and cards a scene usually holds before it looks crowded. */
  crowd: 20,
  /** Characters of one picture's data. */
  chars: 24 * 1024,
};

/** The one part of a mini view that a link preview draws. */
export interface MiniPreview {
  part: Subject;
  seats: number;
  /** Whether it is much wider than tall, so it goes above the players. */
  wide?: true;
  /** Each seat's piece, when pieces aren't in seat colors. */
  sides?: Piece[];
  art?: Record<string, PieceArt>;
  files?: string[];
  usual?: Record<string, string>;
  accent?: Accent;
}

const cardsOf = (p: Of<'table'>): Face[] =>
  p.trick
    ? p.trick.map((t) => t.card)
    : p.piles.flatMap((q) => q.cards ?? (q.card ? [q.card] : []));
const faceUp = (p: Of<'table'>) => cardsOf(p).filter((f) => !f.back).length;
/** Whether a table holds one card for each seat, as a trick does. */
const isTrick = (p: Of<'table'>, seats: number) =>
  !!p.trick ||
  (p.look !== 'rows' &&
    seats >= 2 &&
    p.piles.length > 0 &&
    (p.piles.length === seats || p.most === seats) &&
    p.piles.every((q) => q.seat !== undefined && !q.cards?.length) &&
    new Set(p.piles.map((q) => q.seat)).size === p.piles.length);
const isStrip = (p: Of<'grid'>) => p.rows === 1 || p.cols === 1;

/** How well a part stands for the game: boards, then cards, then strips and dice. */
function rank(p: Part, seats: number): [number, number] | null {
  switch (p.kind) {
    case 'grid':
      return isStrip(p) ? [1, p.cells.length] : [3, p.cells.length];
    case 'track':
      return [3, p.cells.length];
    case 'scene':
      return [3, p.shapes.length];
    case 'table':
      // What a table has room for, so the choice holds from turn to turn.
      return [2, p.trick ? seats : Math.max(p.most, p.piles.length) * Math.max(1, p.deep)];
    case 'dice':
      return [0, p.most];
    default:
      return null;
  }
}

function subjectOf(s: MiniShown, seats: number, kind?: PreviewKind): Subject | null {
  let best: Subject | null = null;
  let top = [-1, -1, -1];
  for (const p of s.parts) {
    const r = kind && p.kind !== kind ? null : rank(p, seats);
    if (!r) continue;
    const now = [r[0], p.optional ? 0 : 1, r[1]];
    const at = now.findIndex((v, i) => v !== top[i]);
    if (at >= 0 && now[at] > top[at]) [best, top] = [p as Subject, now];
  }
  return best;
}

/** Drops the words meant for screen readers and the fields named. */
function bare<T extends object>(o: T, ...drop: string[]): T {
  const out: any = {};
  for (const [k, v] of Object.entries(o))
    if (k !== 'a11y' && v !== undefined && !drop.includes(k)) out[k] = v;
  return out;
}
const piece = (p: Piece) => bare(p);
const face = (f: Face) => bare(f);
// A playing card says enough by itself.
const dealt = (f: Face) => (f.card ? bare(f, 'dim', 'sub') : bare(f, 'dim'));
const cell = (c: Cell | null): Cell | null =>
  c && {
    ...bare(c, 'label'),
    ...(c.piece ? { piece: piece(c.piece) } : {}),
    ...(c.card ? { card: face(c.card) } : {}),
  };

/** The part without what only matters while playing. */
function calm(p: Subject, seats: number): Subject {
  const base = bare(p, 'optional', 'panel', 'directions', 'marks', 'label', 'linkA11y');
  switch (p.kind) {
    case 'grid':
      return { ...(base as Of<'grid'>), cells: p.cells.map(cell) };
    case 'track':
      // A preview keeps the way the board faces in the game.
      return { ...(base as Of<'track'>), cells: p.cells.map(cell), upright: true, marks: false };
    case 'scene':
      return {
        ...(base as Of<'scene'>),
        spots: [],
        shapes: p.shapes.map((s) =>
          'piece' in s
            ? { ...s, piece: piece(s.piece) }
            : 'card' in s
              ? { ...s, card: face(s.card) }
              : s,
        ),
      };
    case 'table': {
      const t = base as Of<'table'>;
      delete t.center;
      const piles = p.piles.map((q) => ({
        ...bare(q, 'label', 'value', 'count', 'dim'),
        ...(q.card ? { card: dealt(q.card) } : {}),
        ...(q.cards ? { cards: q.cards.map(dealt) } : {}),
      }));
      if (p.trick)
        return {
          ...t,
          piles: [],
          most: seats,
          deep: 0,
          trick: p.trick.map((x) => ({ seat: x.seat, card: dealt(x.card) })),
        };
      if (isTrick(p, seats)) {
        // One card for each seat sits around the table as a trick does.
        const won = piles.filter((q) => q.won);
        return {
          ...t,
          look: 'row',
          piles: [],
          most: seats,
          deep: 0,
          trick: piles.flatMap((q) => (q.card ? [{ seat: q.seat!, card: q.card }] : [])),
          ...(won.length === 1 ? { winner: won[0].seat } : {}),
        };
      }
      // Empty places say nothing here, except where each seat keeps one.
      const kept = piles.filter((q) => q.card || q.cards?.length || q.seat !== undefined);
      return {
        ...t,
        piles: kept,
        most: kept.length,
        deep: Math.max(0, ...kept.map((q) => q.cards?.length ?? 0)),
      };
    }
    case 'dice': {
      const d = bare(base as Of<'dice'>, 'stale', 'total');
      return { ...d, most: p.dice.length, kept: [], dim: [] };
    }
  }
}

/** Width over height of a board. Cards and dice arrange themselves. */
function aspect(p: Subject): number | null {
  if (p.kind === 'grid') return (p.cols * (p.wide ?? 1)) / p.rows;
  if (p.kind === 'track' || p.kind === 'scene') return p.width / p.height;
  return null;
}

const filled = (c: Cell | null) =>
  !!c && !c.off && !!(c.piece || c.card || c.text || c.art || c.tint !== undefined);

const pale = (c: unknown) => c === undefined || c === 'soft' || c === 'paper' || c === 'faint';
/** Whether a shape is only a pale place waiting to be filled. */
const blank = (s: Of<'scene'>['shapes'][number]) =>
  'shape' in s && 'rect' in s.shape && pale(s.fill) && pale(s.line);

/** Whether enough shows at this moment. An empty board still reads as the game. */
function visible(p: Subject, seats: number) {
  if (p.kind === 'table') return faceUp(p) > 0;
  if (p.kind === 'dice') return p.dice.length > 0;
  if (p.kind === 'scene') return worth(p, seats);
  return true;
}

/** Whether there is enough to be worth a picture. */
function worth(p: Subject, seats: number) {
  switch (p.kind) {
    case 'table':
      // A trick shows everyone's place, so its first card is enough.
      return faceUp(p) >= (isTrick(p, seats) ? 1 : PREVIEW_FIT.cards);
    case 'dice':
      return p.dice.length >= PREVIEW_FIT.dice;
    case 'grid':
      return !isStrip(p) && p.cells.some(filled);
    case 'track':
      return p.cells.some(filled) || !!p.drawn?.some((d) => d != null);
    case 'scene': {
      const cards = p.shapes.flatMap((s) => ('card' in s ? [s.card] : []));
      const others = p.shapes.filter((s) => 'piece' in s || 'art' in s).length;
      if (cards.length && !others) return cards.filter((f) => !f.back).length >= PREVIEW_FIT.cards;
      return p.shapes.length >= 4 && !p.shapes.every(blank);
    }
  }
}

/** Whether a piece wears its seat's color, which the players' marks already show. */
const seated = (p: Piece, seat: Seat) =>
  p.seat === seat && (p.artTone === undefined || p.artTone === seat);

/**
 * What a link preview draws of a spectator's view, or null when there is
 * nothing to draw. `filtered` says whether the game hides state per seat,
 * and `kind` keeps to the kind of part the game's trial chose.
 */
export function miniPreview(
  s: MiniShown | null,
  seats: number,
  filtered: boolean,
  kind?: PreviewKind,
): MiniPreview | null {
  if (!s || s.voiceOnly || s.setup?.preview === false) return null;
  // Without a view of its own, only the screen hides what this view calls private.
  if (s.private && !filtered) return null;
  const found = subjectOf(s, seats, kind);
  if (!found || !visible(found, seats)) return null;
  const part = calm(found, seats);
  const out: MiniPreview = { part, seats };
  const a = aspect(part);
  if (a !== null && a >= 2 && seats <= MOST_ACROSS) out.wide = true;
  if (a !== null && s.sides.length === seats && s.sides.some((p, i) => !seated(p, i)))
    out.sides = s.sides.map(piece);
  const setup = s.setup;
  if (setup) {
    const used = [...artsOf([part, out.sides])];
    const art = used.filter((n) => Object.hasOwn(setup.art, n));
    if (art.length) out.art = Object.fromEntries(art.map((n) => [n, setup.art[n]]));
    const files = used.filter((n) => setup.files?.includes(n));
    if (files.length) out.files = files;
    const usual = files.filter((n) => setup.usual && Object.hasOwn(setup.usual, n));
    if (usual.length) out.usual = Object.fromEntries(usual.map((n) => [n, setup.usual![n]]));
    if (setup.accent) out.accent = setup.accent;
  }
  return JSON.stringify(out).length <= PREVIEW_FIT.chars ? out : null;
}

/** What a link preview takes from a game: its summary, and a part of its mini view. */
export interface Previewed {
  summary: Summary | null;
  view: MiniPreview | null;
}

/** Asks for both at once. A game with only a mini view lends its scores. */
export async function previewOf(
  rules: Rules,
  match: Match,
  view: Json,
  filtered: boolean,
  kind: PreviewKind,
): Promise<Previewed> {
  const { summary, shown } = (await rules.preview?.(match, view)) ?? {
    summary: (await rules.summarize?.(match, view)) ?? null,
    shown: null,
  };
  const lent =
    !rules.summarize && shown?.scores
      ? { scores: shown.scores, ...(shown.unit ? { unit: shown.unit } : {}) }
      : null;
  let drawn: MiniPreview | null = null;
  try {
    drawn = miniPreview(shown, match.seats.length, filtered, kind);
    if (drawn && !layPreview(drawn)) drawn = null;
  } catch {
    // The summary's own board stands in.
    drawn = null;
  }
  return { summary: summary ?? lent, view: drawn };
}

/** A laid out preview: marks in a box `w` by `h` points, to be drawn `k` pixels to the point. */
export interface PreviewLayout {
  marks: SceneMark[];
  w: number;
  h: number;
  k: number;
}

/** The box around everything drawn. */
function bounds(marks: readonly SceneMark[]) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number, w = 0, h = 0) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x + w);
    y1 = Math.max(y1, y + h);
  };
  for (const m of marks) {
    if (m.box) add(m.box[0], m.box[1], m.box[2], m.box[3]);
    else if (m.disc)
      add(m.disc[0] - m.disc[2], m.disc[1] - m.disc[2], m.disc[2] * 2, m.disc[2] * 2);
    else if (m.text) {
      const t = m.text;
      const w = Math.min(t.width ?? Infinity, measure(t.text, t.size, t.face));
      const x = t.align === 'left' ? t.x : t.align === 'right' ? t.x - w : t.x - w / 2;
      add(x, t.y - t.size / 2, w, t.size);
    } else
      for (const p of m.paths)
        for (let i = 0; i + 1 < p.length; i += 2) {
          const e = m.line ? m.width / 2 : 0;
          add(p[i] - e, p[i + 1] - e, e * 2, e * 2);
        }
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

function moved(m: SceneMark, dx: number, dy: number, names: readonly string[]): SceneMark {
  const out: SceneMark = { ...m };
  if (m.box) out.box = [m.box[0] + dx, m.box[1] + dy, m.box[2], m.box[3], m.box[4]];
  if (m.disc) out.disc = [m.disc[0] + dx, m.disc[1] + dy, m.disc[2]];
  if (m.paths.length) out.paths = m.paths.map((p) => p.map((v, i) => v + (i % 2 ? dy : dx)));
  if (m.text)
    out.text = {
      ...m.text,
      x: m.text.x + dx,
      y: m.text.y + dy,
      text: m.text.text.includes('{') ? nameSeats(m.text.text, -1, names, false) : m.text.text,
    };
  return out;
}

const penOf = (v: MiniPreview) => {
  const pen = new Pen(v.art ?? {}, v.accent, v.files ?? [], v.usual ?? {});
  pen.scaled = true;
  return pen;
};

function draw(v: MiniPreview, w: number, h: number, names: readonly string[]) {
  const pen = penOf(v);
  const shown: MiniShown = { parts: [v.part], taps: [], picks: [], sides: [], private: false };
  const tell = teller(shown, {}, -1, names);
  const c: Ctx = {
    pen,
    shown,
    held: {},
    reach: reach(shown, {}),
    areas: [],
    me: 0,
    seats: v.seats,
    watch: false,
    acting: false,
    alone: true,
    accent: v.accent,
    name: tell.name,
    tell,
    // The same plain disc that leads the preview's headline.
    who: (seat, x, y, d) => pen.disc(x, y, d * 0.38, seatColor(seat), INK, d * 0.12),
    tight: () => {},
    width: w,
  };
  const l = layPart(c, v.part, 0);
  l.draw({ x: 0, y: 0, w, h });
  return pen.marks;
}

/** Pixels to the point: the usual scale, and how far a small picture may grow. */
const SCALE = { usual: 1.8, most: 2.6 };
const EDGE = 3;

/** Lays out a preview to fill a box of `room` pixels. */
export function layPreview(
  v: MiniPreview,
  room: { w: number; h: number } = v.wide ? PREVIEW_ROOM.wide : PREVIEW_ROOM.side,
  names: readonly string[] = [],
): PreviewLayout | null {
  const called = Array.from({ length: v.seats }, (_, i) => names[i] ?? `Player ${i + 1}`);
  const [rw, rh] = [room.w / SCALE.usual, room.h / SCALE.usual];
  const marks = draw(v, rw, rh, called);
  let b = bounds(marks);
  if (!b) return null;
  if (v.part.kind === 'scene') {
    // A scene is cut off at its own edges, as it is in play.
    const s = Math.min(rw / v.part.width, rh / v.part.height);
    const [w, h] = [v.part.width * s, v.part.height * s];
    b = { x: (rw - w) / 2, y: (rh - h) / 2, w, h };
  }
  const edge = v.part.kind === 'scene' ? 0 : EDGE;
  const w = b.w + edge * 2;
  const h = b.h + edge * 2;
  const k = Math.min(SCALE.most, room.w / w, room.h / h);
  return { marks: marks.map((m) => moved(m, edge - b.x, edge - b.y, called)), w, h, k };
}

/** The marks of one seat's piece, in a square `side` across. */
export function previewSide(v: MiniPreview, seat: Seat, side: number): SceneMark[] {
  const p = v.sides?.[seat];
  if (!p) return [];
  const pen = penOf(v);
  pen.piece(p, side / 2, side / 2, side, 1, true);
  return pen.marks;
}

const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1];

/** Why a laid out preview is hard to read, if it is. */
function unclear(v: MiniPreview, l: PreviewLayout): string | null {
  const F = PREVIEW_FIT;
  const p = v.part;
  const [w, h] = [l.w * l.k, l.h * l.k];
  const texts = l.marks.flatMap((m) => (m.text ? [m.text] : []));
  // Short numbers and badges can be small. Words can't.
  const words = texts.filter((t) => /\p{L}{3}/u.test(t.text)).map((t) => t.size * l.k);
  if (words.length > F.words || (p.kind === 'scene' && texts.length / l.marks.length > F.wordy))
    return 'Mostly text';
  let tiny = words.length >= 4 && middle(words) < F.text;
  if (p.kind === 'grid') tiny ||= Math.min(w / p.cols, h / p.rows) < F.cell;
  if (p.kind === 'scene') {
    const cards = p.shapes.flatMap((s) =>
      'card' in s ? [(Math.min(s.r[2], s.r[3]) * w) / p.width] : [],
    );
    tiny ||= cards.length > 0 && middle(cards) < F.card;
  }
  return tiny ? 'Drawn too small to read' : null;
}

export interface PreviewTrial {
  /** Whether the game's mini view suits link previews. */
  preview: boolean;
  /** The kind of part its previews draw. */
  kind?: PreviewKind;
  /** Why not, when it doesn't. */
  why?: string;
  /** Moments looked at. */
  moments: number;
  /** Why a spectator's view failed, when one did. */
  failed?: string;
}

export interface PreviewMoment {
  match: Match;
  summary: Summary | null;
  shown: MiniShown;
  preview: MiniPreview | null;
}

/**
 * Plays a match between computers and judges whether spectators' mini view
 * suits link previews. `each` hears every moment looked at.
 */
export async function tryPreview(
  rules: Rules,
  m: Manifest,
  o: {
    seed?: Seed;
    day?: string;
    moves?: number;
    stop?: () => boolean;
    each?: (at: PreviewMoment) => void;
  } = {},
): Promise<PreviewTrial> {
  const out: PreviewTrial = { preview: false, moments: 0 };
  const off = (why: string): PreviewTrial => ({ ...out, why });
  if (!rules.preview || m.realtime || !hasTables(m) || !m.hasBot) return off('No table to preview');
  const F = PREVIEW_FIT;
  const seats = seatsFor(m, Math.max(tableMinimum(m), Math.min(4, m.seats.max)));
  let match = await rules.call('start', {
    seed: o.seed ?? (await deriveSeed('zolvery-test', 'preview')),
    day: o.day ?? '2027-01-01',
    daily: false,
    seats: Array.from({ length: seats }, (_, i) => ({ name: `Player ${i + 1}`, bot: null })),
  });

  const look = async (at: Match): Promise<PreviewMoment | null> => {
    const view = await stateSeen(rules, at, null, m.hasView);
    try {
      const { summary, shown } = await rules.preview!(at, view);
      if (!shown) {
        // Asked alone, the view says why.
        await showMini(rules, m, at, 0, { setup: true, watching: true, view });
        throw new RulesError('The summary and the view cost too much together');
      }
      const seen = { match: at, summary, shown, preview: miniPreview(shown, seats, !!m.hasView) };
      o.each?.(seen);
      return seen;
    } catch (e) {
      if (!(e instanceof RulesError)) throw e;
      out.failed = e.message;
      return null;
    }
  };

  const first = await look(match);
  if (!first) return off(`The view failed: ${out.failed}`);
  if (first.shown.voiceOnly) return off('The view is for voice control alone');
  if (first.shown.setup?.preview === false) return off('The game opts out');

  const most = o.moves ?? F.moves;
  const every = Math.max(1, Math.floor(most / F.moments));
  const kinds: PreviewKind[] = ['grid', 'track', 'scene', 'table', 'dice'];
  const usual: Match[] = [];
  const early: Match[] = [];
  for (let i = 1; i <= most && !match.result && match.turn.length; i++) {
    if (i > 12 && o.stop?.()) break;
    const seat = match.turn[i % match.turn.length];
    const move = await rules.call('bot', { match, seat, strength: 'easy' });
    if (!move) break;
    const step = await rules.call('move', { match, seat, move });
    if (!step.ok) break;
    match = step.match;
    if (match.result) break;
    // Staggered, so that it doesn't land on the same point of every round.
    const now = (i + Math.floor(i / (every * 4))) % every === 0;
    if (now) usual.push(match);
    if (now || i <= 12) early.push(match);
  }
  // Only a short game needs its early moves looked at one by one.
  const seen: { shown: MiniShown; sketch: number }[] = [];
  for (const was of usual.length >= 10 ? usual : early) {
    const at = await look(was);
    if (!at) return off(`The view failed: ${out.failed}`);
    seen.push({ shown: at.shown, sketch: at.summary?.board?.cells.length ?? 0 });
  }
  out.moments = seen.length;
  const tally = new Map<PreviewKind, number>();
  for (const { shown } of seen)
    for (const k of kinds) {
      const found = subjectOf(shown, seats, k);
      if (found && worth(found, seats)) tally.set(k, (tally.get(k) ?? 0) + 1);
    }
  // A forfeit ends the match in the middle of play.
  if (!(await look(match.result ? match : forfeit(match, 0, m))))
    return off(`The view failed at the end: ${out.failed}`);
  if (!out.moments) return off('No move could be played');

  // One kind of part stands for the game, so that a keypad for bids or a
  // list for votes never takes the place of its cards.
  const enough = (n: number, k: PreviewKind) =>
    n / out.moments >= (k === 'table' || k === 'dice' ? F.dealt : F.shown);
  const little = (n: number) =>
    off(`Too little to show in ${Math.round(100 - (n / out.moments) * 100)}% of moments`);
  const sketch = Math.max(0, ...seen.map((x) => x.sketch));
  let why = '';
  for (const kind of kinds) {
    if (!enough(tally.get(kind) ?? 0, kind)) continue;
    // A sketch of the whole board says more than a few cards or dice, or than half the board.
    const half = ({ shown }: { shown: MiniShown }) => {
      const g = subjectOf(shown, seats, 'grid') as Of<'grid'> | null;
      return !!g && sketch >= g.cells.length * 2;
    };
    if (sketch && (kind === 'table' || kind === 'dice' || (kind === 'grid' && seen.some(half))))
      return off(why || 'Its sketch shows more');
    let good = 0;
    const bad: string[] = [];
    const crowd: number[] = [];
    for (const { shown } of seen) {
      const found = subjectOf(shown, seats, kind);
      const v = found && worth(found, seats) ? miniPreview(shown, seats, !!m.hasView, kind) : null;
      const l = v && layPreview(v);
      if (!v || !l) continue;
      good++;
      if (v.part.kind === 'scene') crowd.push(v.part.shapes.filter((s) => !('shape' in s)).length);
      const wrong = unclear(v, l);
      if (wrong) bad.push(wrong);
    }
    if (!enough(good, kind)) why ||= little(good).why!;
    else if (crowd.length && middle(crowd) > F.crowd) why ||= 'Too crowded';
    else if (bad.length / good > F.small) why ||= bad[0];
    else return { ...out, preview: true, kind };
  }
  return why ? off(why) : little(Math.max(0, ...tally.values()));
}
