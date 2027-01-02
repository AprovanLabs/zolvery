// Says in words what a mini view shows and what can be done in it.

import type { Move, Seat } from '../../api';
import type { MiniIcon } from '../../mini';
import type { MiniCues } from '../../mini/areas';
import { slotPlace } from '../../mini/places';
import { cardName } from '../../play/cards';
import { dominoName } from '../../play/dominoes';
import type { Accent } from '../../ui/pieces';
import { answerSpec, type MiniAnswerSpec } from './answer';
import { warn } from './caution';
import {
  type Cell,
  EDGE,
  type Face,
  faceName,
  fillMove,
  INNER,
  isColor,
  MENU,
  MINI_LIMITS,
  type MiniShown,
  type Part,
  PER_PILE,
  type Pick,
  type PickSet,
  type Piece,
  type Pile,
  SPAN,
  type Stat,
  type Tap,
  type Words,
} from './check';
import {
  cellFacts,
  cellValue,
  colorOf,
  commonAliases,
  extremes,
  faceFacts,
  faceValue,
  hasCards,
  heading,
  iconOf,
  isSign,
  numberIn,
  outlying,
  pieceColor,
  placeOf,
  takes,
  travels,
} from './facts';
import type { MiniFrame } from './layout';
import {
  arranged,
  entered,
  enterLabel,
  enterMove,
  freePlaces,
  groupsMove,
  groupsOf,
  type MiniHeld,
  offers,
  orderOf,
  pickedOf,
  pickMove,
  picksNow,
  reach,
  suggested,
  swapDraft,
  toolOf,
} from './select';

type Of<K extends Part['kind']> = Extract<Part, { kind: K }>;

/** Words for one thing, with every name filled in. */
export interface MiniWords {
  label: string;
  /** Facts the game gives, read after the label. */
  about?: string[];
  aliases?: string[];
  /** The kind of action. Every action has one. */
  icon?: MiniIcon;
  value?: number;
  /**
   * Facts worked out from the drawing, such as "top left corner" or "highest".
   * They help match what a player says and are left out of what is read aloud.
   */
  derived?: string[];
  /** True when the game gave no label and this one was worked out. */
  guessed?: true;
}

export type MiniState = 'chosen' | 'last' | 'won' | 'alert' | 'off' | 'out' | 'kept';

/** One thing in a part. */
export interface MiniThing extends MiniWords {
  /** The target it stands for, when it is one. */
  target?: number;
  /** The piece on it, for cells and places. */
  piece?: MiniWords;
  /** Whose it is. */
  seat?: Seat;
  /** Row and column as drawn, from 0. */
  at?: [number, number];
  state?: MiniState[];
  /** Whether some move uses it. */
  live?: true;
}

export interface MiniGroup extends MiniWords {
  id: string;
  kind: Part['kind'];
  things: MiniThing[];
}

/**
 * Something the player can do. `move` plays at once, `open` leads to the full
 * game, and the rest take input: see `miniInputMove`.
 */
export interface MiniAction extends MiniWords {
  kind: 'move' | 'open' | 'pick' | 'enter' | 'range' | 'answer';
  targets: number[];
  move?: Move;
  /** For `pick`, `enter`, and `range`: the bounds of the input. */
  min?: number;
  max?: number;
  step?: number;
  /** For `enter`, the keys that may be used. */
  keys?: string[];
  once?: true;
  /** Which pick or part the input belongs to. */
  of?: number;
  /** Why this move needs a yes first. */
  caution?: string;
  /** For `answer`: what it takes. `miniSession().answer()` turns a value into moves. */
  answer?: MiniAnswerSpec;
  /** A step toward a move, taken at once. */
  quick?: true;
}

export interface MiniSide extends MiniWords {
  seat: Seat;
  score?: number;
  turn?: true;
  won?: true;
}

/** A whole moment in words, apart from any layout. */
export interface MiniDescription extends MiniWords {
  /** Whose turn it is or how it ended. */
  turn: string;
  prompt?: string;
  /** Turn, prompt, summary, and scores in one line, as a screen reader hears them. */
  status: string;
  sides: MiniSide[];
  unit?: string;
  score?: string;
  groups: MiniGroup[];
  actions: MiniAction[];
  cues?: MiniCues;
}

