// Rebuilds a mini view from untrusted output.
import { animalOf } from '../../animals';
import type { Json, Move, Scene, SceneShape, Seat } from '../../api';
import { isFigure } from '../../figures';
import {
  attachArt,
  createMini,
  MINI_INPUT,
  type Mini,
  type MiniColor,
  type MiniContext,
  type MiniIcon,
  type MiniMark,
  type MiniPaint,
  type MiniPuzzleTool,
  type MiniRoom,
  type MiniTone,
} from '../../mini';
import type { MiniCues } from '../../mini/areas';
import { cardName, isCard, type PlayingCard } from '../../play/cards';
import { type Domino, dominoName, isDomino } from '../../play/dominoes';
import { ACCENTS, PAINTS, sceneProblem } from '../../play/scene';
import type { Summarizer } from '../../summary';
import type { Accent } from '../../ui/pieces';
import type { WidgetPiece } from '../../widget';
import { check, checkMove, copy, isId, isInt, isNum, isObject, oneOf } from '../check';
import { DRAFT_LIMITS, type Draft } from '../drafts';
import type { Match } from '../protocol';
import { checkSummary, piece, summaryInput, words } from '../summary';
import { type WidgetSetup, type WidgetShown, widgetSetup } from '../widget';
import { type Answer, checkAnswers, checkResolved, freeText, type Resolved } from './answer';
import { checkCue } from './areas';

export { attachArt, createMini };

export const MINI_LIMITS = {
  /** Pictures in a game's `art/` folder. */
  files: 64,
  parts: 8,
  /** Cells along each side of a grid. */
  side: 12,
  places: 120,
  links: 240,
  cards: 40,
  piles: 24,
  /** Cards shown in one pile. */
  deep: 24,
  dice: 12,
  choices: 40,
  stats: 4,
  keys: 40,
  players: 16,
  spots: 80,
  moves: 600,
  path: 8,
  sets: 120,
  picks: 80,
  /** Entries of one menu. */
  menu: 100,
  groups: 6,
  /** Things across all groups. */
  grouped: 24,
  entry: 16,
  prompt: 140,
  brief: 40,
  /** Characters of one checked view. */
  chars: 128 * 1024,
  /** Tap areas in one picture. */
  taps: 100,
  /** The smallest tap area, in points. */
  least: 28,
  /** The same on a watch, where the crown can also step through areas. */
  watchLeast: 22,
  botMoves: 40,
  /** Automatic moves played in a row. */
  autos: 6,
  /** Characters of a draft, and of the fills undo remembers. Both travel with each tap. */
  draft: 2000,
  past: 2000,
  /** Cells of a puzzle. */
  cells: 400,
  /** Values a puzzle's `fills` spells out. */
  fills: 100,
  /** Moves a view's `news` speaks for. */
  news: 40,
} as const;

/** Wider limits for `voiceOnly` views, which are never drawn. */
export const VOICE_ONLY_LIMITS = {
  ...MINI_LIMITS,
  side: 20,
  places: 400,
  links: 480,
  spots: 300,
  choices: 200,
  moves: 1500,
  path: 64,
  sets: 400,
  menu: 400,
  /** Things a free pick offers. */
  from: 400,
  chars: 256 * 1024,
  draft: 6000,
  /** Characters of a prompt and of the view's own words. */
  prompt: 300,
} as const;

/** Targets of part `p` are numbered from `p * SPAN`. */
export const SPAN = 1000;
/** Where the numbers of a table's single cards and a track's links begin. */
export const INNER = 100;
export const EDGE = 500;
export const PER_PILE = 30;
/** The target `'menu'`, and where the numbers of added submit buttons begin. */
export const MENU = 9004;
export const SUBMIT = 9010;
/** The name of the move that changes a view's draft. No game's move can have it. */
export const DRAFTING = '~draft';
export const isDrafting = (m: Move | null | undefined) => m?.[0] === DRAFTING;

export const ROOMS: readonly MiniRoom[] = ['square', 'wide', 'tall', 'watch'];
export const MARKS: readonly MiniMark[] = [
  'spade',
  'heart',
  'club',
  'diamond',
  'star',
  'crown',
  'flag',
  'check',
  'cross',
  'dot',
  'ring',
  'up',
  'down',
  'left',
  'right',
  'plus',
  'minus',
  'lock',
  'coin',
  'flower',
];
export const ICONS: readonly MiniIcon[] = [
  'up',
  'down',
  'left',
  'right',
  'move',
  'place',
  'attack',
  'defend',
  'card',
  'draw',
  'discard',
  'roll',
  'keep',
  'score',
  'bid',
  'pass',
  'challenge',
  'yes',
  'swap',
  'build',
  'word',
  'number',
  'choose',
  'undo',
];
export const COLORS: readonly MiniColor[] = [
  'red',
  'orange',
  'yellow',
  'green',
  'teal',
  'blue',
  'purple',
  'pink',
  'brown',
  'gray',
];
export const isColor = (t: unknown): t is MiniColor => COLORS.includes(t as MiniColor);
/** The color a drawing is filled with. */
export type ArtTone = MiniTone | `#${string}`;
export const isHex = (t: unknown): t is `#${string}` =>
  typeof t === 'string' && /^#[\da-fA-F]{6}$/.test(t);
const hex = (t: string) => t.toLowerCase() as `#${string}`;
const TONES = ['light', 'dark', 'hold', 'accent', 'good', 'bad', 'quiet', ...COLORS] as const;
const ACCENT_NAMES = Object.keys(ACCENTS) as Accent[];

/** Checked words, with those of the kind of thing named already added. */
export interface Words {
  label?: string;
  /** What kind of thing it is, from the game's `things`. */
  kind?: string;
  about?: string[];
  aliases?: string[];
  icon?: MiniIcon;
  value?: number;
  caution?: string | false;
}
interface Described {
  a11y?: Words;
}

export interface Piece extends Omit<WidgetPiece, 'tone'>, Described {
  /** The tone given with `art`. */
  artTone?: ArtTone;
  tone?: WidgetPiece['tone'] | MiniColor;
  mark?: MiniMark;
}
export interface Face extends Described {
  card?: PlayingCard;
  domino?: Domino;
  label?: string;
  sub?: string;
  mark?: MiniMark;
  art?: string;
  artTone?: ArtTone;
  tone?: MiniTone;
  back?: true;
  dim?: true;
  on?: true;
}
export interface Cell extends Described {
  piece?: Piece;
  card?: Face;
  tint?: MiniTone;
  last?: true;
  won?: true;
  off?: true;
  alert?: true;
  span?: number;
  label?: string;
  text?: string;
  note?: string;
  faint?: true;
  art?: string;
  artTone?: ArtTone;
  count?: number;
  bare?: true;
}
export interface Stat extends Described {
  label?: string;
  value?: string;
  n?: number;
  of?: number;
  look: 'number' | 'pips' | 'meter' | 'prize';
  pips?: (MiniTone | null)[];
  tone?: MiniTone;
  mark?: MiniMark;
  art?: string;
  artTone?: ArtTone;
}
export interface Pile extends Described {
  card?: Face | null;
  cards?: Face[];
  fan?: true;
  count?: number;
  label?: string;
  value?: string;
  seat?: Seat;
  won?: true;
  dim?: true;
}
export interface Choice extends Described {
  id: string;
  label: string;
  value?: string;
  sub?: string;
  mark?: MiniMark;
  art?: string;
  artTone?: ArtTone;
  seat?: Seat;
  main?: true;
  on?: true;
  off?: true;
}
export interface Key extends Described {
  key: string;
  sub?: string;
  tone?: MiniTone;
  off?: true;
}
export interface Player extends Described {
  seat: Seat;
  tag?: string;
  out?: true;
  on?: true;
}
export interface Spot extends Described {
  r: [number, number, number, number];
  label: string;
  round?: true;
  /** The index of the card shape under it. */
  card?: number;
}
export type Shape =
  | { shape: SceneShape; fill?: MiniPaint; line?: MiniPaint }
  | { piece: Piece; at: [number, number]; size: number }
  | { art: string; artTone?: ArtTone; at: [number, number]; size: number; dim?: true }
  | { card: Face; r: [number, number, number, number] };

