// What can be worked out about a mini view from how it is drawn: positions,
// colors, extremes, common other names, and the kind of each action.
import type { Seat } from '../../api';
import type { MiniIcon, MiniMark, MiniTone } from '../../mini';
import { cardName, isRed, rankLabel, rankValue, suitName, suitOf } from '../../play/cards';
import { dominoHalves, dominoPips, isDouble } from '../../play/dominoes';
import type { Accent } from '../../ui/pieces';
import {
  type Cell,
  EDGE,
  type Face,
  INNER,
  isColor,
  type Part,
  PER_PILE,
  type Piece,
  SPAN,
} from './check';

type Of<K extends Part['kind']> = Extract<Part, { kind: K }>;

const ORD = [
  'first',
  'second',
  'third',
  'fourth',
  'fifth',
  'sixth',
  'seventh',
  'eighth',
  'ninth',
  'tenth',
];
const ord = (i: number) => ORD[i] ?? `number ${i + 1}`;

const SEAT_COLORS = ['blue', 'orange', 'green', 'purple', 'pink', 'teal'];
const ACCENT_COLORS: Record<Accent, string> = {
  sky: 'blue',
  leaf: 'green',
  sand: 'yellow',
  rose: 'pink',
  lilac: 'purple',
  sea: 'teal',
  clay: 'orange',
  stone: 'gray',
};

export function colorOf(t: MiniTone | undefined, accent?: Accent): string | undefined {
  if (typeof t === 'number') return SEAT_COLORS[Math.abs(t) % 6];
  if (isColor(t)) return t;
  switch (t) {
    case 'dark':
      return 'black';
    case 'light':
      return 'white';
    case 'hold':
      return 'yellow';
    case 'good':
      return 'green';
    case 'bad':
      return 'red';
    case 'quiet':
      return 'gray';
    case 'accent':
      return accent && ACCENT_COLORS[accent];
  }
}

export function pieceColor(p: Piece): string | undefined {
  if (p.seat !== undefined) return colorOf(p.seat);
  if (p.tone === 'hold') return 'yellow';
  if (isColor(p.tone)) return p.tone;
  if (p.mark) return p.tone === 'light' ? 'gray' : 'black';
  return p.tone === 'dark' ? 'black' : 'white';
}

/** A number written on its own, such as "12" or "+3". */
export const numberIn = (t: string | undefined) =>
  t !== undefined && /^[+-]?\d{1,6}(\.\d+)?$/.test(t) ? +t : undefined;

export function faceValue(f: Face | null | undefined): number | undefined {
  if (!f || f.back) return f?.a11y?.value;
  return (
    f.a11y?.value ??
    (f.card ? rankValue(f.card) : f.domino ? dominoPips(f.domino) : numberIn(f.label))
  );
}

const SUIT_MARKS: Partial<Record<MiniMark, string>> = {
  heart: 'hearts, red',
  diamond: 'diamonds, red',
  spade: 'spades, black',
  club: 'clubs, black',
};

export function faceFacts(f: Face | null | undefined, accent?: Accent): string[] {
  if (!f || f.back) return [];
  if (f.card) {
    const c = f.card;
    const rank = cardName(c).split(' ')[0].toLowerCase();
    return [
      `${rankLabel(c)} of ${suitName(suitOf(c))}`,
      `${isRed(c) ? 'red' : 'black'} ${rank}`,
      ...('JQK'.includes(c[0]) ? ['face card'] : []),
      ...(f.label ? [f.label] : []),
      ...(f.sub ? [f.sub] : []),
    ];
  }
  if (f.domino) {
    const [a, b] = dominoHalves(f.domino);
    return [`${a}-${b}`, `${a + b} pips`, ...(isDouble(f.domino) ? ['double'] : [])];
  }
  const suit = f.mark && SUIT_MARKS[f.mark];
  if (suit) return [suit];
  const color = f.art ? undefined : colorOf(f.tone, accent);
  return color ? [color] : [];
}

/** Whether a piece is only a sign drawn on a colored cell, whose color is the one that counts. */
export const isSign = (c: Cell | null | undefined) =>
  !!c?.piece &&
  isColor(c.tint) &&
  (c.piece.art !== undefined || c.piece.mark !== undefined) &&
  c.piece.seat === undefined &&
  !isColor(c.piece.tone);