/** Fills in the names a prompt stands for. */
export function nameSeats(text: string, me: Seat, names: readonly string[], upper = true): string {
  const out = text.replace(
    /\{(\d{1,2})('s)?(?::([^|{}]*)\|([^{}]*))?\}/g,
    (all, n, own, mine, theirs, at) => {
      const seat = +n;
      if (seat >= names.length) return all;
      if (mine !== undefined) return seat === me ? mine : theirs;
      if (seat !== me) return names[seat] + (own ?? '');
      const first = at === 0 || /[.!?]\s*$/.test(text.slice(0, at));
      return (first ? 'You' : 'you') + (own ? 'r' : '');
    },
  );
  return upper ? out.replace(/^(.)/, (c) => c.toUpperCase()) : out;
}

/** Sentences one after another, with a full stop only where one has no ending of its own. */
export const sentences = (all: readonly (string | false | null | undefined)[]) =>
  all
    .filter((s): s is string => !!s)
    .reduce((out, s) => (!out ? s : `${out}${/[.!?…]["'”’)]?$/.test(out) ? ' ' : '. '}${s}`), '');

const join = (...l: (string | false | undefined | null)[]) => l.filter(Boolean).join(', ');
const uniq = (...l: (readonly (string | false | undefined | null)[] | undefined)[]) => [
  ...new Set(l.flatMap((x) => (x ?? []).filter((y): y is string => !!y))),
];
const some = <K extends string>(k: K, l: string[]) =>
  (l.length ? { [k]: l } : {}) as { [P in K]?: string[] };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const low = (t: string) =>
  /^[A-Z][a-z]/.test(t) && !/^(You|Computer|Bot)\b/.test(t)
    ? t.charAt(0).toLowerCase() + t.slice(1)
    : t;
const spelled = (id: string) =>
  id
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[-_]+/g, ' ')
    .toLowerCase()
    .trim();
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

const STATE: Record<MiniState, string> = {
  chosen: 'chosen',
  last: 'last move',
  won: 'winning',
  alert: 'in danger',
  off: 'unavailable',
  out: 'out',
  kept: 'kept',
};

/** Everything about a thing in one line, for a screen reader. */
export const spoken = (w: MiniWords & { state?: MiniState[] }) =>
  join(w.label, ...(w.state ?? []).map((s) => STATE[s]), ...(w.about ?? []));

/** The words given for something, with the name of its kind when it has none. */
const named = (a: Words | undefined) => a?.label ?? a?.kind;

const GROUP: Record<Part['kind'], string> = {
  grid: 'Board',
  track: 'Board',
  hand: 'Your hand',
  table: 'Table',
  dice: 'Dice',
  choices: 'Choices',
  stats: 'Status',
  keys: 'Keys',
  roster: 'Players',
  scene: 'Scene',
  groups: 'Groups',
};

/** Picks of a `groups` part are numbered after every other pick. */
const GROUPS_OF = MINI_LIMITS.picks;
/** Most suggested sets of free picks in one description. */
const SUGGESTED = 60;
/** Most single swaps offered at once. */
const SWAPS = 45;
const groupName = (p: Of<'groups'>, k: number) =>
  named(p.groups[k].a11y) ?? p.groups[k].label ?? `group ${k + 1}`;

export interface Teller {
  name(seat: Seat): string;
  fill(text: string): string;
  /** The words for target `t`. */
  thing(t: number): MiniThing;
  /** The one line a screen reader says for target `t` now. */
  say(t: number): string;
  group(p: Part): MiniWords;
  stat(s: Stat): MiniThing;
  face(f: Face): MiniWords;
  play(p: Of<'table'>, seat: Seat): MiniThing;
  total(p: Of<'dice'>): MiniThing;
  action(t: Tap): MiniWords;
  /** The words given in `a`, or `guess` when they hold no label. */
  words(a: Words | undefined, guess: string, more?: Words): MiniWords;
  range(g: NonNullable<Of<'choices'>['range']>, v: number): string;
  /** Cells of one column that make the same move, by cell. */
  columns(i: number): Map<number, number[]>;
}

/** Works out the words for everything in `s`. */
export function teller(
  s: MiniShown,
  held: MiniHeld,
  me: Seat,
  names: readonly string[],
  o: { derive?: boolean; accent?: Accent } = {},
): Teller {
  const name = (seat: Seat) => (seat === me ? 'You' : (names[seat] ?? `Player ${seat + 1}`));
  const whose = (seat: Seat) => (seat === me ? 'your' : `${name(seat)}'s`);
  const fill = (t: string) => nameSeats(t, me, names);
  const soft = (t: string) => (names.some((n) => n && t.startsWith(n)) ? t : low(t));
  const r = reach(s, held);
  const cards = hasCards(s.parts);

  const plain = (t: string) => nameSeats(t, me, names, false);
  const derived = (l: () => (string | false | undefined)[]) =>
    o.derive ? some('derived', uniq(l())) : {};
  const valued = (value: number | undefined) => (value === undefined ? {} : { value });

  const words = (a: Words | undefined, guess: string, more?: Words): MiniWords => {
    const label = named(a) ?? named(more);
    const icon = a?.icon ?? more?.icon;
    return {
      label: label ? fill(label) : guess,
      ...some('about', uniq(a?.about, more?.about).map(plain)),
      ...some('aliases', uniq(a?.aliases, more?.aliases).map(plain)),
      ...(icon ? { icon } : {}),
      ...valued(a?.value ?? more?.value),
      ...(label ? {} : { guessed: true as const }),
    };
  };
  /** Words that add to a name already shown. */
  const beside = (a: Words | undefined): Words | undefined =>
    a && { ...a, label: undefined, kind: undefined, about: uniq([a.label ?? a.kind], a.about) };

  const face = (f: Face | null | undefined): MiniWords => {
    if (!f) return words(undefined, 'Empty');
    const guess = f.back
      ? 'Hidden card'
      : f.card
        ? join(cardName(f.card), f.sub)
        : f.domino
          ? dominoName(f.domino)
          : join(f.label ?? (f.art ? cap(spelled(f.art)) : f.mark && cap(f.mark)) ?? 'Card', f.sub);
    const a = f.a11y;
    const kind = a?.kind && !a.label && !f.card && !f.domino && !f.back;
    return {
      ...words(a, guess, { value: faceValue(f) }),
      ...(kind ? { label: join(fill(a.kind!), f.sub) } : {}),
      ...derived(() => faceFacts(f, o.accent)),
    };
  };

  const piece = (p: Piece, count?: number, sign = false): MiniWords => {
    const n = count ?? p.stones;
    const kindName = p.a11y?.label ? undefined : p.a11y?.kind;
    const what =
      (kindName && plain(kindName)) ??
      p.label ??
      (p.art
        ? spelled(p.art)
        : (p.mark ?? (p.stones !== undefined ? 'stone' : (p.shape ?? 'piece'))));
    const body = n !== undefined && n !== 1 ? plural(n, what) : what;
    const kind = p.crowned ? `crowned ${body}` : body;
    const owner =
      p.seat !== undefined
        ? `${whose(p.seat)} `
        : !sign && (p.tone === 'light' || p.tone === 'dark' || isColor(p.tone))
          ? `${p.tone} `
          : '';
    const w = words(p.a11y, cap(owner + kind), { value: n });
    return {
      ...w,
      ...(kindName ? { label: cap(owner + kind) } : {}),
      ...derived(() => [!sign && pieceColor(p)]),
    };
  };

  const states = (t: number | undefined, ...l: (MiniState | false | undefined)[]) => {
    const out = l.filter((x): x is MiniState => !!x);
    if (t !== undefined && r.held.has(t) && !out.includes('chosen')) out.unshift('chosen');
    return {
      ...(t !== undefined ? { target: t } : {}),
      ...(out.length ? { state: out } : {}),
      ...(t !== undefined && r.used.has(t) ? { live: true as const } : {}),
    };
  };

  const cell = (
    c: Cell | null,
    where: string,
    t: number,
    more: (string | false | undefined)[] = [],
    accent = o.accent,
  ): MiniThing => {
    const a = c?.a11y;
    const given = a?.label ? a : c?.label ? { ...beside(a), label: c.label } : a;
    const p = c?.piece ? piece(c.piece, c.count, isSign(c)) : c?.card && face(c.card);
    const inside = join(
      !a?.label && a?.kind && plain(a.kind),
      p && (p.guessed || !(c?.piece ?? c?.card)?.a11y?.label ? soft(p.label) : p.label),
      c?.text,
      c?.note,
      c?.art && spelled(c.art),
      !p && c?.count !== undefined && String(c.count),
      typeof c?.tint === 'number' && c.tint !== c.piece?.seat && whose(c.tint),
      isColor(c?.tint) && c.tint,
    );
    const w = words(
      given && { ...given, kind: undefined },
      join(where, inside || 'empty'),
      p && { about: p.about, aliases: p.aliases, value: cellValue(c) },
    );
    return {
      ...w,
      ...valued(cellValue(c)),
      ...derived(() => [...more, ...cellFacts(c, accent)]),
      ...(p ? { piece: p } : {}),
      ...owned(c?.piece?.seat ?? (typeof c?.tint === 'number' ? c.tint : undefined)),
      ...states(t, c?.last && 'last', c?.won && 'won', c?.alert && 'alert'),
    };
  };
  const owned = (seat: Seat | undefined) => (seat !== undefined ? { seat } : {});

  const stat = (x: Stat): MiniThing => {
    const n = x.pips?.length ?? Math.round(x.of ?? 0);
    const v =
      x.value !== undefined
        ? x.value + (x.of !== undefined ? ` of ${x.of}` : '')
        : x.look === 'pips'
          ? `${x.pips?.filter((q) => q != null).length ?? 0} of ${n}`
          : (x.mark ?? (x.art ? spelled(x.art) : ''));
    const seat = typeof x.tone === 'number' ? x.tone : undefined;
    return {
      ...words(x.a11y, cap([x.label, v].filter(Boolean).join(' ')) || 'Status', {
        value: x.n,
      }),
      ...(seat !== undefined ? { seat } : {}),
    };
  };

  const pile = (p: Of<'table'>, q: Pile, j: number, t: number): MiniThing => {
    const cards = q.cards ?? (q.card ? [q.card] : []);
    const top = cards[cards.length - 1];
    const rows = p.look === 'rows';
    const head =
      (!q.a11y?.label && q.a11y?.kind && fill(q.a11y.kind)) ||
      q.label ||
      (q.seat !== undefined
        ? q.seat === me
          ? 'Your pile'
          : `${name(q.seat)}'s pile`
        : rows
          ? `Row ${j + 1}`
          : '');
    const shown = rows && cards.length ? cards.map((f) => face(f).label) : [face(top).label];
    const count = q.count !== undefined && q.count !== cards.length ? plural(q.count, 'card') : '';
    const value = numberIn(q.value) ?? q.count ?? (rows ? undefined : faceValue(top));
    const w = words(
      q.a11y && { ...q.a11y, kind: undefined },
      join(head, q.value, ...shown, count),
      {
        ...(rows
          ? {}
          : { about: top?.a11y?.about, aliases: top?.a11y?.aliases, icon: top?.a11y?.icon }),
        value,
      },
    );
    return {
      ...w,
      ...derived(() => (rows ? [] : faceFacts(top, o.accent))),
      ...(q.seat !== undefined ? { seat: q.seat } : {}),
      ...states(t, q.won && 'won', q.dim && 'off'),
    };
  };

  const merged = new Map<number, Map<number, number[]>>();
  const columns = (i: number) => {
    let out = merged.get(i);
    if (out) return out;
    out = new Map();
    merged.set(i, out);
    const p = s.parts[i];
    if (p?.kind !== 'grid') return out;
    const byMove = new Map<string, number[]>();
    for (const t of s.taps) {
      if (t.path.length !== 1 || Math.floor(t.path[0] / SPAN) !== i || !t.move || t.tool) continue;
      const key = JSON.stringify(t.move);
      byMove.set(key, [...(byMove.get(key) ?? []), t.path[0] % SPAN]);
    }
    for (const list of byMove.values())
      if (list.length > 1 && list.every((j) => j % p.cols === list[0] % p.cols))
        for (const j of list) out.set(j, list);
    return out;
  };

  const place = (p: Of<'track'>, j: number) =>
    j < p.cells.length
      ? (p.cells[j]?.a11y?.label ?? p.cells[j]?.label ?? `place ${j + 1}`)
      : `point ${j - p.cells.length + 1}`;

  const known = new Map<number, MiniThing>();
  const thing = (t: number): MiniThing => {
    let out = known.get(t);
    if (!out) {
      out = find(t);
      const p = s.parts[Math.floor(t / SPAN)];
      if (o.derive && p && p.kind !== 'keys')
        out = { ...out, ...some('derived', uniq(placeOf(p, t % SPAN), out.derived)) };
      known.set(t, out);
    }
    return out;
  };
  const find = (t: number): MiniThing => {
    const p = s.parts[Math.floor(t / SPAN)];
    const j = t % SPAN;
    const none = (): MiniThing => ({ ...words(undefined, 'Here'), ...states(t) });
    if (t === MENU) return { ...words(undefined, 'More actions'), ...states(t) };
    if (t > MENU && t < 9100) {
      const k = s.picks.find((x) => x.submit === t);
      const l = r.labels.get(t) ?? k?.label?.replace(/\s*\{n\}\s*/, ' ').trim();
      return { ...words(undefined, l || 'Done'), ...states(t) };
    }
    switch (p?.kind) {
      case 'grid': {
        const k = p.flip ? p.cells.length - 1 - j : j;
        const at: [number, number] = [Math.floor(k / p.cols), k % p.cols];
        const region = p.regions?.[j];
        const c = p.cells[j] ?? null;
        const where = join(
          `Row ${at[0] + 1}, column ${at[1] + 1}`,
          region !== undefined && region >= 0 && `region ${region + 1}`,
        );
        const clue = (l: string[] | undefined, k: number, of: string) =>
          l?.[k] ? `${of} clue ${l[k]}` : undefined;
        const [row, col] = [Math.floor(j / p.cols), j % p.cols];
        const more = o.derive
          ? [
              region !== undefined && region >= 0 && !!c?.a11y?.label && `region ${region + 1}`,
              // Beside a single row or column, a clue is only a caption for its cell.
              p.cols > 1 && clue(p.clues?.left ?? p.clues?.right, row, 'row'),
              p.rows > 1 && clue(p.clues?.top ?? p.clues?.bottom, col, 'column'),
            ]
          : [];
        return { ...cell(c, where, t, more, p.accent ?? o.accent), at };
      }
      case 'track': {
        if (j < EDGE)
          return cell(p.cells[j] ?? null, `Place ${j + 1}`, t, [], p.accent ?? o.accent);
        const l = p.links[j - EDGE];
        if (!l) return none();
        const tone = p.drawn?.[j - EDGE];
        const seat = typeof tone === 'number' ? tone : undefined;
        return {
          ...words(
            p.linkA11y?.[j - EDGE] ?? undefined,
            join(
              `Line from ${place(p, l[0])} to ${place(p, l[1])}`,
              seat !== undefined && whose(seat),
            ),
          ),
          ...(seat !== undefined ? { seat } : {}),
          ...states(t),
        };
      }
      case 'hand': {
        const f = p.cards[j];
        return f ? { ...face(f), ...states(t, f.on && 'chosen', f.dim && 'off') } : none();
      }
      case 'table': {
        if (j >= INNER) {
          const q = p.piles[Math.floor((j - INNER) / PER_PILE)];
          const f = q?.cards?.[(j - INNER) % PER_PILE];
          return f
            ? { ...face(f), ...states(t, f.on && 'chosen', (f.dim || q.dim) && 'off') }
            : none();
        }
        return p.piles[j] ? pile(p, p.piles[j], j, t) : none();
      }
      case 'dice': {
        const v = p.dice[j];
        if (v === undefined) return none();
        const guess =
          p.look === 'lots' || p.look === 'sticks'
            ? `${p.look === 'lots' ? 'Lot' : 'Stick'} ${j + 1}, ${v ? 'marked' : 'blank'}`
            : `Die showing ${v}`;
        const counts = p.look === 'pips' || p.look === 'numbers';
        return {
          ...words(undefined, guess, counts ? { value: v } : undefined),
          ...(p.seat !== undefined ? { seat: p.seat } : {}),
          ...states(t, p.kept.includes(j) && 'kept', p.dim.includes(j) && 'off'),
        };
      }
      case 'choices': {
        const c = p.items[j];
        if (!c) return none();
        const now = r.labels.get(t);
        const kind = !now && !c.a11y?.label && c.a11y?.kind;
        const w = words(now ? { ...c.a11y, label: now } : c.a11y, join(c.label, c.value, c.sub), {
          value: numberIn(c.value) ?? numberIn(c.label),
        });
        if (kind) w.label = join(fill(kind), c.value, c.sub);
        const on = !!c.on || (!!p.tool && c.id === toolOf(s, held));
        return {
          ...w,
          ...(c.seat !== undefined ? { seat: c.seat } : {}),
          ...states(t, on && 'chosen', c.off && 'off'),
        };
      }
      case 'stats':
        return p.items[j] ? { ...stat(p.items[j]), ...states(t) } : none();
      case 'keys': {
        const k = p.keys[j];
        return k
          ? { ...words(k.a11y, join(k.key.toUpperCase(), k.sub)), ...states(t, k.off && 'off') }
          : none();
      }
      case 'roster': {
        const q = p.players[j];
        return q
          ? {
              ...words(q.a11y, join(name(q.seat), q.tag), {
                value: numberIn(q.tag?.match(/^(\d{1,6})\b/)?.[1]),
              }),
              seat: q.seat,
              ...states(t, q.on && 'chosen', q.out && 'out'),
            }
          : none();
      }
      case 'scene': {
        const q = p.spots[j];
        if (!q) return none();
        const under = q.card === undefined ? undefined : p.shapes[q.card];
        if (under && 'card' in under) {
          const f = under.card;
          const w = face(f);
          const own = words(q.a11y, q.label);
          const plainName = q.label === faceName(f);
          return {
            ...w,
            label: q.a11y?.label ? own.label : plainName ? w.label : q.label,
            ...some('about', uniq(own.about, w.about)),
            ...some('aliases', uniq(own.aliases, w.aliases)),
            ...(own.icon ? { icon: own.icon } : {}),
            ...valued(own.value),
            ...states(t, f.on && 'chosen', f.dim && 'off'),
          };
        }
        return { ...words(q.a11y, q.label), ...states(t) };
      }
      case 'groups': {
        const x = p.items[j];
        if (!x) return none();
        const w = words(x.a11y, x.label, { value: numberIn(x.label) });
        const at = orderOf(p, held).indexOf(j);
        const of = groupsOf(p);
        const k = of[at];
        const where =
          p.groups.length > 1
            ? `in ${plain(groupName(p, k))}`
            : p.ordered
              ? `place ${at + 1} of ${p.items.length}`
              : '';
        return {
          ...w,
          ...some('about', uniq([where, x.fixed && p.move && 'stays put'], w.about)),
          ...states(t),
        };
      }
      default:
        return none();
    }
  };

  const kindOf = (t: number) => s.parts[Math.floor(t / SPAN)]?.kind;
  const toolName = (id: string) => {
    for (const [i, p] of s.parts.entries())
      if (p.kind === 'choices' && p.tool) {
        const k = p.items.findIndex((c) => c.id === id);
        if (k >= 0) return thing(i * SPAN + k).label;
      }
    return id;
  };
  const where = (t: number) => {
    const i = Math.floor(t / SPAN);
    const p = s.parts[i];
    const x = thing(t);
    if (p?.kind === 'grid' && columns(i).has(t % SPAN)) {
      const c = p.cells[t % SPAN];
      return c?.label && !c.a11y?.label
        ? c.label
        : c?.a11y?.label
          ? fill(c.a11y.label)
          : `Column ${x.at![1] + 1}`;
    }
    return x.label;
  };
  const lower = (t: number) => (thing(t).guessed ? soft(where(t)) : where(t));

  // Moves without arguments that many targets make alike belong to none of them.
  let anywhere: Set<string> | undefined;
  const spread = (tap: Tap) => {
    if (!anywhere) {
      const count = new Map<string, number>();
      for (const t of s.taps)
        if (t.path.length === 1 && t.move && t.move[1] == null)
          count.set(t.move[0], (count.get(t.move[0]) ?? 0) + 1);
      anywhere = new Set([...count].flatMap(([k, n]) => (n > 1 ? [k] : [])));
    }
    return tap.path.length === 1 && !!tap.move && tap.move[1] == null && anywhere.has(tap.move[0]);
  };

  const action = (tap: Tap): MiniWords => {
    const [a] = tap.path;
    const z = tap.path[tap.path.length - 1];
    let guess: string;
    if (tap.path.length > 1) {
      const from = thing(a);
      const what =
        from.piece && from.guessed
          ? `${soft(from.piece.label)} (${soft(
              from.label
                .split(', ')
                .slice(0, kindOf(a) === 'grid' ? 2 : 1)
                .join(', '),
            )})`
          : lower(a);
      guess = `Move ${what} to ${tap.path.slice(1).map(lower).join(', then ')}`;
    } else {
      const k = kindOf(z);
      const x = where(z);
      guess =
        k === 'choices'
          ? x
          : k === 'hand'
            ? `Play ${lower(z)}`
            : k === 'grid' || k === 'track' || k === 'scene'
              ? `Play ${lower(z)}`
              : `Choose ${lower(z)}`;
    }
    const partOf = (t: number) => s.parts[Math.floor(t / SPAN)];
    const far = tap.path.length > 1;
    const caught = far && takes(s.parts, a, z, me);
    if (caught && tap.path.length === 2) {
      const from = thing(a);
      const to = thing(z);
      if (from.piece && from.guessed && to.piece && to.guessed)
        guess = `Capture ${soft(to.piece.label)} at ${soft(
          to.label
            .split(', ')
            .slice(0, kindOf(z) === 'grid' ? 2 : 1)
            .join(', '),
        )} with ${soft(from.piece.label)}`;
    }
    if (a === MENU) guess = tap.label ?? 'Choose';
    else if (tap.label)
      guess = far
        ? `${guess}: ${tap.label}`
        : kindOf(z) === 'choices'
          ? tap.label
          : `${where(z)}: ${tap.label}`;
    else if (tap.tool) guess = `${toolName(tap.tool)}: ${lower(z)}`;
    if (tap.open) guess = `Open the full game: ${lower(z)}`;
    const end = thing(z);
    const start = thing(a);
    // A kind of action named for a move keeps the words that tell moves apart.
    const kind = tap.a11y?.label ? undefined : tap.a11y?.kind;
    const given = kind ? { ...tap.a11y, kind: undefined } : tap.a11y;
    const w = words(given, kind && a !== MENU ? `${fill(kind)}: ${lower(z)}` : guess);
    if (kind) delete w.guessed;
    const lead = far ? start : end;
    const loose = spread(tap);
    const value = w.value ?? (loose ? undefined : far ? (start.value ?? end.value) : end.value);
    if (!o.derive) return { ...w, ...valued(value) };

    const verb = tap.label && kindOf(z) !== 'choices' ? tap.label : w.label;
    const way = far ? heading(s.parts, a, z) : {};
    const icon =
      w.icon ??
      (far ? start.icon : end.icon) ??
      iconOf({
        label: verb,
        move: tap.move?.[0],
        from: far ? partOf(a) : undefined,
        to: partOf(z),
        way: way.icon,
        takes: caught,
        cards,
      });
    const i = Math.floor(z / SPAN);
    const part = partOf(z);
    const column = !far && part?.kind === 'grid' && columns(i).has(z % SPAN);
    const facts = (x: MiniThing) => [
      ...(x.about ?? []),
      ...(x.derived ?? []),
      ...(x.state ?? []).map((k) => STATE[k]),
    ];
    const told = (x: MiniThing) => !w.label.toLowerCase().includes(x.label.toLowerCase());
    const goes = far && travels(icon, w.label);
    const all =
      a === MENU || loose
        ? []
        : column
          ? [`column ${end.at![1] + 1}`, ...slotPlace(end.at![1], (part as Of<'grid'>).cols)]
          : far
            ? [
                goes && way.words,
                told(start) && `from ${start.label}`,
                told(end) && `to ${end.label}`,
                caught && `lands on ${end.piece?.label ?? 'another piece'}`,
                ...facts(start).map((f) => `from: ${f}`),
                ...facts(end),
              ]
            : [told(end) && end.label, ...facts(end)];
    return {
      ...w,
      ...some(
        'aliases',
        uniq(
          w.aliases,
          loose ? undefined : lead.aliases,
          far ? end.aliases : undefined,
          commonAliases(
            verb,
            cards && !(part?.kind === 'grid' || part?.kind === 'track')
              ? true
              : !!part && hasCards([part]),
          ),
        ),
      ),
      icon,
      ...valued(value),
      ...some(
        'derived',
        uniq(all).filter((f) => !w.about?.includes(f)),
      ),
    };
  };

  // What a single tap on each target would finish now.
  const path = held.path ?? [];
  const ending = new Map<number, Tap[]>();
  const tool = toolOf(s, held);
  for (const tap of s.taps) {
    if (tap.tool !== undefined && tap.tool !== tool) continue;
    const here = path.length
      ? tap.path.length === path.length + 1 && path.every((x, i) => tap.path[i] === x)
      : tap.path.length === 1;
    if (!here) continue;
    const t = tap.path[tap.path.length - 1];
    ending.set(t, [...(ending.get(t) ?? []), tap]);
  }

  const say = (t: number): string => {
    const x = thing(t);
    const i = Math.floor(t / SPAN);
    const column = !path.length && columns(i).has(t % SPAN);
    const own = column ? where(t) : spoken(x);
    const ends = ending.get(t) ?? [];
    const only =
      ends.length && ends.every((e) => JSON.stringify(e.move) === JSON.stringify(ends[0].move))
        ? ends[0]
        : null;
    if (only?.a11y) {
      const does = action(only);
      if (!named(only.a11y))
        return join(own, ...uniq(does.about).filter((f) => !x.about?.includes(f)));
      if (column) return spoken(does);
      // A move that names the thing says enough on its own.
      if (does.label.toLowerCase().includes(x.label.toLowerCase()))
        return spoken({ ...does, state: x.state, about: uniq(does.about, x.about) });
      return join(own, spoken(does));
    }
    const sub = picksNow(s, held).find((p) => p.submit === t);
    const extra =
      (sub && (pickMove(sub, pickedOf(s, held))?.a11y ?? sub.a11y)) ??
      (s.enter?.submit === t ? s.enter.a11y : undefined);
    return extra
      ? join(own, named(extra) && fill(named(extra)!), ...(extra.about ?? []).map(plain))
      : own;
  };

  return {
    name,
    fill,
    thing,
    say,
    action,
    face,
    words,
    columns,
    stat,
    group: (p) =>
      words(
        p.a11y ?? (p.kind === 'scene' && p.label ? { label: p.label } : undefined),
        p.kind === 'choices' && p.tool
          ? 'Tools'
          : p.kind === 'table' && p.trick
            ? 'Trick'
            : GROUP[p.kind],
      ),
    play: (p, seat) => {
      const f = p.trick?.findLast((q) => q.seat === seat)?.card;
      const w = face(f);
      return {
        ...w,
        label: `${name(seat)}: ${f ? w.label : 'no card'}`,
        seat,
        ...(p.winner === seat ? { state: ['won' as const] } : {}),
      };
    },
    total: (p) => ({
      ...words(
        undefined,
        p.seat !== undefined
          ? `${cap(whose(p.seat))} ${p.stale ? 'last ' : ''}throw: ${p.total}`
          : `Total ${p.total}`,
      ),
      ...(p.seat !== undefined ? { seat: p.seat } : {}),
    }),
    range: (g, v) => {
      const l = named(g.a11y) ? fill(named(g.a11y)!) : g.label;
      return join(
        l.includes('{n}') ? l.replace('{n}', String(v)) : `${l} ${v}`,
        ...(g.a11y?.about ?? []).map(plain),
      );
    },
  };
}

/** Whose turn it is, or how it ended. */
export function turnWords(f: MiniFrame, names: readonly string[], people = false): string {
  if (f.over) return f.verdict ? nameSeats(f.verdict, f.me, names) : 'Game over';
  if (f.turn.includes(f.me)) return 'Your turn';
  const other = f.turn[0];
  if (other === undefined) return 'Waiting';
  const who = names[other] ?? `Player ${other + 1}`;
  return people ? `${who}'s turn` : f.seats > 2 ? `${who} is thinking…` : 'Computer is thinking…';
}

/** Each seat's score in words. */
export function scoreWords(f: MiniFrame, names: readonly string[]): string {
  const s = f.shown;
  const unit = s.unit ? ` ${s.unit}` : '';
  if (s.scores && f.seats > 1 && !f.coop)
    return Array.from({ length: f.seats }, (_, k) => (f.me + k) % f.seats)
      .map((i) => `${i === f.me ? 'You' : (names[i] ?? `Player ${i + 1}`)} ${s.scores![i]}${unit}`)
      .join(', ');
  return s.score ?? (s.scores ? `${s.scores[f.me]}${unit}` : '');
}

function thingsOf(p: Part, i: number, tell: Teller, seats: number, me: Seat): MiniThing[] {
  const base = i * SPAN;
  const each = (n: number) => Array.from({ length: n }, (_, j) => tell.thing(base + j));
  switch (p.kind) {
    case 'grid': {
      const n = p.cells.length;
      const out = Array.from({ length: n }, (_, k) => (p.flip ? n - 1 - k : k))
        .filter((j) => !p.cells[j]?.off)
        .map((j) => tell.thing(base + j));
      for (const side of ['top', 'left', 'bottom', 'right'] as const) {
        const l = p.clues?.[side];
        if (!l) continue;
        const rows = side === 'left' || side === 'right';
        (p.flip ? l.slice().reverse() : l).forEach((c, k) => {
          if (c)
            out.push({
              label: `Clue for ${rows ? 'row' : 'column'} ${k + 1}: ${c}`,
              guessed: true,
            });
        });
      }
      return out;
    }
    case 'track':
      return [
        ...p.cells.flatMap((c, j) => (c?.off ? [] : [tell.thing(base + j)])),
        ...p.links.flatMap((_, e) => {
          const x = tell.thing(base + EDGE + e);
          return x.live || p.linkA11y?.[e] || p.drawn?.[e] != null ? [x] : [];
        }),
      ];
    case 'hand':
      return each(p.cards.length);
    case 'table':
      return [
        ...(p.trick ? Array.from({ length: seats }, (_, k) => tell.play(p, (me + k) % seats)) : []),
        ...(p.center ? [tell.stat(p.center)] : []),
        ...p.piles.flatMap((q, j) => [
          tell.thing(base + j),
          ...(q.cards ?? []).map((_, m) => tell.thing(base + INNER + j * PER_PILE + m)),
        ]),
      ];
    case 'dice':
      return [...each(p.dice.length), ...(p.total !== undefined ? [tell.total(p)] : [])];
    case 'choices':
    case 'stats':
    case 'groups':
      return each(p.items.length);
    case 'keys':
      return each(p.keys.length);
    case 'roster':
      return each(p.players.length);
    case 'scene':
      return [
        ...each(p.spots.length),
        ...p.shapes.flatMap((sh, n): MiniThing[] => {
          if ('card' in sh)
            return p.spots.some((q) => q.card === n) ? [] : [{ ...tell.face(sh.card) }];
          if ('art' in sh) return [];
          if ('piece' in sh) {
            const a = sh.piece.a11y;
            return named(a)
              ? [
                  {
                    ...tell.words(a, ''),
                    ...(sh.piece.seat !== undefined ? { seat: sh.piece.seat } : {}),
                  },
                ]
              : [];
          }
          return !p.spots.length && 'text' in sh.shape && sh.shape.text
            ? [{ label: sh.shape.text, guessed: true }]
            : [];
        }),
      ];
  }
}

/** Describes a moment of a game in words, for any way of playing that doesn't draw it. */
export function describeMini(
  f: MiniFrame,
  {
    names,
    people = false,
    accent,
  }: { names: readonly string[]; people?: boolean; accent?: Accent },
): MiniDescription {
  const s = f.shown;
  const held = f.still ? {} : f.held;
  const tell = teller(s, held, f.me, names, { derive: true, accent });
  const turn = turnWords(f, names, people);
  const said = f.said ?? s.prompt;
  const prompt = said ? tell.fill(said) : undefined;
  const own = tell.words;
  const score = scoreWords(f, names);
  const ranked = s.scores && f.seats > 1 && !f.coop ? extremes(s.scores) : [];
  const sides = Array.from({ length: f.seats }, (_, seat): MiniSide => {
    const a = s.sides[seat]?.a11y;
    const w = own(a && { ...a, label: undefined, kind: undefined }, tell.name(seat));
    const side = s.sides[seat];
    const color = side && (side.seat !== undefined || side.tone) ? pieceColor(side) : colorOf(seat);
    return {
      ...w,
      ...some('about', uniq([named(a) && nameSeats(named(a)!, f.me, names, false)], w.about)),
      ...some(
        'derived',
        uniq([
          f.seats > 1 && color,
          ranked[seat] && (ranked[seat]!.startsWith('high') ? 'highest score' : 'lowest score'),
        ]),
      ),
      seat,
      ...(s.scores ? { score: s.scores[seat] } : {}),
      ...(f.turn.includes(seat) ? { turn: true as const } : {}),
      ...(f.winners.includes(seat) ? { won: true as const } : {}),
    };
  });

  const actions: MiniAction[] = [];
  /** Which actions compare with one another. */
  const kin: string[] = [];
  const add = (a: MiniAction, k: string) => {
    actions.push(a);
    kin.push(k);
  };
  const cards = hasCards(s.parts);
  const finish = (
    w: MiniWords,
    d: Parameters<typeof iconOf>[0],
    more: (string | false | undefined)[] = [],
    also?: MiniWords,
  ): MiniWords => ({
    ...w,
    ...some('aliases', uniq(w.aliases, also?.aliases, commonAliases(d.label, cards))),
    icon: w.icon ?? also?.icon ?? iconOf({ ...d, cards }),
    ...some(
      'derived',
      uniq(w.derived, more, also?.about).filter((f) => !w.about?.includes(f)),
    ),
  });
  if (!f.over && !f.still && !f.watching && f.turn.includes(f.me) && offers(s)) {
    const seen = new Set<string>();
    // Of several ways to make one move, the one called Undo speaks for it.
    const undos = new Map<string, Tap>();
    const ways = new Map<string, number>();
    for (const t of s.taps) {
      if (!t.move) continue;
      const key = JSON.stringify(t.move);
      if (t.path.length === 1) ways.set(key, (ways.get(key) ?? 0) + 1);
      if (/^undo\b/i.test(named(t.a11y) ?? t.label ?? '')) undos.set(key, t);
    }
    // Undo then also answers to the names of the other controls, such as Clear.
    const also = new Map<string, string[]>();
    for (const t of s.taps) {
      if (!t.move || t.into || t.path.length !== 1) continue;
      const key = JSON.stringify(t.move);
      const by = undos.get(key);
      if (!by || by === t) continue;
      if (t.path[0] !== MENU && s.parts[Math.floor(t.path[0] / SPAN)]?.kind !== 'choices') continue;
      const w = tell.action(t);
      also.set(key, uniq(also.get(key), [w.label.toLowerCase()], w.aliases));
    }
    for (const t of s.taps) {
      if (t.into) continue;
      const key = JSON.stringify(t.move ?? t.path);
      if (seen.has(key)) continue;
      seen.add(key);
      const by = undos.get(key) ?? t;
      const loose = !!t.move && t.move[1] == null && t.path.length === 1 && ways.get(key)! > 1;
      const w = tell.action(by);
      const a: MiniAction = {
        ...w,
        ...some('aliases', uniq(w.aliases, also.get(key))),
        kind: t.move ? 'move' : 'open',
        targets: t.path[0] === MENU ? [] : t.path,
        ...(t.move ? { move: t.move } : {}),
        ...(t.quick ? { quick: true as const } : {}),
      };
      add(
        a,
        loose || by !== t
          ? 'loose'
          : `${Math.floor(t.path[0] / SPAN)}:${t.path.length > 1}:${t.move?.[0]}`,
      );
    }
    /** Words for input opened by taps, naming what was tapped unless the game did. */
    const after = (w: MiniWords, a: Words | undefined, path: number[] | undefined): MiniWords =>
      !path || a?.label
        ? w
        : { ...w, label: `${w.label} with ${path.map((t) => tell.thing(t).label).join(', ')}` };
    const later: (() => void)[] = [];
    let budget = SUGGESTED;
    const offer = (
      p: Pick,
      of: number,
      x: PickSet,
      does: MiniWords,
      verb: string,
      guess: boolean,
    ) => {
      const m = pickMove(p, x.set);
      if (!m) return;
      const key = JSON.stringify(m.move);
      if (seen.has(key)) return;
      const what = x.set.map((t) => tell.thing(t).label).join(', ');
      const head = x.label ?? (p.label && !p.after ? m.label! : does.label);
      const w = own(x.a11y, `${head}${what ? `: ${what}` : x.label ? '' : ': nothing'}`);
      if (guess) {
        if (budget <= 0 || actions.some((a) => a.label.toLowerCase() === w.label.toLowerCase()))
          return;
        budget--;
      }
      seen.add(key);
      add(
        {
          ...finish(
            w,
            { label: x.a11y?.label ?? x.label ?? verb, move: m.move[0], input: 'pick' },
            [what && !w.label.includes(what) && what, `${x.set.length} chosen`],
            does,
          ),
          kind: 'move',
          targets: [...(p.after ?? []), ...x.set],
          move: m.move,
        },
        `pick${of}`,
      );
    };
    s.picks.forEach((p, of) => {
      const button = tell.thing(p.submit);
      const does = after(own(p.a11y, button.label), p.a11y, p.after);
      const verb = p.a11y?.label ?? button.label;
      if (!p.sets) {
        add(
          {
            ...finish(does, { label: verb, move: p.move?.[0], input: 'pick' }, [
              `choose ${p.min === p.max ? p.min : `${p.min} to ${p.max}`}`,
            ]),
            kind: 'pick',
            targets: p.from,
            min: p.min,
            max: p.max,
            of,
          },
          `pick${of}`,
        );
        later.push(() => {
          for (const x of suggested(p)) offer(p, of, x, does, verb, !p.suggest);
        });
        return;
      }
      for (const x of p.sets) offer(p, of, x, does, verb, false);
    });
    const e = s.enter;
    const pad = e && s.parts[e.part];
    if (e && pad?.kind === 'keys') {
      const w = own(
        e.a11y,
        e.submit !== undefined ? tell.thing(e.submit).label : enterLabel(e, e.length),
      );
      add(
        {
          ...finish(w, { label: w.label, move: e.move[0], to: pad, input: 'enter' }, [
            e.min === e.length ? `${e.length} long` : `${e.min} to ${e.length} long`,
            e.once && 'each key once',
          ]),
          kind: 'enter',
          targets: pad.keys.flatMap((k, j) => (k.off ? [] : [e.part * SPAN + j])),
          keys: pad.keys.flatMap((k) => (k.off ? [] : [k.key])),
          min: e.min,
          max: e.length,
          ...(e.once ? { once: true as const } : {}),
        },
        'enter',
      );
    }
    s.parts.forEach((p, of) => {
      if (p.kind === 'groups' && p.move && p.draft) {
        const base = of * SPAN;
        const plan = groupsOf(p);
        const w = own(p.does, p.label);
        const move = groupsMove(p, orderOf(p, {}))!;
        seen.add(JSON.stringify(move));
        add(
          {
            ...finish(w, { label: w.label, move: move[0] }),
            kind: 'move',
            targets: [],
            move,
          },
          `groups${of}`,
        );
        const free = freePlaces(p);
        const swaps: [number, number, Move][] = [];
        for (const a of free)
          for (const b of free) {
            const m = b > a ? swapDraft(p, a, b) : null;
            if (m) swaps.push([a, b, m]);
          }
        if (swaps.length > SWAPS) {
          add(
            {
              ...finish({ label: 'Swap two', icon: 'swap' }, { label: 'Swap two' }, ['choose 2']),
              kind: 'pick',
              targets: free.map((x) => base + x),
              min: 2,
              max: 2,
              of: GROUPS_OF + of,
            },
            `swap${of}`,
          );
          return;
        }
        const called = (x: number) => {
          const t = tell.thing(base + x).label;
          return p.groups.length > 1 ? `${t} in ${groupName(p, plan[x])}` : t;
        };
        // Short drawn labels read better in a pair, when they tell the items apart.
        const brief = new Set(p.items.map((x) => x.label)).size === p.items.length;
        for (const [a, b, m] of swaps) {
          const [x, y] = [tell.thing(base + a).label, tell.thing(base + b).label];
          const [i, j] = brief ? [p.items[a].label, p.items[b].label] : [x, y];
          add(
            {
              label: `Swap ${i} and ${j}`,
              about: [`${called(a)} trades places with ${called(b)}`],
              ...some(
                'aliases',
                uniq([`swap ${j} and ${i}`], i !== x || j !== y ? [`swap ${x} and ${y}`] : []),
              ),
              icon: 'swap',
              kind: 'move',
              targets: [base + a, base + b],
              move: m,
            },
            `swap${of}`,
          );
        }
        return;
      }
      if (p.kind === 'groups' && p.move) {
        const free = freePlaces(p);
        if (!free.length) return;
        const base = of * SPAN;
        const plan = groupsOf(p);
        const how =
          p.groups.length > 1
            ? p.groups
                .map((_, k) => {
                  const n = free.filter((x) => plan[x] === k).length;
                  return n ? `${n} for ${groupName(p, k)}` : '';
                })
                .filter(Boolean)
                .join(', then ')
            : 'in order, first to last';
        const w = own(p.does, p.label === 'Done' ? 'Arrange' : p.label);
        const first = free.filter((x) => plan[x] === plan[free[0]]).length;
        add(
          {
            ...finish(
              {
                ...w,
                ...some('about', uniq([`choose in this order: ${how}`], w.about)),
              },
              { label: w.label, move: p.move[0], input: 'pick' },
              ['whatever is left stays where it is'],
            ),
            kind: 'pick',
            targets: free.map((x) => base + x),
            min: p.groups.length > 1 ? first : 1,
            max: free.length,
            of: GROUPS_OF + of,
          },
          `groups${of}`,
        );
        return;
      }
      if (p.kind !== 'choices' || !p.range) return;
      const g = p.range;
      const w = after(
        own(
          g.a11y,
          g.label.includes('{n}') && g.label !== '{n}'
            ? g.label.replace('{n}', `${g.min}–${g.max}`)
            : `Choose ${g.min} to ${g.max}`,
        ),
        g.a11y,
        g.after,
      );
      add(
        {
          ...finish(w, { label: w.label, move: g.move[0], input: 'range' }, [
            `from ${g.min} to ${g.max}`,
          ]),
          kind: 'range',
          targets: [],
          min: g.min,
          max: g.max,
          step: g.step,
          of,
        },
        'range',
      );
    });
    s.answers?.forEach((x, of) => {
      const numeric = x.kind === 'number' || x.kind === 'span';
      const w = own(
        x.a11y,
        x.kind === 'span'
          ? 'Give a range'
          : numeric
            ? 'Give a number'
            : x.kind === 'letter'
              ? 'Choose a letter'
              : 'Answer',
      );
      add(
        {
          ...finish(w, { label: w.label, move: x.move?.[0], input: numeric ? 'range' : 'enter' }),
          kind: 'answer',
          targets: [],
          of,
          answer: answerSpec(x),
        },
        `answer${of}`,
      );
    });
    for (const go of later) go();
    compare(s, actions, kin);
    warn(s, actions, f.seats, tell.fill);
  }

  const typed = entered(s, held);
  const groups = s.parts.map((p, i): MiniGroup => {
    let things = thingsOf(p, i, tell, f.seats, f.me);
    if (p.kind !== 'stats') {
      const top = extremes(things.map((x) => x.value));
      things = things.map((x, k) => (top[k] ? { ...x, derived: uniq(x.derived, [top[k]]) } : x));
    }
    const text = s.enter?.part === i ? typed : p.kind === 'keys' ? p.shown : '';
    if (text) things.unshift({ label: `Entered: ${text}`, guessed: true });
    return { ...tell.group(p), id: p.id, kind: p.kind, things };
  });
  const about = own(s.a11y, sentences([turn, prompt !== turn ? prompt : '']));
  return {
    ...about,
    ...some('derived', uniq([turn, prompt !== turn && prompt, score && `Score: ${score}`])),
    turn,
    status: [
      turn,
      prompt !== turn ? prompt : '',
      about.guessed ? '' : about.label,
      ...(about.about ?? []),
      score,
    ]
      .filter(Boolean)
      .join(' · '),
    ...(prompt ? { prompt } : {}),
    sides,
    ...(s.unit ? { unit: s.unit } : {}),
    ...(s.score ? { score: s.score } : {}),
    groups,
    actions,
    ...(s.cues ? { cues: s.cues } : {}),
  };
}

/** Adds how each action compares with the others like it. */
function compare(s: MiniShown, actions: MiniAction[], kin: string[]) {
  const more = actions.map((): (string | undefined)[] => []);
  const spot = (i: number) => actions[i].targets.join();
  for (const k of new Set(kin)) {
    const at = actions.flatMap((_, i) => (kin[i] === k ? [i] : []));
    if (at.length < 2) continue;
    // Several actions on one card count once when they are worth the same.
    const first = new Map<string, number>();
    for (const i of at) if (!first.has(spot(i))) first.set(spot(i), i);
    const same = at.every((i) => actions[i].value === actions[first.get(spot(i))!].value);
    const key = (i: number) => (same ? first.get(spot(i))! : i);
    const among = [...new Set(at.map(key))];
    const top = extremes(
      among.map((i) => actions[i].value),
      ' of these',
    );
    const by = new Map(among.map((i, n) => [i, top[n]]));
    for (const i of at) more[i].push(by.get(key(i)));
  }
  const taps = actions.flatMap((_, i) => (/^\d/.test(kin[i]) ? [i] : []));
  const far = taps.filter(
    (i) => actions[i].targets.length > 1 && travels(actions[i].icon ?? 'move', actions[i].label),
  );
  const near = taps.filter((i) => actions[i].targets.length === 1);
  outlying(
    s.parts,
    far.map((i) => actions[i].targets[0]),
    'piece that can move',
    true,
  ).forEach((l, k) => {
    more[far[k]].push(...l);
  });
  const spots = [...new Set(near.map((i) => actions[i].targets[0]))];
  const out = outlying(s.parts, spots, 'of the open spots');
  const by = new Map(spots.map((t, k) => [t, out[k]]));
  for (const i of near) more[i].push(...by.get(actions[i].targets[0])!);
  for (const [i, a] of actions.entries())
    Object.assign(a, some('derived', uniq(a.derived, more[i])));
}

/**
 * The move an action makes with the input given: targets for `pick`, text or
 * targets for `enter`, a number for `range`. Null when the input doesn't fit.
 */
export function miniInputMove(
  s: MiniShown,
  a: MiniAction,
  input?: number | string | readonly number[],
): Move | null {
  switch (a.kind) {
    case 'move':
      return a.move ?? null;
    case 'open':
    case 'answer':
      return null;
    case 'pick': {
      if ((a.of ?? 0) >= GROUPS_OF) {
        const i = a.of! - GROUPS_OF;
        const g = s.parts[i];
        if (g?.kind !== 'groups' || !Array.isArray(input)) return null;
        if (g.draft)
          return input.length === 2 ? swapDraft(g, input[0] - i * SPAN, input[1] - i * SPAN) : null;
        const order = arranged(
          g,
          (input as number[]).map((t) => t - i * SPAN),
        );
        return order && groupsMove(g, order);
      }
      const p = s.picks[a.of ?? -1];
      if (!p || !Array.isArray(input) || !input.every((t) => p.from.includes(t))) return null;
      return pickMove(p, [...new Set<number>(input)])?.move ?? null;
    }
    case 'range': {
      const p = s.parts[a.of ?? -1];
      const g = p?.kind === 'choices' ? p.range : undefined;
      if (
        !g ||
        typeof input !== 'number' ||
        input < g.min ||
        input > g.max ||
        (input - g.min) % g.step
      )
        return null;
      return fillMove(g.move, input);
    }
    case 'enter': {
      const e = s.enter;
      const p = e && s.parts[e.part];
      if (!e || p?.kind !== 'keys') return null;
      const keys: number[] = [];
      const free = (k: number) => !!p.keys[k] && !p.keys[k].off && !(e.once && keys.includes(k));
      if (typeof input === 'string') {
        let rest = input.toLowerCase();
        while (rest) {
          const k = p.keys.findIndex((q, j) => free(j) && rest.startsWith(q.key.toLowerCase()));
          if (k < 0) return null;
          keys.push(k);
          rest = rest.slice(p.keys[k].key.length);
        }
      } else if (Array.isArray(input))
        for (const t of input as number[]) {
          const k = t - e.part * SPAN;
          if (!free(k)) return null;
          keys.push(k);
        }
      else return null;
      return keys.length >= e.min && keys.length <= e.length ? enterMove(s, e, keys) : null;
    }
  }
}

/**
 * Where a view leaves too much unsaid. Each line names something that needs
 * `a11y`. Cards, dominoes, dice, keys, and written words speak for themselves.
 */
export function miniGaps(f: MiniFrame): string[] {
  const s = f.shown;
  const gaps = new Set<string>();
  const names = Array.from({ length: f.seats }, (_, i) => `Player ${i + 1}`);
  const tell = teller(s, {}, f.me, names);
  const mute = (x: Face | null | undefined) =>
    !!x && !named(x.a11y) && !x.back && !x.card && !x.domino && !x.label;
  const muteStat = (x: Stat) => !named(x.a11y) && !x.label;
  const muteCell = (c: Cell | null) =>
    !!c &&
    !named(c.a11y) &&
    !c.label &&
    ((!!c.piece && !named(c.piece.a11y) && !c.piece.label) ||
      mute(c.card) ||
      (c.tint !== undefined && !c.card && !c.piece?.a11y?.about && !c.a11y?.about));
  for (const p of s.parts) {
    const gap = (what: string) => gaps.add(`${p.id}: ${what}`);
    switch (p.kind) {
      case 'grid':
        if (p.cells.some(muteCell)) gap('say what pieces and shaded cells are');
        break;
      case 'track':
        if (
          p.cells.some(
            (c, j) =>
              !c?.off &&
              !named(c?.a11y) &&
              !c?.label &&
              (c?.piece || tell.thing(s.parts.indexOf(p) * SPAN + j).live),
          )
        )
          gap('name the places that hold pieces or can be tapped');
        break;
      case 'hand':
        if (p.cards.some(mute)) gap('name each card');
        break;
      case 'table':
        for (const q of p.piles) {
          if (!named(q.a11y) && [q.card, ...(q.cards ?? [])].some(mute)) gap('name each card');
          if (!named(q.a11y) && !q.label && q.seat === undefined && q.card?.back)
            gap('name each pile');
        }
        if (p.trick?.some((t) => mute(t.card))) gap('name each card');
        if (p.center && muteStat(p.center)) gap('say what the middle shows');
        break;
      case 'stats':
        if (p.items.some(muteStat)) gap('say what each number counts');
        break;
      case 'keys':
        if (p.keys.some((k) => k.tone !== undefined && !k.a11y)) gap('say what colored keys mean');
        break;
      case 'scene':
        if (!named(p.a11y) && !p.label) gap('describe the scene');
        if (p.shapes.some((sh) => 'card' in sh && mute(sh.card))) gap('name each card');
        break;
      case 'choices':
        if (p.range && !named(p.range.a11y) && p.range.label === '{n}')
          gap('say what the number chooses');
        break;
    }
  }
  const d = describeMini(f, { names });
  for (const t of s.taps) {
    if (t.into || t.path[0] === MENU) continue;
    const kind = s.parts[Math.floor(t.path[t.path.length - 1] / SPAN)].kind;
    if (
      !named(t.a11y) &&
      !t.label &&
      !t.open &&
      (kind === 'track' || kind === 'scene' || kind === 'table')
    )
      gaps.add(`moves: say what a move on ${s.parts[Math.floor(t.path[0] / SPAN)].id} does`);
  }
  for (const a of d.actions) {
    if (a.kind === 'answer' && a.guessed) gaps.add('moves: say what the answer is for');
    if ((a.kind === 'enter' || a.kind === 'pick') && a.guessed)
      gaps.add(`moves: say what the ${a.kind === 'enter' ? 'entry' : 'pick'} is for`);
  }
  const seen = new Set<string>();
  for (const a of d.actions) {
    const k = a.label.toLowerCase();
    if (seen.has(k)) {
      gaps.add(`moves: two moves are both called "${a.label}"`);
      break;
    }
    seen.add(k);
  }
  if (!s.a11y && !s.prompt && !f.over && s.parts.length > 1)
    gaps.add('view: say where the game stands');
  return [...gaps];
}