/** Input opened by taps. */
export interface Later {
  after?: number[];
  via?: string;
  ask?: string;
}
export interface Range extends Described, Later {
  min: number;
  max: number;
  step: number;
  start: number;
  label: string;
  move: Move;
  news?: string;
}
export interface GroupItem extends Described {
  label: string;
  value: Json;
  fixed?: true;
}
export interface Grouping extends Described {
  label?: string;
  size: number;
}

export type Body =
  | {
      kind: 'grid';
      rows: number;
      cols: number;
      look: 'tiles' | 'framed' | 'checkered' | 'holes';
      accent?: Accent;
      cells: (Cell | null)[];
      flip?: true;
      regions?: number[];
      clues?: { top?: string[]; left?: string[]; bottom?: string[]; right?: string[] };
      marks?: true;
      wide?: number;
    }
  | {
      kind: 'track';
      width: number;
      height: number;
      at: [number, number][];
      bends: [number, number][];
      cells: (Cell | null)[];
      links: [number, number][];
      drawn?: (MiniTone | null)[];
      linkA11y?: (Words | null)[];
      look: 'tiles' | 'dots' | 'none';
      flip?: true;
      upright?: true;
      accent?: Accent;
      marks: boolean;
    }
  | { kind: 'hand'; cards: Face[]; most: number; look: 'cards' | 'tiles' }
  | {
      kind: 'table';
      piles: Pile[];
      trick?: { seat: Seat; card: Face }[];
      winner?: Seat;
      center?: Stat;
      look: 'row' | 'rows' | 'spread';
      most: number;
      deep: number;
    }
  | {
      kind: 'dice';
      dice: number[];
      look: 'pips' | 'lots' | 'sticks' | 'numbers';
      most: number;
      kept: number[];
      dim: number[];
      total?: number;
      seat?: Seat;
      stale?: true;
    }
  | {
      kind: 'choices';
      items: Choice[];
      tool?: true;
      range?: Range;
      look?: 'buttons' | 'chips' | 'list';
      cols?: number;
      most: number;
    }
  | { kind: 'stats'; items: Stat[] }
  | {
      kind: 'keys';
      keys: Key[];
      layout: 'rack' | 'letters' | 'digits' | 'pad';
      cols?: number;
      bare?: true;
      shown?: string;
    }
  | { kind: 'roster'; players: Player[]; most: number; strip?: true }
  | {
      kind: 'scene';
      width: number;
      height: number;
      accent: Accent;
      label?: string;
      shapes: Shape[];
      spots: Spot[];
    }
  | {
      kind: 'groups';
      groups: Grouping[];
      /** Every group's things, one group after another. */
      items: GroupItem[];
      ordered?: true;
      move?: Move;
      /** Keeps each swap in the draft. */
      draft?: Move;
      label: string;
      change?: true;
      does?: Words;
    };

export type Part = Body &
  Described & { id: string; optional?: true; panel?: true; directions?: false };

export interface Tap extends Described {
  path: number[];
  move?: Move;
  open?: true;
  label?: string;
  mark?: MiniMark;
  art?: string;
  artTone?: ArtTone;
  ask?: string;
  /** Words after each tap, in place of `ask`. */
  asks?: string[];
  tool?: string;
  unmarked?: true;
  news?: string;
  quick?: true;
  confirm?: true;
  /** Opens the input that waits after this path. */
  into?: true;
}
export interface PickSet extends Described {
  set: number[];
  label?: string;
  move?: Move;
}
export interface Pick extends Described, Later {
  from: number[];
  min: number;
  max: number;
  sets?: PickSet[];
  suggest?: PickSet[];
  submit: number;
  label?: string;
  move?: Move;
  values?: Json[];
  alike?: number[][];
  start: number[];
  news?: string;
}
export interface Enter extends Described {
  part: number;
  length: number;
  min: number;
  once: boolean;
  as: 'text' | 'lower' | 'upper' | 'number' | 'indexes';
  move: Move;
  submit?: number;
  label: string | string[];
  auto?: true;
  news?: string;
}

/** What a mini view keeps the same through every match. */
export interface MiniSetup extends WidgetSetup {
  players?: number;
  accent?: Accent;
  lines?: number;
  voiceOnly?: true;
  /** False when the game keeps its view out of link previews. */
  preview?: false;
  /** Names of the pictures in the game's `art/` folder. */
  files?: string[];
  /** The usual color of pictures that name one. */
  usual?: Record<string, string>;
}

/** A checked `sheetPuzzle`, whose Undo comes from the fills made so far. */
export interface Puzzle {
  cells: number[];
  hints: number;
  /** What follows the cell in a fill for each value. */
  fills?: Json[][];
  /** What the last check found. */
  news: string;
  /** The Undo control, without its move. */
  undo?: Tap;
}

/** A checked mini view. Targets are numbers. */
export interface MiniShown extends Described {
  prompt?: string;
  /** The prompt in fewer words, drawn on a watch. */
  brief?: string;
  parts: Part[];
  taps: Tap[];
  picks: Pick[];
  enter?: Enter;
  auto?: Move;
  /** How the automatic move is offered when it has to wait for a tap. */
  offer?: Described & { label?: string; to?: number };
  scores?: number[];
  unit?: string;
  score?: string;
  sides: Piece[];
  private: boolean;
  puzzle?: Puzzle;
  /** The draft this view shows and changes. */
  draft?: Omit<Draft, 'value'>;
  /** What moves that led here did. Present, even empty, on views that tell such news. */
  news?: { move: Move; says: string }[];
  /** Present on a view that only voice control reads. */
  voiceOnly?: true;
  answers?: Answer[];
  /** Why some answers were left out. */
  withheld?: string;
  cues?: MiniCues;
  /** What an answer asked for with the view became. */
  answered?: Resolved;
  /** Set for a daily match, with the hints used so far when the state counts them. */
  daily?: { hints?: number };
  setup?: MiniSetup;
}

export function miniInput(
  m: Match,
  view: Json,
  me: Seat,
  room: MiniRoom,
  setup: boolean,
  watching = false,
  draft?: Draft,
) {
  const { ctx } = summaryInput(m, view);
  const myTurn = !watching && !m.result && m.turn.includes(me);
  return {
    view,
    ctx: { ...ctx, me, myTurn, room, watching, daily: !!m.daily } satisfies MiniContext,
    ask: 'mini',
    art: setup,
    ...(draft && !watching ? { draft } : {}),
  };
}

// Fields

const say = (v: unknown, max: number, what: string): string | undefined => {
  if (v == null) return undefined;
  const t = typeof v === 'number' && isNum(v) ? String(Math.round(v * 100) / 100) : v;
  return words(t, max, what) || undefined;
};
const need = (v: unknown, max: number, what: string) => {
  const t = say(v, max, what);
  check(t, `${what} is missing`);
  return t;
};
const list = (v: unknown, max: number, what: string): any[] => {
  if (v == null) return [];
  check(Array.isArray(v) && v.length <= max, `${what} is a list of at most ${max}`);
  return v;
};
const int = (v: unknown, lo: number, hi: number, what: string): number => {
  check(isInt(v, lo, hi), `${what} must be a whole number from ${lo} to ${hi}`);
  return v;
};
const num = (v: unknown, what: string, most = 1e9): number => {
  check(isNum(v) && Math.abs(v) <= most, `${what} must be a number`);
  return v;
};
const obj = (v: unknown, what: string): Record<string, any> => {
  check(isObject(v), `${what} must be an object`);
  return v;
};
const id = (v: unknown, what: string): string => {
  check(typeof v === 'string' && /^[\w-]{1,24}$/.test(v), `${what} must be a short name`);
  return v;
};
const named = (v: unknown) => {
  check(isId(v), 'Invalid drawing name');
  return v;
};
const art = (v: unknown) => (v == null ? undefined : named(v));
/** The things a drawing may stand for. An animal in any mood is still that animal. */
const like = (v: any): unknown[] => {
  const n = v?.name ?? v;
  return [n, typeof n === 'string' ? animalOf(n)?.[0] : undefined];
};
const mark = (v: unknown) => (v == null ? undefined : oneOf(v, MARKS, 'dot', 'mark'));
const accent = (v: unknown) => (v == null ? undefined : oneOf(v, ACCENT_NAMES, 'stone', 'accent'));
const yes = (v: unknown) => (v ? (true as const) : undefined);
const opt = <T>(v: unknown, f: (v: any) => T): T | undefined => (v == null ? undefined : f(v));

