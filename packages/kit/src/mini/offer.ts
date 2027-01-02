// Turns what the moves on offer are and do into words. Decision models
// subtract and rank poorly, so differences and comparisons are worked out here.
import { areaPlace, cellPlace, ord, slotPlace, wayBetween } from './places';
import type { MiniA11y, MiniContext, MiniIcon } from './types';

type Id = string;
type Maybe<T> = T | false | null | undefined | 0 | '';

/**
 * Numbers are measured and compared. `{ n, say }` gives one number words of
 * its own. `true` and text are traits. Empty and false ones are skipped.
 */
export type MiniProps = Record<
  string,
  Maybe<number | string | boolean | { n: number; say: string }>
>;

/** How the things inside another are laid out. */
export type MiniSpace =
  | { grid: readonly [rows: number, cols: number] }
  | { row: number; down?: boolean }
  | { map: readonly [width: number, height: number] }
  /** A track whose places count up toward its end. */
  | { path: number };

/** Something in play: a piece, a card, a place, or a side. */
export interface MiniEntity {
  /** As said mid-sentence, such as "your pit 5". */
  name: string;
  /** What sort of thing it is, such as "pit". Things of one kind are compared. */
  kind?: string;
  /** Whose it is: `'me'`, `'them'`, or another thing. */
  of?: Id;
  /** The thing that holds it. */
  in?: Id;
  /**
   * Where it is in its holder's space: a cell's index or `[row, col]` on a
   * grid, an index in a row, `[x, y]` on a map, or a step along a path.
   */
  at?: number | readonly [number, number];
  space?: MiniSpace;
  has?: MiniProps;
  /** How it relates to other things, such as `{ opposite: 'p8' }`. */
  links?: Record<string, Id | readonly Id[]>;
  /** Other names for it. */
  also?: readonly string[];
}

export type MiniEffectKind =
  | 'gain'
  | 'pay'
  | 'lose'
  | 'change'
  | 'take'
  | 'give'
  | 'add'
  | 'remove'
  | 'become'
  | 'block'
  | 'reveal'
  | 'again'
  | 'end'
  | 'win';

/** One thing an action causes. Costs and risks are effects too. */
export interface MiniEffect {
  is: MiniEffectKind;
  /** A resource, such as "coins", or a thing. */
  what?: string;
  /** How much. For `change`, how far up or down. */
  n?: number;
  /** The level afterwards. */
  to?: number;
  /** Whom it affects. Defaults to `'me'`. */
  for?: Id;
  /** How likely it is, from 0 to 1. */
  chance?: number;
  /** What it depends on, such as "they accept". */
  if?: string;
  /** The game's own words for it, kept as written. `{n}`, `{to}`, and `{what}` are filled in. */
  say?: string;
}

/** One action on offer. */
export interface MiniOfferAction {
  /** A verb, such as "move", "buy", or one of the offer's `verbs`. */
  do: string;
  /** The game's own words for it, kept as written. */
  say?: string;
  on?: Id | readonly Id[];
  from?: Id;
  to?: Id;
  with?: Id | readonly Id[];
  has?: MiniProps;
  effects?: readonly Maybe<MiniEffect>[];
  /** Why it needs a yes before it is played. */
  final?: string;
  /** Facts in the game's own words that fit nowhere else. */
  note?: string | readonly Maybe<string>[];
}

/** What a number means. */
export interface MiniScale {
  /** Which end the player prefers. */
  good?: 'high' | 'low';
  /** Words for the highest and the lowest. `{one}` is the kind of thing compared and `{whose}` its owner. */
  hi?: string;
  lo?: string;
  /** How a value reads, such as "{n} stones". `false` compares values without stating them. */
  say?: string | false;
  /** The most it can reach. */
  max?: number;
}

/** A verb of the game's own. */
export interface MiniVerb {
  /** The known verb it is like, such as "move". */
  is?: string;
  /** How its actions read, such as "Sow {on}". */
  say?: string;
  also?: readonly string[];
}

/** The actions one player can take now, and the things they concern. */
export interface MiniOffer {
  /** Levels now, such as `{ total: 62 }`. */
  has?: MiniProps;
  /** Things by id. `them` is the other side, whose levels go in its `has`. */
  things?: Record<Id, MiniEntity>;
  scales?: Record<string, MiniScale>;
  verbs?: Record<string, MiniVerb>;
  actions: readonly MiniOfferAction[];
}