export function cellFacts(c: Cell | null | undefined, accent?: Accent): string[] {
  if (!c) return [];
  const out: string[] = c.card ? faceFacts(c.card, accent) : [];
  const p = c.piece;
  if (p && !c.faint) {
    const color = isSign(c) ? undefined : pieceColor(p);
    if (color) out.push(`${color} piece`);
    if (p.crowned) out.push('crowned');
  }
  const ground = colorOf(c.tint, accent);
  if (ground) out.push(`${ground} square`);
  return out;
}

export const cellValue = (c: Cell | null | undefined) =>
  c
    ? (c.a11y?.value ??
      c.piece?.a11y?.value ??
      faceValue(c.card) ??
      c.count ??
      c.piece?.stones ??
      numberIn(c.text))
    : undefined;

// Positions

export function cellPlace(r: number, c: number, R: number, C: number): string[] {
  if (R === 1) return slotPlace(c, C);
  if (C === 1) return slotPlace(r, R, true);
  const edgeV = r === 0 || r === R - 1;
  const edgeH = c === 0 || c === C - 1;
  const v =
    r === 0
      ? 'top'
      : r === R - 1
        ? 'bottom'
        : Math.abs(r - (R - 1) / 2) < 0.6
          ? 'middle'
          : r < R / 2
            ? 'upper'
            : 'lower';
  const h =
    c === 0
      ? 'left'
      : c === C - 1
        ? 'right'
        : Math.abs(c - (C - 1) / 2) < 0.6
          ? 'center'
          : c < C / 2
            ? 'left'
            : 'right';
  const where =
    edgeV && edgeH
      ? `${v} ${h} corner`
      : v === 'middle' && h === 'center'
        ? 'center of the board'
        : R > 3 && edgeV
          ? `${v} edge, ${h}`
          : C > 3 && edgeH
            ? `${h} edge, ${v}`
            : `${v} ${h}`;
  return [`row ${r + 1} from top, column ${c + 1} from left`, where];
}

export function slotPlace(i: number, n: number, down = false): string[] {
  if (n < 2) return [];
  const out = [`${ord(i)} from the ${down ? 'top' : 'left'} (${i + 1} of ${n})`];
  if (i === 0) out.push(down ? 'top, first' : 'leftmost, far left');
  else if (i === n - 1) out.push(down ? 'bottom, last' : 'rightmost, far right, last');
  else if (Math.abs(i - (n - 1) / 2) < 0.6) out.push('middle, center');
  else out.push(`${ord(n - 1 - i)} from the ${down ? 'bottom' : 'right'}`);
  return out;
}

type Point = [x: number, y: number];

/** Points of a track or scene, as fractions across and down. */
function points(p: Of<'track'> | Of<'scene'>): Point[] {
  if (p.kind === 'scene')
    return p.spots.map(({ r: [x, y, w, h] }) => [(x + w / 2) / p.width, (y + h / 2) / p.height]);
  return [...p.at, ...p.bends].map(([x, y]) =>
    p.flip ? [1 - x / p.width, 1 - y / p.height] : [x / p.width, y / p.height],
  );
}

/** Whether a long track may stand on its end, which turns every direction. */
const turns = (p: Of<'track'>) => !p.upright && Math.abs(p.width - p.height) > 0.5;

function areaPlace([x, y]: Point): string {
  const v = y < 1 / 3 ? 'top' : y > 2 / 3 ? 'bottom' : 'middle';
  const h = x < 1 / 3 ? 'left' : x > 2 / 3 ? 'right' : 'center';
  return v === 'middle' && h === 'center' ? 'center' : `${v} ${h}`;
}

/** The place of target `t` as a point, when its part has fixed directions. */
function pointOf(p: Part, j: number): Point | undefined {
  if (p.kind === 'grid') {
    const k = p.flip ? p.cells.length - 1 - j : j;
    return [k % p.cols, Math.floor(k / p.cols)];
  }
  if (p.kind === 'track') return turns(p) || j >= EDGE ? undefined : points(p)[j];
  if (p.kind === 'scene') return points(p)[j];
}