/** Drops undefined fields. */
function tidy<T extends object>(o: T): T {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
}

const some = <T>(l: T[]) => (l.length ? [...new Set(l)] : undefined);

/** Reads the words given for something. Fields this version doesn't know are left out. */
function plain(v: any, most = 80): Words {
  if (typeof v === 'string') v = { label: v };
  obj(v, 'a11y');
  const each = (l: unknown, n: number, max: number, what: string) => {
    const out = list(l, 20, what).flatMap((a) => (a ? (say(a, max, what) ?? []) : []));
    check(out.length <= n, `${what}: at most ${n}`);
    return some(out);
  };
  return tidy<Words>({
    label: say(v.label, most, 'An a11y label'),
    about: each(v.about, 5, 100, 'A fact in about'),
    aliases: each(v.aliases, 6, 40, 'An alias'),
    icon: opt(v.icon, (i) => oneOf(i, ICONS, 'choose', 'icon')),
    value: opt(v.value, (n) => num(n, 'An a11y value')),
    caution: v.caution === false ? false : say(v.caution, 80, 'A caution'),
  });
}

/** Reads words and adds those of the game's `things`. */
function glossary(given: unknown) {
  const things = new Map<string, Words>();
  if (given != null) {
    const all = Object.entries(obj(given, 'things'));
    check(all.length <= 60, 'things holds at most 60');
    for (const [k, v] of all) things.set(k, plain(v));
  }
  /** `like` names the thing used when the words name none. */
  const a11y = (v: any, most = 80, ...like: unknown[]): Words | undefined => {
    const own = v == null ? {} : plain(v, most);
    const named = isObject(v) ? (v as any).thing : undefined;
    if (named != null)
      check(things.has(named), `No thing named ${String(named).slice(0, 24)} in things`);
    const key = named ?? like.find((k) => typeof k === 'string' && things.has(k));
    const kind = typeof key === 'string' ? things.get(key) : undefined;
    const out = kind
      ? tidy<Words>({
          label: own.label,
          kind: kind.label,
          about: some([...(own.about ?? []), ...(kind.about ?? [])]),
          aliases: some([...(own.aliases ?? []), ...(kind.aliases ?? [])]),
          icon: own.icon ?? kind.icon,
          value: own.value ?? kind.value,
          caution: own.caution ?? kind.caution,
        })
      : own;
    return Object.keys(out).length ? out : undefined;
  };
  return { a11y, said: (v: any, ...like: unknown[]) => a11y(v.a11y, 80, ...like) };
}

const KINDS = [
  'grid',
  'track',
  'hand',
  'table',
  'dice',
  'choices',
  'stats',
  'keys',
  'roster',
  'scene',
  'groups',
];
const LETTERS = 'QWERTYUIOPASDFGHJKLZXCVBNM';
const DIGITS = '1234567890';

function reader(seats: number, things: unknown) {
  const { a11y, said } = glossary(things);
  const seat = (v: unknown) => int(v, 0, seats - 1, 'A seat');
  const tone = (v: unknown): MiniTone | undefined =>
    v == null ? undefined : typeof v === 'number' ? seat(v) : oneOf(v, TONES, 'light', 'tone');

  const drawn = (v: any): { art?: string; artTone?: ArtTone } =>
    isObject(v)
      ? { art: named(v.name), artTone: isHex(v.tone) ? hex(v.tone) : tone(v.tone) }
      : { art: art(v) };

  const pc = (v: any): Piece =>
    tidy({
      ...(isColor(v?.tone)
        ? { ...piece({ ...v, tone: undefined }, seats), tone: v.tone }
        : piece(v, seats)),
      ...drawn(v.art),
      mark: mark(v.mark),
      a11y: said(v, ...like(v.art)),
    } as Piece);

  const face = (v: any): Face => {
    if (typeof v === 'string') {
      check(isCard(v), `"${v.slice(0, 8)}" is not a card`);
      return { card: v };
    }
    obj(v, 'A card');
    check(v.card == null || isCard(v.card), 'Invalid card');
    check(v.domino == null || isDomino(v.domino), 'Invalid domino');
    return tidy({
      card: v.card ?? undefined,
      domino: v.domino ?? undefined,
      label: say(v.label, 12, 'A card label'),
      sub: say(v.sub, 16, 'A card sub'),
      mark: mark(v.mark),
      ...drawn(v.art),
      tone: tone(v.tone),
      back: yes(v.back),
      dim: yes(v.dim),
      on: yes(v.on),
      a11y: said(v, ...like(v.art)),
    });
  };

  const cell = (v: any, below = 1): Cell | null => {
    if (v == null) return null;
    obj(v, 'A cell');
    return tidy({
      piece: opt(v.piece, pc),
      card: opt(v.card, face),
      tint: tone(v.tint),
      last: yes(v.last),
      won: yes(v.won),
      off: yes(v.off),
      alert: yes(v.alert),
      span: opt(v.span, (n) => int(n, 1, Math.min(4, below), 'span')),
      label: say(v.label, 48, 'A label'),
      text: say(v.text, 6, "A cell's text"),
      note: say(v.note, 6, "A cell's note"),
      faint: yes(v.faint),
      ...drawn(v.art),
      count: opt(v.count, (n) => int(n, 0, 999, 'count')),
      bare: yes(v.bare),
      a11y: said(v),
    });
  };

  const stat = (v: any): Stat => {
    obj(v, 'A stat');
    const pips = opt(v.pips, (p) => list(p, 20, 'pips').map((t) => tone(t) ?? null));
    return tidy({
      label: say(v.label, 16, "A stat's label"),
      value: say(v.value, 12, "A stat's value"),
      n: isNum(v.value) ? v.value : undefined,
      of: opt(v.of, (n) => num(n, 'of')),
      look: oneOf(
        v.look ?? undefined,
        ['number', 'pips', 'meter', 'prize'] as const,
        pips ? 'pips' : 'number',
        'look',
      ),
      pips,
      tone: tone(v.tone),
      mark: mark(v.mark),
      ...drawn(v.art),
      a11y: said(v),
    });
  };

  return { seat, tone, drawn, pc, face, cell, stat, a11y, said };
}

type Names = Map<string, number>;