const SCALES: Record<string, MiniScale> = {
  progress: {
    good: 'high',
    hi: '{whose} leading {one}, the front one',
    lo: '{whose} rearmost {one}, the back one',
    say: false,
  },
  distance: { hi: 'as far as it can go', lo: 'its shortest move', say: 'moves {n} forward' },
  price: {
    good: 'low',
    hi: 'most expensive, priciest',
    lo: 'cheapest, least expensive',
    say: 'price {n}',
  },
  cost: {
    good: 'low',
    hi: 'most expensive, costs the most',
    lo: 'cheapest, costs the least',
    say: 'costs {n}',
  },
  rank: { hi: 'highest', lo: 'lowest', say: false },
  size: { hi: 'largest, biggest', lo: 'smallest', say: 'size {n}' },
  width: { hi: 'widest', lo: 'narrowest', say: 'width {n}' },
  height: { hi: 'tallest', lo: 'shortest', say: 'height {n}' },
  count: { hi: 'most', lo: 'fewest', say: '{n} of them' },
  points: { good: 'high', hi: 'most points', lo: 'fewest points', say: '{n} points' },
  value: { hi: 'highest', lo: 'lowest', say: 'value {n}' },
  risk: { good: 'low', hi: 'riskiest, most dangerous', lo: 'safest, least risky', say: false },
  time: { good: 'low', hi: 'slowest, takes longest', lo: 'fastest, quickest', say: 'takes {n}' },
  strength: { good: 'high', hi: 'strongest', lo: 'weakest', say: 'strength {n}' },
  bid: { hi: 'highest bid', lo: 'lowest bid', say: 'bid of {n}' },
};

const VERBS: Record<string, MiniIcon> = {
  move: 'move',
  enter: 'move',
  place: 'place',
  play: 'card',
  take: 'draw',
  draw: 'draw',
  give: 'discard',
  discard: 'discard',
  attack: 'attack',
  defend: 'defend',
  buy: 'build',
  build: 'build',
  bid: 'bid',
  bank: 'score',
  keep: 'keep',
  swap: 'swap',
  roll: 'roll',
  choose: 'choose',
  pass: 'pass',
  accept: 'yes',
  challenge: 'challenge',
  undo: 'undo',
};

/** How much each kind of effect matters when there is room for only some. */
const WEIGHT: Record<MiniEffectKind, number> = {
  win: 100,
  end: 90,
  again: 80,
  take: 70,
  become: 65,
  lose: 60,
  gain: 60,
  pay: 55,
  block: 50,
  give: 50,
  remove: 50,
  add: 45,
  change: 40,
  reveal: 35,
};
const MOST_EFFECTS = 4;

const own = <V>(o: Record<string, V> | undefined, k: string | undefined): V | undefined =>
  o && k !== undefined && Object.hasOwn(o, k) ? o[k] : undefined;
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const cut = (t: string, most: number) =>
  t.length <= most ? t : `${t.slice(0, most - 1).replace(/\{[^}]*$/, '')}…`;
const list = <V>(v: V | readonly V[] | undefined): readonly V[] =>
  v === undefined || v === null ? [] : Array.isArray(v) ? v : [v as V];
const num = (n: number) => String(Math.round(n * 10) / 10);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const plural = (w: string) => /[^s]s$/.test(w);
const single = (w: string) =>
  /ies$/.test(w)
    ? `${w.slice(0, -3)}y`
    : /(ch|sh|x)es$/.test(w)
      ? w.slice(0, -2)
      : plural(w)
        ? w.slice(0, -1)
        : w;
const many = (w: string) =>
  /(s|x|ch|sh)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
const amount = (n: number, w: string) =>
  `${num(n)} ${Math.abs(n) === 1 ? w.replace(/\w+$/, single) : w}`.trim();
const and = (l: readonly string[]) =>
  l.length < 3 ? l.join(' and ') : `${l.slice(0, -1).join(', ')} and ${l[l.length - 1]}`;
/** Fills the slots named and leaves other braces, such as a seat's `{1}`, alone. */
const fill = (t: string, v: Record<string, string>) =>
  t.replace(/\{(\w+)\}/g, (all, k) => own(v, k) ?? all);
const bare = (v: MiniProps[string]) => (v && typeof v === 'object' ? v.n : v);
const props = (p: MiniProps | undefined) =>
  Object.entries(p ?? {})
    .map(([k, v]): [string, unknown] => [k, bare(v)])
    .filter(
      (e): e is [string, number | string | true] =>
        isNum(e[1]) || e[1] === true || (!!e[1] && typeof e[1] === 'string'),
    );

/** Joins facts into one, leaving out any that don't fit. */
function factLine(facts: readonly string[], most = 100): string {
  let out = '';
  for (const f of facts) {
    const next = out ? `${out}, ${f}` : f;
    if (next.length <= most) out = next;
  }
  return out;
}

/** At most five facts, the most a move holds. Those past the fourth share a line. */
function fitFacts(facts: readonly string[]): string[] {
  const all = [...new Set(facts.filter(Boolean).map((f) => cut(f, 100)))];
  return all.length <= 5 ? all : [...all.slice(0, 4), factLine(all.slice(4))];
}

function odds(c: number) {
  const word =
    c >= 0.8
      ? 'very likely'
      : c >= 0.6
        ? 'likely'
        : c >= 0.4
          ? 'about even odds'
          : c >= 0.2
            ? 'unlikely'
            : 'very unlikely';
  return `${Math.round(c * 100)}% chance, ${word}`;
}