/** Where target `t` is drawn. */
export function placeOf(p: Part, j: number): string[] {
  // A grid's rows and columns hold however it is drawn.
  if (p.directions === false && p.kind !== 'grid') return [];
  switch (p.kind) {
    case 'grid': {
      const [c, r] = pointOf(p, j)!;
      return cellPlace(r, c, p.rows, p.cols);
    }
    case 'track':
    case 'scene': {
      if (j >= EDGE) return [];
      const all = points(p).slice(0, p.kind === 'track' ? p.at.length : undefined);
      const at = pointOf(p, j);
      if (!at || all.length < 2) return [];
      const spread = (k: 0 | 1) =>
        Math.max(...all.map((q) => q[k])) - Math.min(...all.map((q) => q[k]));
      const k: 0 | 1 | -1 = spread(1) < 0.15 ? 0 : spread(0) < 0.15 ? 1 : -1;
      if (k === -1) return [areaPlace(at)];
      const order = all.map((q) => q[k]).sort((a, b) => a - b);
      return slotPlace(order.indexOf(at[k]), all.length, k === 1);
    }
    case 'hand':
      return slotPlace(j, p.cards.length);
    case 'dice':
      return slotPlace(j, p.dice.length);
    case 'table':
      if (j >= INNER) {
        const q = p.piles[Math.floor((j - INNER) / PER_PILE)];
        return slotPlace((j - INNER) % PER_PILE, q?.cards?.length ?? 0);
      }
      return p.look === 'spread' ? [] : slotPlace(j, p.piles.length, p.look === 'rows');
    case 'choices': {
      const n = p.items.length;
      if (p.look === 'list' || (!p.look && n > 2 && p.items.some((c) => c.sub)))
        return slotPlace(j, n, true);
      if (p.cols && p.cols > 1 && n > p.cols)
        return cellPlace(Math.floor(j / p.cols), j % p.cols, Math.ceil(n / p.cols), p.cols).slice(
          0,
          1,
        );
      return p.cols === 1 ? slotPlace(j, n, true) : n <= 4 ? slotPlace(j, n) : [];
    }
    case 'groups':
      return p.groups.length === 1 ? slotPlace(j, p.items.length) : [];
    case 'roster':
      return slotPlace(j, p.players.length, !p.strip);
    default:
      return [];
  }
}

/** Which way a move from `a` to `z` goes. */
export function heading(parts: Part[], a: number, z: number): { words?: string; icon?: MiniIcon } {
  const i = Math.floor(a / SPAN);
  const p = parts[i];
  if (!p || p.directions === false || Math.floor(z / SPAN) !== i) return {};
  const from = pointOf(p, a % SPAN);
  const to = pointOf(p, z % SPAN);
  if (!from || !to) return {};
  const least = p.kind === 'grid' ? 0 : 0.05;
  const dx = Math.abs(to[0] - from[0]) > least ? to[0] - from[0] : 0;
  const dy = Math.abs(to[1] - from[1]) > least ? to[1] - from[1] : 0;
  const v: MiniIcon | '' = dy < 0 ? 'up' : dy > 0 ? 'down' : '';
  const h: MiniIcon | '' = dx < 0 ? 'left' : dx > 0 ? 'right' : '';
  if (!v && !h) return {};
  const far = p.kind === 'grid' ? Math.max(Math.abs(dx), Math.abs(dy)) : 0;
  const way = v && h ? `${v} and ${h}, diagonally` : v || h;
  return {
    words: `moves ${way}${far ? `, ${far} ${far === 1 ? 'square' : 'squares'}` : ''}`,
    icon: Math.abs(dy) > Math.abs(dx) ? (v as MiniIcon) : (h as MiniIcon),
  };
}

// Extremes

/** Words for the one highest and the one lowest of `values`. */
export function extremes(values: (number | undefined)[], among = ''): (string | undefined)[] {
  const all = values.filter((v): v is number => v !== undefined);
  const hi = Math.max(...all);
  const lo = Math.min(...all);
  const one = (v: number) => all.filter((x) => x === v).length === 1;
  return values.map((v) =>
    v === undefined || hi === lo || !one(v)
      ? undefined
      : v === hi
        ? `highest, biggest, most${among}`
        : v === lo
          ? `lowest, smallest, fewest${among}`
          : undefined,
  );
}