function part(
  given: any,
  _seats: number,
  r: ReturnType<typeof reader>,
  L: Limits,
): { part: Part; names: Names; later?: any } {
  obj(given, 'A part');
  const kinds = KINDS.filter((k) => given[k] != null);
  check(kinds.length === 1, `A part needs one of ${KINDS.join(', ')}`);
  const kind = kinds[0];
  const v = given[kind];
  if (kind !== 'stats') obj(v, kind);
  const { a11y, said } = r;
  const names: Names = new Map();
  const name = (n: unknown, i: number) => {
    if (n == null) return String(i);
    const s = id(n, 'An id');
    check(!names.has(s), `Two things in ${kind} are named ${s}`);
    names.set(s, i);
    return s;
  };
  const most = (n: number, max: number) =>
    Math.max(n, v.most == null ? 0 : int(v.most, 0, max, 'most'));
  let body: Body;
  let later: any;
  switch (kind) {
    case 'grid': {
      const rows = int(v.rows, 1, L.side, 'rows');
      const cols = int(v.cols, 1, L.side, 'cols');
      const n = rows * cols;
      check(Array.isArray(v.cells) && v.cells.length === n, 'A grid needs one cell each');
      const cells = v.cells.map((c: any, i: number) => r.cell(c, rows - Math.floor(i / cols)));
      check(!(v.flip && cells.some((c: Cell | null) => c?.span)), "A grid with spans can't flip");
      const regions = opt(v.regions, (g) => {
        check(Array.isArray(g) && g.length === n, 'regions needs one number per cell');
        return g.map((x: unknown) => int(x, -1, 999, 'A region'));
      });
      const clues = opt(v.clues, (c) => {
        obj(c, 'clues');
        const side = (s: unknown, k: number) =>
          opt(s, (l) => list(l, k, 'clues').map((t) => say(t, 12, 'A clue') ?? ''));
        return tidy({
          top: side(c.top, cols),
          left: side(c.left, rows),
          bottom: side(c.bottom, cols),
          right: side(c.right, rows),
        });
      });
      body = {
        kind,
        rows,
        cols,
        look: oneOf(
          v.look ?? undefined,
          ['tiles', 'framed', 'checkered', 'holes'] as const,
          regions ? 'framed' : 'tiles',
          'look',
        ),
        accent: accent(v.accent),
        cells,
        flip: yes(v.flip),
        regions,
        clues,
        marks: yes(v.marks),
        wide: opt(v.wide, (k) => Math.min(3, Math.max(0.5, num(k, 'wide')))),
      };
      break;
    }
    case 'track': {
      const p = obj(v.places, 'places');
      const width = num(p.width, 'width', 100);
      const height = num(p.height, 'height', 100);
      check(width >= 1 && height >= 1, 'places needs a width and height of at least 1');
      const pt = (q: any): [number, number] => {
        check(Array.isArray(q) && q.length === 2, 'A place is [x, y]');
        return [num(q[0], 'x', 200), num(q[1], 'y', 200)];
      };
      const at = list(p.at, L.places, 'at').map(pt);
      const bends = list(p.bends, L.places, 'bends').map(pt);
      check(at.length > 0, 'A track needs places');
      check(
        Array.isArray(v.cells) && v.cells.length === at.length,
        'A track needs one cell per place',
      );
      const end = at.length + bends.length - 1;
      const links = list(v.links, L.links, 'links').map((l): [number, number] => {
        check(Array.isArray(l) && l.length === 2, 'A link is [from, to]');
        return [int(l[0], 0, end, 'A link'), int(l[1], 0, end, 'A link')];
      });
      links.forEach((_, i) => {
        names.set(`e${i}`, EDGE + i);
      });
      body = {
        kind,
        width,
        height,
        at,
        bends,
        cells: v.cells.map((c: any) => r.cell(c)),
        links,
        drawn: opt(v.drawn, (d) => list(d, L.links, 'drawn').map((t) => r.tone(t) ?? null)),
        linkA11y: opt(v.linkA11y, (d) => list(d, L.links, 'linkA11y').map((t) => a11y(t) ?? null)),
        look: oneOf(v.look ?? undefined, ['tiles', 'dots', 'none'] as const, 'tiles', 'look'),
        flip: yes(v.flip),
        upright: yes(v.upright),
        accent: accent(v.accent),
        marks: v.marks !== false,
      };
      break;
    }
    case 'hand': {
      const cards = list(v.cards, L.cards, 'cards').map(r.face);
      body = {
        kind,
        cards,
        most: most(cards.length, L.cards),
        look: oneOf(v.look ?? undefined, ['cards', 'tiles'] as const, 'cards', 'look'),
      };
      break;
    }
    case 'table': {
      const piles = list(v.piles, L.piles, 'piles').map((p, i): Pile => {
        obj(p, 'A pile');
        const own = name(p.id, i);
        const cards = opt(p.cards, (c) => list(c, L.deep, 'cards').map(r.face));
        cards?.forEach((_, k) => {
          names.set(`${own}.${k}`, INNER + i * PER_PILE + k);
        });
        return tidy({
          card: p.card == null ? (cards ? undefined : null) : r.face(p.card),
          cards,
          fan: yes(p.fan),
          count: opt(p.count, (n) => int(n, 0, 999, 'count')),
          label: say(p.label, 16, "A pile's label"),
          value: say(p.value, 8, "A pile's value"),
          seat: opt(p.seat, r.seat),
          won: yes(p.won),
          dim: yes(p.dim),
          a11y: said(p, p.id),
        });
      });
      const trick = opt(v.trick, (t) =>
        list(t, 16, 'trick').map((p) => ({
          seat: r.seat(obj(p, 'A play').seat),
          card: r.face(p.card),
        })),
      );
      const deep = Math.max(
        v.deep == null ? 0 : int(v.deep, 0, L.deep, 'deep'),
        ...piles.map((p) => p.cards?.length ?? 0),
      );
      body = {
        kind,
        piles,
        trick,
        winner: opt(v.winner, r.seat),
        center: opt(v.center, r.stat),
        look: oneOf(
          v.look ?? undefined,
          ['row', 'rows', 'spread'] as const,
          deep ? 'rows' : 'spread',
          'look',
        ),
        most: most(piles.length, L.piles),
        deep,
      };
      break;
    }
    case 'dice': {
      const race = v.race == null ? null : obj(v.race, 'race');
      const waiting = race ? list(race.dice, L.dice, 'dice') : [];
      const thrown = race && !waiting.length && isObject(race.thrown) ? race.thrown : null;
      const dice = list(race ? (thrown ? thrown.dice : waiting) : v.dice, L.dice, 'dice').map((d) =>
        int(d, -99, 999, 'A die'),
      );
      const faces: number[] | null = Array.isArray(v.faces) ? list(v.faces, 100, 'faces') : null;
      const binary = faces && faces.length === 2 && faces[0] === 0 && faces[1] === 1;
      const pipped = (v.faces == null || v.faces === 6) && dice.every((d) => d >= 1 && d <= 6);
      const idx = (l: unknown) =>
        list(l, L.dice, 'dice indexes').map((i) => int(i, 0, L.dice, 'A die index'));
      body = {
        kind,
        dice,
        look: oneOf(
          v.look ?? undefined,
          ['pips', 'lots', 'sticks', 'numbers'] as const,
          binary ? 'lots' : pipped ? 'pips' : 'numbers',
          'look',
        ),
        most: Math.max(1, most(dice.length, L.dice)),
        kept: idx(v.kept),
        dim: idx(v.dim),
        total:
          !dice.length || (!v.total && v.total !== 0)
            ? undefined
            : v.total === true
              ? dice.reduce((a, b) => a + b, 0)
              : num(v.total, 'total'),
        seat: opt(v.seat ?? (race ? (thrown ? thrown.seat : race.turn) : null), r.seat),
        stale: yes(thrown),
      };
      break;
    }
    case 'choices': {
      const items = list(v.items, L.choices, 'items').map((c, i): Choice => {
        obj(c, 'A choice');
        return tidy({
          id: name(c.id, i),
          label: need(c.label, 40, "A choice's label"),
          value: say(c.value, 10, "A choice's value"),
          sub: say(c.sub, 40, "A choice's sub"),
          mark: mark(c.mark),
          ...r.drawn(c.art),
          seat: opt(c.seat, r.seat),
          main: yes(c.main),
          on: yes(c.on),
          off: yes(c.off),
          a11y: said(c, ...like(c.art), c.id),
        });
      });
      const range = opt(v.range, (g) => {
        obj(g, 'range');
        const min = int(g.min, -99999, 99999, 'min');
        const max = int(g.max, min, 99999, 'max');
        const step = g.step == null ? 1 : int(g.step, 1, 99999, 'step');
        check((max - min) / step <= 2000, 'A range has at most 2000 steps');
        const start = g.start == null ? min : int(g.start, min, max, 'start');
        later = g;
        return tidy({
          a11y: said(g),
          min,
          max,
          step,
          start: min + Math.floor((start - min) / step) * step,
          label: say(g.label, 20, "A range's label") ?? '{n}',
          move: g.draft != null ? drafting(g.draft, L.draft) : checkMove(g.move),
          news: g.draft != null ? say(g.news, L.prompt, 'news') : undefined,
        });
      });
      check(!v.tool || items.length, 'A tool switch needs items');
      body = {
        kind,
        items,
        tool: yes(v.tool),
        range,
        look: opt(v.look, (l) =>
          oneOf(l, ['buttons', 'chips', 'list'] as const, 'buttons', 'look'),
        ),
        cols: opt(v.cols, (c) => int(c, 1, 10, 'cols')),
        most: most(items.length, L.choices),
      };
      break;
    }
    case 'stats':
      body = { kind, items: list(v, L.stats, 'stats').map(r.stat) };
      break;
    case 'keys': {
      const layout = oneOf(
        v.layout ?? undefined,
        ['rack', 'letters', 'digits', 'pad'] as const,
        v.keys == null ? 'letters' : 'pad',
        'layout',
      );
      const raw = v.keys ?? (layout === 'letters' ? LETTERS : layout === 'digits' ? DIGITS : []);
      const keys = list(typeof raw === 'string' ? [...raw] : raw, L.keys, 'keys').map(
        (k, i): Key => {
          const o = typeof k === 'string' ? { key: k } : obj(k, 'A key');
          const key = need(o.key, 3, 'A key');
          if (!names.has(key)) names.set(key, i);
          return tidy({
            key,
            sub: say(o.sub, 3, "A key's sub"),
            tone: r.tone(o.tone),
            off: yes(o.off),
            a11y: said(o),
          });
        },
      );
      check(keys.length, 'keys needs keys');
      body = {
        kind,
        keys,
        layout,
        cols: opt(v.cols, (c) => int(c, 1, 12, 'cols')),
        bare: yes(v.bare),
        shown: say(v.shown, L.entry, 'shown'),
      };
      break;
    }
    case 'roster': {
      const players = list(v.players, L.players, 'players').map((p, i): Player => {
        const o = typeof p === 'number' ? { seat: p } : obj(p, 'A player');
        const seat = r.seat(o.seat);
        names.set(String(seat), i);
        return tidy({
          seat,
          tag: say(o.tag, 12, 'A tag'),
          out: yes(o.out),
          on: yes(o.on),
          a11y: said(o),
        });
      });
      body = {
        kind,
        players,
        most: most(players.length, L.players),
        strip: yes(v.look === 'strip'),
      };
      break;
    }
    case 'groups': {
      const items: GroupItem[] = [];
      const groups = list(v.groups, L.groups, 'groups').map((g): Grouping => {
        const own = list(obj(g, 'A group').items, L.grouped, 'items');
        check(own.length, 'A group needs items');
        for (const x of own) {
          const o =
            typeof x === 'string' || typeof x === 'number' ? { label: x } : obj(x, 'An item');
          const label = need(o.label, 24, "An item's label");
          items.push(
            tidy({
              label,
              value: copy<Json>(o.value ?? o.label, 'value', 400),
              fixed: yes(o.fixed),
              a11y: said(o),
            }),
          );
        }
        return tidy({
          label: say(g.label, 16, "A group's label"),
          size: own.length,
          a11y: said(g),
        });
      });
      check(groups.length, 'groups needs groups');
      check(items.length <= L.grouped, `groups hold at most ${L.grouped} items`);
      body = {
        kind,
        groups,
        items,
        ordered: yes(v.ordered ?? groups.length === 1),
        move: opt(v.move, checkMove),
        draft: opt(v.draft, drafting),
        label: say(v.label, 20, "The submit button's label") ?? 'Done',
        change: yes(v.change),
        does: a11y(v.does),
      };
      break;
    }
    default: {
      const paints: { fill?: MiniPaint; line?: MiniPaint }[] = [];
      const plain: SceneShape[] = [];
      const paint = (p: unknown): MiniPaint | undefined => {
        if (p == null) return undefined;
        if (typeof p === 'number') return r.seat(p);
        if (isHex(p)) return hex(p);
        check(
          isColor(p) || ['hold', 'bad', 'good', ...PAINTS].includes(p as never),
          'Unknown scene paint',
        );
        return p as MiniPaint;
      };
      const all = list(v.shapes, 150, 'shapes');
      for (const s of all) {
        obj(s, 'A shape');
        if (s.piece != null || s.card != null || s.art != null) continue;
        const { fill, line, move: _m, show: _s, trace: _t, ...rest } = s;
        check(rest.drawing === undefined, "A mini scene can't hold a drawing");
        paints.push(tidy({ fill: paint(fill), line: paint(line) }));
        plain.push({
          ...rest,
          ...(fill != null ? { fill: 'ink' } : {}),
          ...(line != null ? { line: 'ink' } : {}),
        } as SceneShape);
      }
      const scene = { width: v.width, height: v.height, shapes: plain } as Scene;
      const why = sceneProblem(scene);
      check(!why, why ?? '');
      let k = 0;
      const boxOf = (b: unknown, what: string): Spot['r'] => {
        check(Array.isArray(b) && b.length === 4, `${what} needs r: [x, y, w, h]`);
        const box = b.map((n: unknown) => num(n, 'r', 8000)) as Spot['r'];
        check(box[2] > 0 && box[3] > 0, `${what} needs a size`);
        return box;
      };
      const shapes = all.map((s): Shape => {
        if (s.card != null) return { card: r.face(s.card), r: boxOf(s.r, 'A card in a scene') };
        if (s.piece == null && s.art == null) return { shape: plain[k], ...paints[k++] };
        check(
          Array.isArray(s.at) && s.at.length === 2,
          `A ${s.piece == null ? 'drawing' : 'piece'} in a scene needs at: [x, y]`,
        );
        const at: [number, number] = [num(s.at[0], 'x', 8000), num(s.at[1], 'y', 8000)];
        const size = Math.max(1, num(s.size, 'size', 4000));
        if (s.piece != null) return { piece: r.pc(s.piece), at, size };
        const { art, artTone } = r.drawn(s.art);
        return tidy({ art: named(art), artTone, at, size, dim: yes(s.dim) });
      });
      const spots = list(v.spots, L.spots, 'spots').map((s, i): Spot => {
        obj(s, 'A spot');
        name(s.id, i);
        const box = boxOf(s.r, 'A spot');
        const card = cardUnder(shapes, box);
        const under = card === undefined ? undefined : (shapes[card] as { card: Face }).card;
        return tidy({
          r: box,
          label: under
            ? (say(s.label, 48, "A spot's label") ?? faceName(under))
            : need(s.label, 48, "A spot's label"),
          round: yes(s.round),
          card,
          a11y: said(s, s.id),
        });
      });
      body = {
        kind: 'scene',
        width: v.width,
        height: v.height,
        accent: accent(v.accent) ?? 'sky',
        label: say(v.label, 120, "A scene's label"),
        shapes,
        spots,
      };
    }
  }
  return {
    part: tidy({
      ...tidy(body),
      id: given.id == null ? kind : id(given.id, "A part's id"),
      optional: yes(given.optional),
      panel: yes(given.panel),
      directions: given.directions === false ? false : undefined,
      a11y: a11y(given.a11y, 120),
    }) as Part,
    names,
    later,
  };
}