/** Puts a kind of thing into words for an extreme: "cheapest card", "pit with the most stones". */
function ofOne(t: string, one: string, whose: string) {
  if (/\{one\}/.test(t)) return fill(t, { one: one || 'one', whose: whose || 'the' });
  if (!one) return t;
  const [head, ...rest] = t.split(', ');
  const named =
    head === 'most' || head === 'fewest'
      ? `${head} ${many(one)}`
      : /^(most|fewest|least|highest|lowest) (?!valuable|expensive|dangerous|certain)/.test(head) &&
          !/^(highest|lowest) bid$/.test(head)
        ? `${one} with the ${head}`
        : `${head} ${one}`;
  return [named, ...rest].join(', ');
}

type Kind = 'effect' | 'rank' | 'prop' | 'place' | 'note';
interface Fact {
  text: string;
  w: number;
  kind: Kind;
  /** What sort of fact it is, to count how many actions share it. */
  key?: string;
  /** Comparisons joined to this fact. */
  more?: string[];
  /** Order given. */
  at: number;
}
interface Measure {
  g: string;
  k: string;
  v: number;
  subj: string;
  one: string;
  whose: string;
  hi?: string;
  lo?: string;
  /** The fact that states the value. */
  fact?: Fact;
  /** Set for effects. */
  e?: MiniEffectKind;
  after?: boolean;
  chance?: boolean;
}
interface Spot {
  sp: MiniSpace;
  x: number;
  y: number;
}

/**
 * Words for each action of an offer, in order, to put on its move's `a11y`.
 * For voice control they say how the actions differ: how far each goes, which
 * is the most or least of every measure, and what only one of them does.
 * Otherwise they state briefly what each action does, for screen readers.
 */