/** For each target, where it lies among the others on the same board. */
export function outlying(
  parts: Part[],
  targets: number[],
  what: string,
  moves = false,
): string[][] {
  const out: string[][] = targets.map(() => []);
  parts.forEach((p, i) => {
    if (p.directions === false) return;
    if (p.kind === 'grid' ? p.rows < 3 && p.cols < 3 : p.kind !== 'track' && p.kind !== 'scene')
      return;
    const mine = targets.flatMap((t, k) => {
      const at = Math.floor(t / SPAN) === i ? pointOf(p, t % SPAN) : undefined;
      return at ? [{ at, k }] : [];
    });
    const spots = [...new Map(mine.map((m) => [m.at.join(), m.at])).values()];
    if (spots.length < 2) return;
    const names: [string, string][] = [
      ['leftmost', 'rightmost'],
      moves ? ['furthest forward', 'rearmost'] : ['topmost', 'bottommost'],
    ];
    for (const d of [0, 1] as const) {
      const vs = spots.map((s) => s[d]);
      const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
      if (lo === hi) continue;
      for (const { at, k } of mine) {
        const n = vs.filter((v) => v === at[d]).length;
        if (n > 1 && !moves) continue;
        if (at[d] === lo) out[k].push(`${names[d][0]} ${what}`);
        if (at[d] === hi) out[k].push(`${names[d][1]} ${what}`);
      }
    }
  });
  return out;
}

// Actions

/** Verbs that name a kind of action, and other words for each. */
const VERBS: [MiniIcon, string[]][] = [
  ['undo', ['undo', 'take back', 'redo', 'clear', 'reset', 'erase']],
  ['pass', ['pass', 'skip', 'fold', 'decline', 'stay out']],
  ['draw', ['draw', 'pick up', 'take a card', 'pull']],
  ['discard', ['discard', 'throw away', 'dump', 'get rid of']],
  ['roll', ['roll', 'reroll', 'throw', 'shake', 'toss']],
  ['score', ['bank', 'cash in', 'cash out', 'score', 'collect', 'stop', 'claim']],
  ['keep', ['keep', 'hold', 'save', 'lock', 'reserve', 'stand', 'stay']],
  ['bid', ['bid', 'bet', 'raise', 'wager', 'call', 'double']],
  ['challenge', ['challenge', 'accuse', 'call bluff', 'doubt', 'vote', 'catch']],
  ['attack', ['capture', 'attack', 'hit', 'knock off', 'bump', 'eat', 'steal', 'shoot']],
  ['defend', ['defend', 'block', 'protect', 'guard', 'shield']],
  ['swap', ['swap', 'trade', 'exchange', 'switch', 'rotate', 'flip', 'turn']],
  ['build', ['build', 'buy', 'upgrade', 'craft', 'make', 'hire']],
  [
    'yes',
    [
      'confirm',
      'done',
      'ready',
      'continue',
      'next',
      'accept',
      'ok',
      'submit',
      'finish',
      'end turn',
      'start',
    ],
  ],
  ['place', ['place', 'put', 'set', 'lay', 'add', 'fill', 'mark', 'enter', 'cross out']],
  ['move', ['move', 'go', 'step', 'slide', 'jump', 'advance', 'run']],
  ['word', ['spell', 'guess', 'type']],
  ['choose', ['choose', 'pick', 'select']],
];