export const faceName = (f: Face) =>
  f.back
    ? 'Hidden card'
    : f.card
      ? cardName(f.card)
      : f.domino
        ? dominoName(f.domino)
        : (f.label ?? 'Card');

/** The topmost card that fills most of a spot. */
function cardUnder(shapes: Shape[], [x, y, w, h]: Spot['r']): number | undefined {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const s = shapes[i];
    if (!('card' in s)) continue;
    const [a, b, c, d] = s.r;
    const over =
      Math.max(0, Math.min(x + w, a + c) - Math.max(x, a)) *
      Math.max(0, Math.min(y + h, b + d) - Math.max(y, b));
    if (over >= w * h * 0.6) return i;
  }
}

/** How many numbered targets a part has. */
export function sizeOf(p: Body): number {
  switch (p.kind) {
    case 'grid':
    case 'track':
      return p.cells.length;
    case 'hand':
      return p.cards.length;
    case 'table':
      return p.piles.length;
    case 'dice':
      return p.dice.length;
    case 'choices':
    case 'stats':
      return p.items.length;
    case 'keys':
      return p.keys.length;
    case 'roster':
      return p.players.length;
    case 'scene':
      return p.spots.length;
    case 'groups':
      return p.items.length;
  }
}

/** Every drawing a view names. */
export function artsOf(v: unknown, out: Set<string> = new Set()): Set<string> {
  if (Array.isArray(v)) for (const x of v) artsOf(x, out);
  else if (isObject(v))
    for (const [k, x] of Object.entries(v)) {
      if (k === 'art' && typeof x === 'string') out.add(x);
      else if (k !== 'move' && k !== 'values' && k !== 'value' && typeof x === 'object')
        artsOf(x, out);
    }
  return out;
}