export function miniOffer(ctx: Pick<MiniContext, 'voice'>, o: MiniOffer): MiniA11y[] {
  const voice = !!ctx.voice;
  const things: Record<Id, MiniEntity> = { ...o.things };
  const get = (id: Id | undefined) => own(things, id);
  const scale = (k: string): MiniScale => ({ ...own(SCALES, k), ...own(o.scales, k) });
  const nameOf = (id: Id) => get(id)?.name ?? (id === 'them' ? 'they' : id === 'me' ? 'you' : id);
  const other = (of?: Id) => !!of && of !== 'me';
  const whose = (of?: Id) => {
    if (!of) return '';
    if (of === 'me') return 'your';
    const n = nameOf(of);
    return n === 'they' ? 'their' : /^\{\d+\}$/.test(n) ? `${n.slice(0, -1)}'s}` : `${n}'s`;
  };

  const spot = (id: Id | undefined): Spot | undefined => {
    const e = get(id);
    const sp = get(e?.in)?.space;
    if (!e || e.at === undefined || !sp) return;
    const at = e.at;
    if ('grid' in sp) {
      const C = sp.grid[1];
      return typeof at === 'number'
        ? { sp, x: at % C, y: Math.floor(at / C) }
        : { sp, x: at[1], y: at[0] };
    }
    if ('map' in sp)
      return typeof at === 'number'
        ? undefined
        : { sp, x: at[0] / sp.map[0], y: at[1] / sp.map[1] };
    return typeof at === 'number' ? { sp, x: at, y: 0 } : undefined;
  };

  const propText = (k: string, v: number | string | true): string => {
    if (v === true) return k;
    if (typeof v === 'string') return v;
    const s = scale(k);
    if (s.say === false) return '';
    if (s.say) return fill(s.say, { n: num(v) }).replace(/^1 (\w+)/, (_, w) => `1 ${single(w)}`);
    return plural(k) ? amount(v, k) : `${k} ${num(v)}`;
  };

  const stated = (p: MiniProps | undefined, k: string, v: number | string | true) => {
    const given = own(p, k);
    return given && typeof given === 'object' ? given.say : propText(k, v);
  };
  const level0 = (p: MiniProps | undefined, k: string | undefined) => {
    const v = bare(own(p, k));
    return isNum(v) ? v : undefined;
  };

  // Things that share a name are told apart by what differs between them.
  const named = new Map<string, Id[]>();
  for (const id of Object.keys(things)) {
    const n = things[id].name;
    named.set(n, [...(named.get(n) ?? []), id]);
  }
  for (const [n, ids] of named) {
    if (ids.length < 2) continue;
    const tags: ((id: Id) => string)[] = [
      (id) => {
        const p = spot(id);
        if (!p) return '';
        if ('grid' in p.sp) return `at row ${p.y + 1}, column ${p.x + 1}`;
        if ('map' in p.sp) return `at the ${areaPlace([p.x, p.y])}`;
        return 'path' in p.sp
          ? `at ${num(p.x)}`
          : `${ord(p.x)} from the ${p.sp.down ? 'top' : 'left'}`;
      },
      ...[...new Set(ids.flatMap((id) => props(things[id].has).map(([k]) => k)))].map(
        (k) => (id: Id) => {
          const v = bare(own(things[id].has, k));
          return isNum(v)
            ? stated(things[id].has, k, v) || `${k} ${num(v)}`
            : v
              ? propText(k, v as string)
              : '';
        },
      ),
      (id) => whose(things[id].of),
      (id) => (things[id].in ? `in ${nameOf(things[id].in!)}` : ''),
    ];
    const tag = tags.find((f) => {
      const all = ids.map(f);
      return all.every(Boolean) && new Set(all).size === ids.length;
    });
    if (tag) for (const id of ids) things[id] = { ...things[id], name: `${n} ${tag(id)}` };
  }

  const names = (v?: Id | readonly Id[]) => {
    const l = list(v).map(nameOf);
    return l.length > 1 && l.every((x) => x === l[0])
      ? `${l.length === 2 ? 'both' : `all ${l.length}`} ${l[0]}`
      : and(l);
  };
  const verbOf = (a: MiniOfferAction) => {
    const v = own(o.verbs, a.do) ?? {};
    const base = v.is ?? a.do;
    return { ...v, base, travels: base === 'move' || base === 'enter' || base === 'attack' };
  };
  const subject = (a: MiniOfferAction) => list(a.on)[0] ?? a.from;
  const effects = (a: MiniOfferAction) =>
    (a.effects ?? []).filter((e): e is MiniEffect => !!e && own(WEIGHT, e.is) !== undefined);
  const whatOf = (e: MiniEffect) => (e.what === undefined ? '' : (get(e.what)?.name ?? e.what));
  const sortOf = (e: MiniEffect) => (get(e.what) ? (get(e.what)!.kind ?? 'thing') : (e.what ?? ''));
  const keyOf = (e: MiniEffect) => `${e.is}:${e.for ?? 'me'}:${sortOf(e)}`;
  const level = (e: MiniEffect) => level0(other(e.for) ? get(e.for)?.has : o.has, e.what);
  const delta = (e: MiniEffect) => {
    const was = level(e);
    return e.n ?? (e.to !== undefined && was !== undefined ? e.to - was : undefined);
  };
  const after = (e: MiniEffect) => {
    const was = level(e);
    if (e.to !== undefined) return e.to;
    if (e.n === undefined || was === undefined) return;
    return was + (e.is === 'pay' || e.is === 'lose' ? -e.n : e.n);
  };
  const unsure = (e: MiniEffect) => !!e.if || (e.chance !== undefined && e.chance < 1);
  const weight = (e: MiniEffect) => WEIGHT[e.is] * (unsure(e) ? 0.85 : 1) - (other(e.for) ? 12 : 0);

  const effectText = (e: MiniEffect): string => {
    const w = whatOf(e);
    const them = other(e.for);
    const who = nameOf(e.for ?? 'me');
    const does = (verb: string) =>
      who === 'they' ? verb : `${verb}${/(s|sh|ch)$/.test(verb) ? 'es' : 's'}`;
    const amt = e.n === undefined ? w : amount(e.n, w);
    const [d, z] = [delta(e), after(e)];
    let s: string;
    if (e.say)
      s = fill(e.say, {
        n: d === undefined ? '' : num(d),
        to: z === undefined ? '' : num(z),
        what: w,
      });
    else {
      switch (e.is) {
        case 'gain':
        case 'lose':
          s = them ? `${who} ${does(e.is)} ${amt}` : `${e.is}s ${amt}`;
          break;
        case 'pay':
          s = `costs ${amt}`;
          break;
        case 'change': {
          const subj = them ? `${whose(e.for)} ${w}` : w;
          const max = scale(e.what ?? '').max;
          const end = z === undefined ? '' : num(z);
          if (d === 0) s = `keeps ${subj}${end && ` at ${end}`}`;
          else if (d !== undefined)
            s = `${d > 0 ? 'raises' : 'lowers'} ${subj} by ${num(Math.abs(d))}${end && ` to ${end}`}${max !== undefined && z === max ? ', the limit' : ''}`;
          else s = end ? `sets ${subj} to ${end}` : `changes ${subj}`;
          break;
        }
        case 'take':
          s = `takes ${amt || 'it'}`;
          break;
        case 'give':
          s = them ? `gives ${who === 'they' ? 'them' : who} ${amt}` : `gives away ${amt}`;
          break;
        case 'add':
          s = `adds ${amt}`;
          break;
        case 'remove':
          s = `removes ${amt}`;
          break;
        case 'become':
          s = `becomes ${w}`;
          break;
        case 'block':
          s = `blocks ${amt || 'them'}`;
          break;
        case 'reveal':
          s = `reveals ${amt}`;
          break;
        case 'again':
          s = w ? `another ${w}` : 'extra turn';
          if (voice) s += ', go again';
          break;
        case 'end':
          s = `ends the ${w || 'turn'}`;
          break;
        case 'win':
          s = them ? `${who} ${does('win')} the ${w || 'game'}` : `wins the ${w || 'game'}`;
          break;
      }
      if (
        voice &&
        (e.is === 'gain' || e.is === 'pay' || e.is === 'lose') &&
        z !== undefined &&
        !unsure(e)
      )
        s += `, leaving ${num(z)}`;
      s = s.trim();
    }
    if (e.if) s += ` if ${e.if}`;
    if (e.chance !== undefined && e.chance < 1)
      s = e.chance <= 0 ? `never ${s}` : `${s} (${odds(e.chance)})`;
    else if (e.chance === 1) s += ', guaranteed';
    return s;
  };

  const travel = (a: MiniOfferAction) => {
    if (!verbOf(a).travels) return;
    const [s, z] = [spot(a.from ?? list(a.on)[0]), spot(a.to)];
    if (!s || !z || s.sp !== z.sp) return;
    if ('path' in s.sp) {
      const d = z.x - s.x;
      return d ? { d: Math.abs(d), back: d < 0, words: '' } : undefined;
    }
    if ('row' in s.sp) return;
    const way = wayBetween([s.x, s.y], [z.x, z.y], 'grid' in s.sp);
    return way && { d: way.far, back: false, words: way.words, way: way.way };
  };
  const where = (id: Id): string[] => {
    const p = spot(id);
    if (!p || 'path' in p.sp) return [];
    if ('grid' in p.sp) return cellPlace(p.y, p.x, p.sp.grid[0], p.sp.grid[1]);
    if ('row' in p.sp) return slotPlace(p.x, p.sp.row, p.sp.down);
    return [areaPlace([p.x, p.y])];
  };

  const labelOf = (a: MiniOfferAction) => {
    if (a.say) return a.say;
    const v = verbOf(a);
    const slots: Record<string, string> = {
      on: names(a.on),
      from: names(a.from),
      to: names(a.to),
      with: names(a.with),
    };
    for (const [k, x] of props(a.has)) slots[k] = String(x);
    if (v.say) return cap(fill(v.say, slots).replace(/\s+/g, ' ').trim());
    let s = cap(a.do);
    if (slots.on) s += ` ${slots.on}`;
    if (slots.from && !get(a.from)?.space) s += ` from ${slots.from}`;
    if (slots.to) s += ` to ${slots.to}`;
    if (slots.with) s += ` with ${slots.with}`;
    return s;
  };

  const roles = (a: MiniOfferAction): [string, Id][] => [
    ...list(a.on).map((i): [string, Id] => ['on', i]),
    ...(a.from !== undefined ? [['from', a.from] as [string, Id]] : []),
    ...(a.to !== undefined ? [['to', a.to] as [string, Id]] : []),
    ...list(a.with).map((i): [string, Id] => ['with', i]),
  ];

  // A thing of the player's on a path has come that far.
  const progressOf = (a: MiniOfferAction, id: Id): number | undefined => {
    const e = get(id);
    const given = level0(e?.has, 'progress');
    if (given !== undefined) return given;
    if (e?.of !== 'me' || verbOf(a).base === 'enter') return;
    const p = spot(id);
    return p && 'path' in p.sp ? p.x : undefined;
  };

  const reads = o.actions.map((a, i) => {
    const v = verbOf(a);
    const label = labelOf(a);
    const low = label.toLowerCase();
    const facts: Fact[] = [];
    const ms: Measure[] = [];
    const add = (text: string, w: number, kind: Kind, key?: string, kept = false) => {
      text = text.trim();
      if (!text || (!kept && low.includes(text.toLowerCase()))) return;
      const had = facts.find((f) => f.text === text);
      if (had) return had;
      const f: Fact = { text, w, kind, key, at: facts.length };
      facts.push(f);
      return f;
    };
    const subj = subject(a);
    const it = get(subj);

    // What the action itself is.
    const tr = travel(a);
    const mine: [string, number | string | true][] = props(a.has);
    const given = level0(a.has, 'distance') !== undefined;
    if (tr && !given && !tr.words && tr.d) mine.unshift(['distance', tr.d]);
    for (const [k, x] of mine) {
      const text =
        k === 'distance' && tr?.back && !given
          ? `moves ${num(x as number)} back`
          : stated(a.has, k, x);
      const shown = v.say?.includes(`{${k}}`);
      const f = shown
        ? undefined
        : add(
            text,
            isNum(x) ? 120 : 75,
            'prop',
            isNum(x) ? undefined : `p:${k}:${x}`,
            typeof x === 'string' || typeof own(a.has, k) === 'object',
          );
      if (isNum(x)) ms.push({ g: `a:${k}`, k, v: x, subj: `#${i}`, one: '', whose: '', fact: f });
    }
    if (tr?.words) {
      add(given ? `moves ${tr.way}` : tr.words, 48, 'place');
      if (!given && tr.d)
        ms.push({ g: 'a:distance', k: 'distance', v: tr.d, subj: `#${i}`, one: '', whose: '' });
    }
    if (voice && v.base === 'enter')
      add(`brings a new ${it?.kind ?? 'piece'} into play`, 110, 'rank');

    // What it concerns.
    const all = roles(a);
    const sums: Record<string, number> = {};
    const ends: string[] = [];
    for (const [r, id] of all) {
      const e = get(id);
      if (!e) continue;
      if (other(e.of) && !/their|'s/.test(e.name))
        add(`${whose(e.of)} ${e.kind ?? e.name}`, 30, 'prop');
      const has = props(e.has);
      const far = id === subj && r !== 'to' && r !== 'with' ? progressOf(a, id) : undefined;
      if (far !== undefined && level0(e.has, 'progress') === undefined)
        has.unshift(['progress', far]);
      for (const [k, x] of has) {
        const text = stated(e.has, k, x);
        if (isNum(x)) {
          if (r === 'with') {
            sums[k] = (sums[k] ?? 0) + x;
            continue;
          }
          if (k === 'progress' && (r === 'to' || id !== subj)) continue;
          const f = add(text, 35, 'prop');
          ms.push({
            g: `${r === 'to' ? 'to' : 'on'}:${e.kind ?? ''}:${k}`,
            k,
            v: x,
            subj: id,
            one: e.kind ?? '',
            whose: whose(e.of),
            fact: f,
          });
        } else if (r === 'from' || r === 'to') {
          // Where a move starts and ends reads as one fact.
          const twin = r === 'from' ? get(a.to) : get(a.from);
          const same = a.from !== undefined && a.to !== undefined && own(twin?.has, k) === x;
          if (same) {
            if (r === 'to') ends.push(`stays on ${text}`);
          } else if (r === 'to') ends.push(`goes to ${text}`);
          else ends.push(v.travels || a.to !== undefined ? `leaves ${text}` : text);
        } else add(text, 75, 'prop', `p:${r}:${k}:${x}`, typeof x === 'string');
      }
      if (voice) {
        for (const [k, x] of Object.entries(e.links ?? {})) {
          const ids = list(x);
          if (!ids.length || r === 'to') continue;
          const q =
            ids.length === 1 && !all.some(([, j]) => j === ids[0])
              ? props(get(ids[0])?.has).find(([kk, vv]) => isNum(vv) && propText(kk, vv))
              : undefined;
          add(`${k} ${names(ids)}${q ? ` (${propText(q[0], q[1])})` : ''}`, 32, 'place');
        }
        const holder = get(e.in);
        if (holder && !holder.space) add(`in ${holder.name}`, 30, 'place');
        where(id).forEach((s, n) => {
          add(
            all.length > 1 && (r === 'from' || r === 'to') ? `${r}: ${s}` : s,
            20 - n * 5,
            'place',
          );
        });
      }
    }
    add(factLine(ends), 55, 'prop');
    for (const [k, x] of Object.entries(sums))
      ms.push({ g: `a:with:${k}`, k, v: x, subj: `#${i}`, one: '', whose: '' });

    // What it does.
    let icon = own(VERBS, v.base);
    let es = effects(a);
    if (es.length > MOST_EFFECTS) {
      const top = new Set(
        es
          .slice()
          .sort((x, y) => weight(y) - weight(x))
          .slice(0, MOST_EFFECTS),
      );
      es = es.filter((e) => top.has(e));
    }
    for (const e of es) {
      const them = other(e.for);
      const g = `e:${keyOf(e)}`;
      const f = add(effectText(e), weight(e), 'effect', g, !!e.say);
      if (e.is === 'take' && !them) icon = 'attack';
      else if (e.is === 'gain' && !them && (!icon || icon === 'move' || icon === 'choose'))
        icon = 'score';
      else if (e.is === 'block' && (!icon || icon === 'choose')) icon = 'defend';
      const w = sortOf(e);
      const noun = w || 'of it';
      const base = { g, k: w, subj: `#${i}`, one: '', whose: '', e: e.is, fact: f };
      const d = e.is === 'change' ? delta(e) : e.n;
      const s = own(o.scales, w);
      if (d !== undefined) {
        const few = plural(noun) ? 'fewest' : 'least';
        const pair: Partial<Record<MiniEffectKind, [string, string]>> = {
          gain: them
            ? [`gives them the most ${noun}`, `gives them the ${few} ${noun}`]
            : [`gains the most ${noun}`, `gains the ${few} ${noun}`],
          pay: ['most expensive, costs the most', 'cheapest, costs the least'],
          lose: them
            ? [`costs them the most ${noun}`, `costs them the ${few} ${noun}`]
            : [`loses the most ${noun}`, `loses the ${few} ${noun}`],
          take: ['takes the most', 'takes the fewest'],
          change: ['', ''],
        };
        const p = !them && s?.hi && s.lo && e.is !== 'change' ? [s.hi, s.lo] : pair[e.is];
        if (p) ms.push({ ...base, v: d, hi: p[0], lo: p[1] });
      }
      const z = e.is === 'change' && d === undefined ? after(e) : undefined;
      if (z !== undefined)
        ms.push({
          ...base,
          g: `${g}:z`,
          v: z,
          after: true,
          hi: `leaves the highest ${noun}`,
          lo: `leaves the lowest ${noun}`,
        });
      if (e.chance !== undefined) {
        const good = (e.is !== 'lose' && e.is !== 'pay' && e.is !== 'give') !== them;
        ms.push({
          ...base,
          g: `${g}:c`,
          v: good ? 1 - e.chance : e.chance,
          k: 'risk',
          chance: true,
          hi: 'riskiest, least safe',
          lo: 'safest, most certain',
        });
      }
    }
    for (const n of list(a.note)) if (n) add(n, 60, 'note', undefined, true);
    const also = [...new Set([...(v.also ?? []), ...all.flatMap(([, id]) => get(id)?.also ?? [])])];
    return { a, label, facts, ms, icon, also, es, add, subj };
  });

  const N = reads.length;
  const everyone = reads.map((_, i) => i);

  // Actions that read the same are told apart by a fact only one has.
  if (N > 1) {
    const alike = new Map<string, typeof reads>();
    for (const r of reads) alike.set(r.label, [...(alike.get(r.label) ?? []), r]);
    for (const [label, twins] of alike) {
      if (twins.length < 2) continue;
      for (const r of twins) {
        if (r.a.say) continue;
        const f = r.facts
          .slice()
          .sort((x, y) => (y.kind === 'prop' ? 200 : y.w) - (x.kind === 'prop' ? 200 : x.w))
          .find((f) => twins.every((x) => x === r || !x.facts.some((g) => g.text === f.text)));
        if (f) r.label = `${label}, ${f.text}`;
      }
    }
  }

  if (N > 1) {
    const groups = new Map<string, Measure>();
    for (const r of reads) for (const m of r.ms) if (!groups.has(m.g)) groups.set(m.g, m);

    const rankIn = (idx: number[], g: string, scope: string) => {
      const ex = groups.get(g)!;
      const got = idx.flatMap((i) => {
        const m = reads[i].ms.find((m) => m.g === g);
        return m ? [{ i, m }] : [];
      });
      // Only measures at least half the actions share are compared, besides progress.
      if (got.length < 2) return;
      if (ex.k !== 'progress' && got.length * 2 < idx.length) return;
      if (!voice && ex.k !== 'progress') return;
      const by = new Map(got.map(({ m }) => [m.subj, m.v]));
      const vals = [...new Set(by.values())].sort((x, y) => y - x);
      if (vals.length < 2) return;
      const [hi, lo] = [vals[0], vals[vals.length - 1]];
      const count = new Map<number, number>();
      for (const v of by.values()) count.set(v, (count.get(v) ?? 0) + 1);
      const s = scale(ex.k);
      const prog = ex.k === 'progress';
      let H = ex.hi ?? s.hi ?? (plural(ex.k) ? `most ${ex.k}` : `highest ${ex.k}`);
      let L = ex.lo ?? s.lo ?? (plural(ex.k) ? `fewest ${ex.k}` : `lowest ${ex.k}`);
      if (ex.e === 'change' && !ex.after && !ex.chance) {
        const w = `${g.startsWith('e:change:me:') ? '' : 'their '}${ex.k}`;
        H = hi > 0 ? `raises ${w} the most` : `lowers ${w} the least`;
        L = lo < 0 ? `lowers ${w} the most` : `raises ${w} the least`;
      }
      if (ex.e && !ex.chance) {
        H = ofOne(H, '', '');
        L = ofOne(L, '', '');
      } else {
        H = ofOne(H, ex.one, ex.whose);
        L = ofOne(L, ex.one, ex.whose);
      }
      for (const { i, m } of got) {
        const r = reads[i];
        let text = '';
        let w = prog ? 110 : 58;
        if (m.v === hi || m.v === lo) {
          const c = count.get(m.v)!;
          if (c > 1 && !prog && (c > by.size / 2 || ex.e)) continue;
          text = m.v === hi ? H : L;
          if (!voice) text = text.split(', ')[0];
          else if (c > 1 && !prog && ex.k !== 'distance') {
            text = `tied for ${text.split(', ')[0]}`;
            w = 40;
          }
        } else if (voice && !scope && !ex.e && g.startsWith('on:')) {
          if (prog) {
            const [wh, one] = [m.whose || 'the', m.one || 'one'];
            text = vals.length === 3 ? `${wh} middle ${one}` : `one of ${wh} middle ${many(one)}`;
          } else if (vals.length === 3 && by.size === 3) {
            text = `middle ${m.one || 'one'}`;
            w = 38;
          } else if (
            vals[1] === m.v &&
            vals.length >= 4 &&
            count.get(hi) === 1 &&
            count.get(m.v) === 1
          ) {
            text = `second ${H.split(', ')[0]}`;
            if (/ with the /.test(text)) text = '';
            w = 30;
          }
        }
        if (!text) continue;
        if (m.fact && !ex.e) {
          m.fact.more = [...(m.fact.more ?? []), text];
          continue;
        }
        r.add(scope ? `${text.split(', ')[0]} ${scope}` : text, scope ? 36 : w, 'rank');
      }
    };

    const perSubject = new Map<Id, number[]>();
    reads.forEach((r, i) => {
      if (r.subj !== undefined) perSubject.set(r.subj, [...(perSubject.get(r.subj) ?? []), i]);
    });
    for (const [g, ex] of groups) {
      const inner = !g.startsWith('on:') && !g.startsWith('to:') && perSubject.size > 1;
      const several = inner ? [...perSubject].filter(([, idx]) => idx.length > 1) : [];
      if (ex.k === 'distance' && several.length) {
        for (const [, idx] of several) rankIn(idx, g, '');
        continue;
      }
      rankIn(everyone, g, '');
      if (!ex.e)
        for (const [id, idx] of several) rankIn(idx, g, `for this ${get(id)?.kind ?? 'one'}`);
    }

    if (voice) {
      // The best sure thing among uncertain ones.
      const sure = everyone.filter((i) => reads[i].es.some((e) => e.chance === 1));
      if (sure.length > 1 && sure.length < N)
        for (const g of groups.keys()) {
          if (!g.startsWith('a:')) continue;
          const got = sure.flatMap((i) =>
            reads[i].ms.filter((m) => m.g === g).map((m) => ({ i, m })),
          );
          const s = got[0] && scale(got[0].m.k);
          if (!s?.good || got.length < 2) continue;
          const best = got.reduce((x, y) =>
            (s.good === 'low' ? y.m.v < x.m.v : y.m.v > x.m.v) ? y : x,
          );
          const word = (
            s.good === 'low' ? (s.lo ?? `lowest ${best.m.k}`) : (s.hi ?? `highest ${best.m.k}`)
          ).split(', ')[0];
          reads[best.i].add(`${word} guaranteed one`, 62, 'rank');
        }

      // Those furthest out among the things acted on.
      const spots = reads.map((r) => spot(r.subj));
      const live = spots.filter((p): p is Spot => !!p && !('path' in p.sp));
      if (live.length > 1 && live.every((p) => p.sp === live[0].sp)) {
        const sp = live[0].sp;
        const axes: ['x' | 'y', string, string][] =
          'row' in sp
            ? [sp.down ? ['x', 'topmost', 'bottommost'] : ['x', 'leftmost', 'rightmost']]
            : [
                ['x', 'leftmost', 'rightmost'],
                ['y', 'topmost', 'bottommost'],
              ];
        const distinct = [...perSubject.keys()].flatMap((id) => spot(id) ?? []);
        for (const [ax, lo1, hi1] of axes) {
          const vs = distinct.map((p) => p[ax]);
          const [lo, hi] = [Math.min(...vs), Math.max(...vs)];
          if (lo === hi) continue;
          spots.forEach((p, i) => {
            if (!p || p.sp !== sp) return;
            const one = get(reads[i].subj)?.kind ?? 'one';
            const word = p[ax] === lo ? lo1 : p[ax] === hi ? hi1 : '';
            if (
              word &&
              vs.filter((v) => v === p[ax]).length === 1 &&
              !reads[i].facts.some((f) => f.text.startsWith(word))
            )
              reads[i].add(`${word} ${one}`, 34, 'rank');
          });
        }
      }

      // Rarer facts matter more.
      const seen = new Map<string, number>();
      for (const r of reads)
        for (const k of new Set(r.facts.flatMap((f) => f.key ?? [])))
          seen.set(k, (seen.get(k) ?? 0) + 1);
      for (const r of reads)
        for (const f of r.facts) {
          if (!f.key) continue;
          const c = seen.get(f.key)!;
          f.w += Math.round(15 * (1 - c / N));
          if (c === 1 && N > 2 && f.kind === 'effect' && !f.key.startsWith('e:change:'))
            f.more = [...(f.more ?? []), 'the only one'];
        }
      for (const [k, c] of seen) {
        if (c * 2 < N || c === N || !/^e:(lose|pay):me:/.test(k)) continue;
        const ex = reads.flatMap((r) => r.es).find((e) => `e:${keyOf(e)}` === k)!;
        for (const r of reads)
          if (!r.facts.some((f) => f.key === k))
            r.add(
              `no ${ex.is === 'pay' ? 'cost' : 'loss'}${ex.what ? ` of ${whatOf(ex)}` : ''}, safe`,
              55,
              'rank',
            );
      }
    }
  }

  // A fact every action shares tells none of them apart.
  const shared = new Set<string>();
  if (voice && N > 1)
    for (const f of reads[0].facts)
      if (reads.every((r) => r.facts.some((g) => g.text === f.text))) shared.add(f.text);

  return reads.map((r) => {
    let facts = r.facts.filter((f) => !shared.has(f.text) || f.more);
    if (voice) facts = facts.slice().sort((x, y) => y.w - x.w || x.at - y.at);
    else {
      const order: Record<Kind, number> = { prop: 0, effect: 1, note: 2, place: 3, rank: 4 };
      facts = facts.slice().sort((x, y) => order[x.kind] - order[y.kind] || x.at - y.at);
    }
    const about = fitFacts(
      facts.map((f) => {
        const head = shared.has(f.text) ? [] : [f.text];
        return f.more ? factLine([...head, ...f.more]) : f.text;
      }),
    );
    const aliases = r.also.filter((x) => x && x.length <= 40).slice(0, 6);
    return {
      label: cut(r.label, 80),
      ...(r.icon ? { icon: r.icon } : {}),
      ...(about.length ? { about } : {}),
      ...(aliases.length ? { aliases } : {}),
      ...(r.a.final ? { caution: cut(r.a.final, 80) } : {}),
    };
  });
}