/** Groups of words that mean the same on a button. */
const ALIKE: string[][] = [
  ['pass', 'skip', 'pass my turn'],
  ['fold', 'give up', 'drop out'],
  ['draw', 'pick up', 'take a card'],
  ['offer a draw', 'offer a tie', 'propose a draw'],
  ['offer draw', 'offer a tie', 'propose a draw'],
  ['resign', 'give up', 'concede'],
  ['discard', 'throw away', 'get rid of'],
  ['roll', 'throw', 'roll again', 'shake'],
  ['reroll', 'roll again', 'throw again'],
  ['bank', 'cash in', 'cash out', 'keep my points', 'stop'],
  ['keep', 'hold', 'save'],
  ['hold', 'keep', 'stand', 'stay'],
  ['stand', 'stay', 'hold'],
  ['bid', 'bet', 'offer'],
  ['bet', 'wager', 'bid'],
  ['raise', 'bid more', 'increase'],
  ['challenge', 'call bluff', 'doubt'],
  ['capture', 'take', 'knock off', 'bump'],
  ['attack', 'hit', 'strike'],
  ['defend', 'block', 'protect'],
  ['swap', 'switch', 'trade', 'exchange'],
  ['trade', 'swap', 'exchange'],
  ['buy', 'purchase', 'get'],
  ['undo', 'take back', 'go back'],
  ['clear', 'erase', 'remove'],
  ['confirm', 'ok', 'yes', 'done'],
  ['done', 'finish', 'confirm'],
  ['ready', 'start', "I'm ready"],
  ['continue', 'next', 'go on', 'ok'],
  ['next', 'continue', 'go on'],
  ['accept', 'yes', 'agree', 'take it'],
  ['decline', 'no', 'refuse', 'reject'],
  ['end turn', 'done', 'finish', 'pass'],
  ['guess', 'try', 'enter'],
  ['submit', 'enter', 'send', 'confirm'],
];

const starts = (t: string, v: string) =>
  t === v || (t.startsWith(v) && /^[\s,:.!]/.test(t.slice(v.length)));
const clean = (t: string) => t.toLowerCase().trim();

/** Whether a view shows cards or tiles to draw. */
export const hasCards = (parts: Part[]) =>
  parts.some(
    (p) =>
      p.kind === 'hand' ||
      p.kind === 'table' ||
      ((p.kind === 'grid' || p.kind === 'track') && p.cells.some((c) => c?.card)) ||
      (p.kind === 'scene' && p.shapes.some((s) => 'card' in s)),
  );

const DRAWN =
  /\b(line|lines|edge|side|wall|bridge|fence|border|boundary|path|route|river|loop|box|square|circle|shape|curve|stroke|mark|cross|plot|outline|between|across|from \w+ to)\b/;
const TAKEN =
  /\b(card|cards|tile|tiles|deck|stock|pile|domino|dominoes|boneyard|bag|letter|token)\b/;
const TIED =
  /\b(offer|propose|accept|agree to|claim|decline|refuse|reject|take)( a| the| this)? draw\b|^draw offer/;

/** What "draw" means in `t`: taking a card, marking a line, or a tie. */
function drawSense(t: string, cards = true): 'card' | 'line' | 'tie' | undefined {
  if (TIED.test(t)) return 'tie';
  if (!starts(t, 'draw')) return;
  if (TAKEN.test(t)) return 'card';
  if (DRAWN.test(t)) return 'line';
  return cards ? 'card' : 'line';
}

const FOLDED =
  /\b(over|up|down|left|right|across|back|inward|inwards|outward|outwards|onto|along|in half|in two|paper|sheet|page|map|cloth|napkin|edge|side|corner|flap|crease|row|rows|column|columns|strip|panel|square|squares|top|bottom)\b/;
const QUITS = /\b(hand|cards?|bet|round|pot|deal|game|match|dare)\b/;

/**
 * Whether "fold" in `t` bends something over, as paper does. A bare "Fold"
 * gives up a hand of cards, even where the view shows no cards.
 */
const bends = (t: string) => starts(t, 'fold') && FOLDED.test(t) && !QUITS.test(t);

function verbOf(text: string, cards = true): MiniIcon | undefined {
  const t = clean(text);
  if (bends(t)) return 'move';
  const sense = drawSense(t, cards);
  if (sense === 'line') return 'place';
  if (sense === 'tie') return /^(decline|refuse|reject)/.test(t) ? 'pass' : 'yes';
  if (/^(go |move |slide |shift )?(up|down|left|right)\b/.test(t))
    return t.match(/up|down|left|right/)![0] as MiniIcon;
  // "Keep 5 and bank 200" is about banking.
  const then = t.split(/ and |, then /)[1];
  if (then && starts(t, 'keep')) {
    const later = verbOf(then);
    if (later) return later;
  }
  if (/\band (capture|take|captures)\b|\bcaptures?\b|\btakes\b/.test(t)) return 'attack';
  let best: [MiniIcon, number] | undefined;
  for (const [icon, verbs] of VERBS)
    for (const v of verbs) if (starts(t, v) && v.length > (best?.[1] ?? 0)) best = [icon, v.length];
  return best?.[0];
}