function setupOf(v: any): MiniSetup {
  const base = widgetSetup(v);
  const files = list(v.files, MINI_LIMITS.files, 'files');
  const usual: Record<string, string> = {};
  for (const f of files) {
    if (!Array.isArray(f)) continue;
    check(isHex(f[1]), 'Invalid drawing color');
    usual[named(f[0])] = hex(f[1] as string);
  }
  return tidy({
    ...base,
    players: opt(v.players, (n) => int(n, 1, 16, 'players')),
    accent: accent(v.accent),
    lines: opt(v.lines, (n) => int(n, 0, 3, 'lines')),
    voiceOnly: yes(v.voiceOnly),
    preview: v.preview === false ? false : undefined,
    files: some(files.map((f) => named(Array.isArray(f) ? f[0] : f))),
    usual: Object.keys(usual).length ? usual : undefined,
  });
}

type Limits = { [K in keyof typeof VOICE_ONLY_LIMITS]: number };
const DRAWN: Limits = { ...MINI_LIMITS, from: 100 };

const drafting = (v: unknown, most: number = MINI_LIMITS.draft): Move => {
  check(v != null, 'A draft holds plain data');
  return [DRAFTING, copy<Json>(v, 'A draft', most)];
};

const TOOLS: readonly MiniPuzzleTool[] = ['undo', 'clear', 'check', 'hint'];
const TOOL_WORDS: Record<MiniPuzzleTool | 'reset', { label: string; a11y: Words }> = {
  undo: {
    label: 'Undo',
    a11y: { label: 'Undo', icon: 'undo', aliases: ['take back', 'go back'] },
  },
  clear: {
    label: 'Clear',
    a11y: {
      label: 'Clear',
      icon: 'undo',
      about: ['clears everything you entered'],
      caution: 'Clears everything you entered',
      aliases: ['clear all', 'clear the board', 'start over', 'reset'],
    },
  },
  reset: {
    label: 'Start over',
    a11y: {
      label: 'Start over',
      icon: 'undo',
      about: ['undoes all your progress'],
      caution: 'Undoes all your progress',
      aliases: ['restart', 'reset', 'start again'],
    },
  },
  check: {
    label: 'Check',
    a11y: {
      label: 'Check',
      icon: 'yes',
      about: ['marks mistakes', 'counts as a hint'],
      aliases: ['check my work', 'verify', 'check answers'],
    },
  },
  hint: {
    label: 'Hint',
    a11y: {
      label: 'Get a hint',
      icon: 'choose',
      about: ['counts as a hint'],
      aliases: ['hint', 'clue', 'show me'],
    },
  },
};
const OWN: Partial<Record<MiniPuzzleTool, RegExp>> = {
  undo: /^undo\b/i,
  clear:
    /^(clear|erase|wipe)( all| everything| the (whole )?(board|grid|puzzle))?$|^(restart|reset|start over)\b/i,
};

/** Rebuilds a mini view from untrusted output. Throws when it doesn't fit. */
export function checkMini(
  v: any,
  m: Match,
  me: Seat,
  setup: boolean,
  watching = false,
  view: Json = null,
): MiniShown {
  obj(v, 'A mini view');
  const seats = m.seats.length;
  const only = !!v.voiceOnly;
  const L = only ? VOICE_ONLY_LIMITS : DRAWN;
  const r = reader(seats, v.things);
  const { a11y, said } = r;
  check(Array.isArray(v.parts), 'A mini view needs parts, or a board in the summary');
  const read = list(v.parts, L.parts, 'parts').map((p) => part(p, seats, r, L));
  const parts = read.map((x) => x.part);
  const index = new Map<string, number>();
  parts.forEach((p, i) => {
    check(!index.has(p.id), `Two parts are named ${p.id}. Give one an id.`);
    index.set(p.id, i);
  });

  const first = Math.max(
    0,
    parts.findIndex((p) => p.kind !== 'stats'),
  );
  const target = (t: unknown): number => {
    let p = first;
    let key: string;
    if (typeof t === 'number') key = String(t);
    else {
      check(typeof t === 'string' && t.length <= 60, 'A target is a number or "part:id"');
      const at = t.indexOf(':');
      check(at > 0, `Write the target "${t}" as "part:id"`);
      const found = index.get(t.slice(0, at));
      check(found !== undefined, `No part named ${t.slice(0, at)}`);
      p = found;
      key = t.slice(at + 1);
    }
    check(parts[p], 'A target needs a part');
    const { part: on, names } = read[p];
    let n = names.get(key);
    if (n === undefined && on.kind !== 'roster' && /^\d{1,3}$/.test(key) && +key < sizeOf(on))
      n = +key;
    check(n !== undefined, `Nothing in ${on.id} is called ${key}`);
    return p * SPAN + n;
  };
  const targets = (l: unknown, max: number, what: string) => list(l, max, what).map(target);
  const tools = new Set(
    parts.flatMap((p) => (p.kind === 'choices' && p.tool ? p.items.map((c) => c.id) : [])),
  );

  const out: MiniShown = { parts, taps: [], picks: [], sides: [], private: false };
  if (only) out.voiceOnly = true;
  const live = !watching && !m.result && m.turn.includes(me);
  const given = list(v.moves, L.moves, 'moves');
  if (!live)
    for (const p of parts) {
      if (p.kind === 'choices') delete p.range;
      if (p.kind === 'groups') {
        delete p.move;
        delete p.draft;
      }
    }
  const pathOf = (g: any): number[] => {
    const path = Array.isArray(g) ? targets(g, L.path - 1, 'after') : [target(g)];
    check(path.length, 'after needs a target');
    return path;
  };
  const later = (g: any): Later =>
    g.after == null
      ? {}
      : tidy({
          after: pathOf(g.after),
          via: say(g.via, 40, 'via'),
          ask: say(g.ask, L.prompt, 'ask'),
        });
  read.forEach(({ part: p, later: g }) => {
    if (p.kind === 'choices' && p.range) Object.assign(p.range, later(g));
  });
  // A draft with a key outlasts the turn, so it shows while the player waits too.
  if (v.draft != null && (live || (!watching && !m.result && v.draft.key != null))) {
    const d = obj(v.draft, 'draft');
    check(
      typeof d.name === 'string' && d.name.length > 0 && d.name.length <= 100,
      "A draft's name is a short text",
    );
    const key = d.key ?? m.seq;
    check(
      isNum(key) || (typeof key === 'string' && key.length <= DRAFT_LIMITS.name),
      `A draft's key is a number or a text of at most ${DRAFT_LIMITS.name} characters`,
    );
    out.draft = { name: d.name, key };
  }
  const drafted = (d: unknown) => {
    check(out.draft, 'A move with a draft needs draft: { name } on the view');
    return drafting(d, L.draft);
  };
  /** The move free input makes, or the change it makes to the draft. */
  const input = (g: any) => ({
    move: g.draft != null ? drafted(g.draft) : checkMove(g.move),
    news: g.draft != null ? say(g.news, L.prompt, 'news') : undefined,
  });
  for (const p of parts)
    if (p.kind === 'choices' && isDrafting(p.range?.move))
      check(out.draft, 'A range with a draft needs draft: { name } on the view');
  for (const p of parts)
    if (p.kind === 'groups' && p.draft) {
      check(out.draft, 'groups with a draft need draft: { name } on the view');
      check(p.move, 'groups with a draft need a move that submits them');
      delete p.change;
    }
  const answers: any[] = [];
  if (live)
    for (const g of given) {
      obj(g, 'A move');
      if (g.answer != null) {
        check(only, 'Only voiceOnly views take answers');
        answers.push(g.answer);
      } else if (g.auto != null) {
        if (out.auto) continue;
        out.auto = checkMove(g.auto);
        const offer = tidy({
          label: say(g.label, 40, "A move's label"),
          to: opt(g.to, target),
          a11y: said(g),
        });
        if (Object.keys(offer).length) out.offer = offer;
      } else if (g.pick != null) {
        const k = obj(g.pick, 'pick');
        check(
          out.picks.length < MINI_LIMITS.picks,
          `A view has at most ${MINI_LIMITS.picks} picks`,
        );
        const setsOf = (s: unknown, what: string) =>
          list(s, L.sets, what).map((x) =>
            tidy({
              set: targets(obj(x, 'A set').set, only ? L.from : 40, 'set').sort((a, b) => a - b),
              label: say(x.label, 40, "A set's label"),
              move: opt(x.move, checkMove),
              a11y: said(x),
            }),
          );
        const sets = opt(k.sets, (s) => setsOf(s, 'sets'));
        const suggest = sets ? undefined : opt(k.suggest, (s) => setsOf(s, 'suggest'));
        const alike = opt(k.alike, (l) => list(l, 40, 'alike').map((g) => targets(g, 40, 'alike')));
        if (alike)
          for (const x of [...(sets ?? []), ...(suggest ?? [])]) {
            const out = x.set.filter((t) => !alike.some((g) => g.includes(t)));
            for (const g of alike)
              out.push(...g.slice(0, x.set.filter((t) => g.includes(t)).length));
            x.set = out.sort((a, b) => a - b);
          }
        const from =
          k.from == null && sets
            ? [
                ...new Set([
                  ...sets.flatMap((s) => s.set),
                  // Alike things no set holds can't be picked.
                  ...(alike ?? []).filter((g) => sets.some((s) => s.set.includes(g[0]))).flat(),
                ]),
              ]
            : targets(k.from, L.from, 'from');
        check(sets || k.move != null || k.draft != null, 'A pick needs a move or sets');
        if (sets && k.move == null)
          check(
            sets.every((s) => s.move),
            'Each set needs a move',
          );
        const values = opt(k.values, (l) => {
          check(Array.isArray(l) && l.length === from.length, 'values needs one for each of from');
          return copy<Json[]>(l, 'values', only ? 32000 : 8000);
        });
        const max = k.max == null ? from.length : int(k.max, 1, L.from, 'max');
        out.picks.push(
          tidy({
            from,
            min: k.min == null ? 1 : int(k.min, 0, L.from, 'min'),
            max,
            sets,
            suggest,
            submit: k.submit == null ? SUBMIT + out.picks.length : target(k.submit),
            label: say(k.label, 40, "A pick's label"),
            ...later(k),
            ...(k.draft != null ? input(k) : { move: opt(k.move, checkMove) }),
            values,
            alike,
            start: targets(k.start, L.from, 'start'),
            a11y: said(k),
          }),
        );
      } else if (g.enter != null) {
        const e = obj(g.enter, 'enter');
        const p = index.get(e.keys ?? 'keys');
        const on = p === undefined ? null : parts[p];
        check(on?.kind === 'keys', 'enter needs a keys part');
        const length = int(e.length, 1, L.entry, 'length');
        out.enter = tidy({
          part: p!,
          length,
          min: e.min == null ? length : int(e.min, 1, length, 'min'),
          once: e.once == null ? on.layout === 'rack' : !!e.once,
          as: oneOf(
            e.as ?? undefined,
            ['text', 'lower', 'upper', 'number', 'indexes'] as const,
            'text',
            'as',
          ),
          ...input(e),
          submit: opt(e.submit, target),
          label: Array.isArray(e.label)
            ? list(e.label, length + 1, 'label').map((l) => say(l, 20, 'label') ?? 'Enter')
            : (say(e.label, 20, 'label') ?? 'Enter'),
          auto: yes(e.auto),
          a11y: said(e),
        });
      } else {
        const aside = g.to === 'menu' && g.from == null && g.path == null;
        const path = aside
          ? [MENU]
          : g.path != null
            ? targets(g.path, L.path, 'path')
            : g.from != null
              ? [target(g.from), target(g.to)]
              : [target(g.to)];
        check(path.length, 'A path needs a target');
        check(g.tool == null || tools.has(g.tool), `No tool named ${String(g.tool).slice(0, 24)}`);
        const asks = aside || !!g.confirm;
        if (asks) check(!g.open, 'A move in a menu needs a move');
        out.taps.push(
          tidy({
            path,
            move: g.open ? undefined : g.draft != null ? drafted(g.draft) : checkMove(g.move),
            open: yes(g.open),
            label: asks
              ? need(g.label, 40, "A menu move's label")
              : say(g.label, 40, "A move's label"),
            confirm: yes(asks),
            mark: mark(g.mark),
            ...r.drawn(g.art),
            ask: Array.isArray(g.ask) ? undefined : say(g.ask, L.prompt, 'ask'),
            asks: Array.isArray(g.ask)
              ? list(g.ask, L.path, 'ask').map((a) => say(a, L.prompt, 'ask') ?? '')
              : undefined,
            tool: g.tool ?? undefined,
            unmarked: yes(g.unmarked),
            news: g.draft != null ? say(g.news, L.prompt, 'news') : undefined,
            quick: g.draft != null ? yes(g.quick) : undefined,
            a11y: said(g),
          }),
        );
      }
    }
  // Views built before this limit lose such answers, and trials fail on them.
  const free = answers.map(freeText).find(Boolean);
  if (free) {
    out.withheld = free;
    answers.splice(0, answers.length, ...answers.filter((a) => !freeText(a)));
  }
  if (answers.length) {
    out.answers = checkAnswers(answers, { said, drafted, prompt: L.prompt });
    if (v.answered != null)
      out.answered = checkResolved(v.answered, {
        said,
        drafted,
        targets: (l) => targets(l, L.from, 'targets'),
        prompt: L.prompt,
      });
  }
  if (v.cues != null) {
    const cues = checkCue(v.cues);
    if (Object.keys(cues).length) out.cues = cues;
  }
  let counted: number | undefined;
  if (live && v.puzzle != null) {
    const z = obj(v.puzzle, 'puzzle');
    const without = list(z.without, 4, 'without').map((t) => oneOf(t, TOOLS, 'undo', 'without'));
    const at = z.at == null ? {} : obj(z.at, 'at');
    const says = z.says == null ? {} : obj(z.says, 'says');
    const used = z.hints == null ? 0 : int(z.hints, 0, 1e9, 'hints');
    counted = used;
    const own = out.taps.slice();
    const called = (t: Tap) => {
      const p = parts[Math.floor(t.path[t.path.length - 1] / SPAN)];
      const j = t.path[t.path.length - 1] % SPAN;
      return [
        t.a11y?.label ?? t.a11y?.kind,
        t.label,
        p?.kind === 'choices' ? p.items[j]?.label : p?.kind === 'scene' ? p.spots[j]?.label : '',
      ];
    };
    const control = (k: MiniPuzzleTool, move?: Move): Tap | undefined => {
      if (without.includes(k)) return;
      const same = JSON.stringify(move);
      const has = own.some((t) => {
        if (!t.move) return false;
        const re = OWN[k];
        if (!re) return t.move[0] === k;
        if (called(t).some((w) => w && re.test(w))) return true;
        if (k === 'undo' && t.a11y?.aliases?.includes('undo')) return true;
        const p = parts[Math.floor(t.path[0] / SPAN)];
        return !!move && (!p || p.kind === 'choices') && JSON.stringify(t.move) === same;
      });
      if (has) return;
      const stock = TOOL_WORDS[k === 'clear' && z.reset ? 'reset' : k];
      const mine = a11y(says[k]);
      const words: Words = tidy({
        ...stock.a11y,
        ...mine,
        label: mine?.label ?? mine?.kind ?? stock.a11y.label,
        aliases: mine?.aliases ?? stock.a11y.aliases,
        // A control of the game's own naming may mean something else.
        caution: mine?.caution ?? (mine?.label || mine?.kind ? undefined : stock.a11y.caution),
      });
      if (at[k] != null && at[k] !== 'menu')
        return tidy({ path: [target(at[k])], move, a11y: words });
      return tidy<Tap>({
        path: [MENU],
        move,
        label: stock.label,
        confirm: true,
        ask: 'Choose one',
        a11y: words,
      });
    };
    const add = (t: Tap | undefined) => t && out.taps.push(t);
    if (z.cells != null) {
      const cells = list(z.cells, L.cells, 'puzzle cells').map((c) =>
        int(c, 0, 1e6, 'A puzzle cell'),
      );
      const fixed = new Set(list(z.fixed, L.cells, 'fixed cells'));
      const fills = opt(z.fills, (f) => {
        const all = list(f, L.fills, 'puzzle fills');
        check(
          all.length && all.every((x) => Array.isArray(x) && x.length),
          'Each of fills is a list of what follows the cell',
        );
        check(
          cells.every((c) => c < all.length),
          'fills needs an entry for each value in cells',
        );
        return copy<Json[][]>(all, 'fills', 8000);
      });
      const filled = cells.flatMap((c, i) =>
        c && !fixed.has(i) ? [[i, ...(fills?.[0] ?? [0])]] : [],
      );
      const wrong = z.wrong == null ? 0 : int(z.wrong, 0, 1e6, 'wrong');
      const unit = z.unit == null ? {} : obj(z.unit, 'unit');
      const one = say(unit.one, 20, 'unit') ?? 'cell';
      const many = say(unit.many, 20, 'unit') ?? 'cells';
      out.puzzle = tidy({
        cells,
        hints: used,
        fills,
        news: wrong
          ? `${wrong} ${wrong === 1 ? `${one} is` : `${many} are`} wrong`
          : 'No mistakes so far',
        undo: control('undo'),
      });
      if (filled.length) {
        add(control('clear', ['fill', filled]));
        add(control('check', ['check']));
      }
    } else {
      const n = int(z.steps, 0, 1e6, 'puzzle steps');
      const from = z.from == null ? 0 : int(z.from, 0, n, 'from');
      if (n > from) add(control('undo', ['step', [[n - 1, []]]]));
      if (n > from + 1) add(control('clear', ['step', [[from, []]]]));
    }
    add(control('hint', ['hint']));
  }
  // As `HintButton` does, ask before the first hint of a daily puzzle.
  const hints =
    v.hints ?? counted ?? (seats === 1 && isObject(view) ? (view as any).hints : undefined);
  if (m.daily && !watching) out.daily = isNum(hints) ? { hints } : {};
  if (m.daily && hints === 0)
    for (const t of out.taps) {
      const name = t.move?.[0];
      if (name !== 'hint' && name !== 'check') continue;
      const ask = `A ${name} takes this solve off today's leaderboard`;
      t.confirm = true;
      t.label ??= name === 'hint' ? 'Use a hint' : 'Check anyway';
      t.asks = t.path.map((_, i) => t.asks?.[i] || (i < t.path.length - 1 ? (t.ask ?? '') : ''));
      t.asks[t.path.length - 1] = ask;
      delete t.ask;
      t.a11y = {
        ...t.a11y,
        about: ["takes this solve off today's leaderboard", ...(t.a11y?.about ?? [])].slice(0, 5),
      };
    }
  // Each way into later input is a tap of its own, so paths and menus lead to it.
  const ways = new Set<string>();
  const inputs: Later[] = [
    ...out.picks,
    ...parts.flatMap((p) => (p.kind === 'choices' && p.range ? [p.range] : [])),
  ];
  for (const x of inputs) {
    if (!x.after) continue;
    const key = x.after.join();
    if (ways.has(key)) continue;
    ways.add(key);
    const via = inputs.find((y) => y.via && y.after?.join() === key)?.via;
    out.taps.push({ path: x.after, into: true, label: via ?? 'More' });
  }

  if (v.news != null && !watching)
    out.news = list(v.news, L.news, 'news').map((n) => ({
      move: checkMove(obj(n, 'An entry of news').move),
      says: need(n.says, L.prompt, 'says in news'),
    }));
  const prompt = say(v.prompt, L.prompt, 'prompt');
  if (prompt) out.prompt = prompt;
  const brief = say(v.brief, L.brief, 'brief');
  if (brief) out.brief = brief;
  if (v.scores != null) out.scores = checkSummary({ scores: v.scores }, seats)!.scores;
  const unit = say(v.unit, 16, 'unit');
  if (unit) out.unit = unit;
  const about = a11y(v.a11y, Math.max(200, L.prompt));
  if (about) out.a11y = about;
  const score = say(v.score, 12, 'score');
  if (score) out.score = score;
  if (v.sides != null) {
    check(
      Array.isArray(v.sides) && v.sides.length === seats,
      'sides needs one piece for each seat',
    );
    out.sides = v.sides.map(r.pc);
  } else {
    const cells = parts.flatMap((p) => (p.kind === 'grid' || p.kind === 'track' ? p.cells : []));
    out.sides = m.seats.map((_, seat) => {
      const found = cells.find((c) => c?.piece?.seat === seat)?.piece;
      const plain: Piece = { seat, ...found };
      delete plain.crowned;
      delete plain.label;
      delete plain.stones;
      delete plain.a11y;
      return plain;
    });
  }
  out.private =
    v.private == null ? parts.some((p) => p.kind === 'hand' && p.cards.length > 0) : !!v.private;
  check(JSON.stringify(out).length <= L.chars, 'This mini view holds too much');
  if (setup) {
    out.setup = setupOf(v);
    for (const a of artsOf([parts, out.sides, out.taps]))
      check(
        Object.hasOwn(out.setup.art, a) ||
          !!out.setup.files?.includes(a) ||
          isFigure(a) ||
          !!animalOf(a),
        `No drawing named ${a}`,
      );
  }
  return out;
}