/** Other common words for what `text` says. `cards` is whether the view has any. */
export function commonAliases(text: string, cards = true): string[] {
  const t = clean(text);
  if (drawSense(t, cards) === 'line') return ['add', 'place', 'mark'];
  if (bends(t)) return [];
  const find = (s: string) =>
    ALIKE.filter(([v]) => starts(s, v)).sort((a, b) => b[0].length - a[0].length)[0];
  const then = t.split(/ and |, then /)[1];
  const hit = (then && starts(t, 'keep') && find(then)) || find(t);
  return hit ? hit.slice(1) : [];
}

export interface Doing {
  /** What the action is called, and the name of its move. */
  label: string;
  move?: string;
  from?: Part;
  to?: Part;
  way?: MiniIcon;
  takes?: boolean;
  input?: 'pick' | 'enter' | 'range';
  /** Whether the view has cards to draw. */
  cards?: boolean;
}

/** The kind of action something most likely is. */
export function iconOf(d: Doing): MiniIcon {
  const board = d.to?.kind === 'grid' || d.to?.kind === 'track';
  const cards = d.cards !== false && !(board && !hasCards([d.to!]));
  const sense = drawSense(clean(d.label), cards);
  const named = bends(clean(d.label))
    ? 'move'
    : d.move
      ? verbOf(
          d.move.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' '),
          sense ? sense === 'card' : cards,
        )
      : undefined;
  const said = verbOf(d.label, cards);
  if (d.input === 'range') return said === 'bid' || named === 'bid' ? 'bid' : 'number';
  if (d.input === 'enter')
    return d.to?.kind === 'keys' &&
      (d.to.layout === 'digits' || d.to.keys.every((k) => /^\d+$/.test(k.key)))
      ? 'number'
      : 'word';
  if (d.input === 'pick') return said ?? named ?? 'choose';
  if (d.takes) return 'attack';
  if (d.from) {
    if (said === 'attack' || named === 'attack' || (board && starts(clean(d.label), 'take')))
      return 'attack';
    if (d.from.kind === 'hand')
      return said === 'discard' || named === 'discard' ? 'discard' : 'card';
    if (said && said !== 'move' && said !== 'place') return said;
    return d.way ?? 'move';
  }
  if (d.to?.kind === 'hand') return said === 'discard' || named === 'discard' ? 'discard' : 'card';
  if (board)
    return said && said !== 'place' && said !== 'choose'
      ? said
      : starts(clean(d.label), 'drop')
        ? 'place'
        : (named ?? 'place');
  if (d.to?.kind === 'dice') return said ?? named ?? 'keep';
  if (said && !(said === 'choose' && named)) return said;
  if (named) return named;
  if (numberIn(d.label.trim()) !== undefined) return 'number';
  return 'choose';
}

const TRAVELS = new Set<MiniIcon>(['move', 'up', 'down', 'left', 'right', 'attack']);

/** Whether a move between two targets carries something from one to the other. */
export const travels = (icon: MiniIcon, label: string) =>
  TRAVELS.has(icon) && !/^(place|put|set|lay|add|drop)\b/.test(clean(label));

/** Whether landing on `z` from `a` looks like taking another side's piece. */
export function takes(parts: Part[], a: number, z: number, me: Seat): boolean {
  const at = (t: number) => {
    const p = parts[Math.floor(t / SPAN)];
    return p?.kind === 'grid' || p?.kind === 'track' ? p.cells[t % SPAN] : null;
  };
  const from = at(a)?.piece;
  const c = at(z);
  const to = c?.faint ? undefined : c?.piece;
  if (!from || !to) return false;
  if (to.seat !== undefined) return to.seat !== (from.seat ?? me) && from.seat !== undefined;
  return !!from.tone && !!to.tone && from.tone !== to.tone;
}