/** Puts `value` wherever a move holds `MINI_INPUT`, and its parts at `'$mini.1.0'`. */
export function fillMove(move: Move, value: Json): Move {
  const fill = (v: any): any =>
    v === MINI_INPUT
      ? value
      : typeof v === 'string' && Array.isArray(value) && v.startsWith(`${MINI_INPUT}.`)
        ? v
            .slice(MINI_INPUT.length + 1)
            .split('.')
            .reduce(
              (at: any, i) => (Array.isArray(at) && /^\d+$/.test(i) ? (at[+i] ?? null) : null),
              value,
            )
        : Array.isArray(v)
          ? v.map(fill)
          : isObject(v)
            ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fill(x)]))
            : v;
  return fill(move);
}

/** A widget's view as a mini view of one grid. */
export function miniOfWidget(w: WidgetShown): MiniShown {
  const seen = new Set<string>();
  const taps: Tap[] = [];
  for (const g of w.moves) {
    const key = `${g.from}:${g.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    taps.push(
      tidy({
        path: g.from === undefined ? [g.to] : [g.from, g.to],
        move: g.move,
        unmarked: yes(g.unmarked),
      }),
    );
  }
  return tidy({
    prompt: w.note,
    parts: [
      tidy({
        id: 'grid',
        kind: 'grid',
        rows: w.board.rows,
        cols: w.board.cols,
        look: w.board.look ?? 'tiles',
        accent: w.board.accent,
        cells: w.board.cells as (Cell | null)[],
        flip: yes(w.flip),
        marks: true,
      }) as Part,
    ],
    taps,
    picks: [],
    scores: w.scores,
    sides: w.sides,
    private: false,
    setup: w.setup && { ...w.setup, lines: 0 },
  });
}

/** Runs a trusted mini view in this realm, for tests. */
export function runMini(
  mini: Mini,
  m: Match,
  view: Json,
  me: Seat,
  {
    room = 'square',
    summary = null,
    watching = false,
    draft,
  }: { room?: MiniRoom; summary?: Summarizer | null; watching?: boolean; draft?: Draft } = {},
): MiniShown {
  const r = createMini(
    mini,
    summary,
  )(JSON.parse(JSON.stringify(miniInput(m, view, me, room, true, watching, draft)))) as {
    ok: boolean;
    value?: unknown;
    error?: string;
  };
  check(r.ok, r.error ?? '');
  return checkMini(r.value, m, me, true, watching, view);
}
