// Reads which things on a crowded table or map a command names.
import type { MiniCues } from 'zolvery/runtime';
import { numberAt, ordinalOf, plainWords, SOUNDS } from 'zolvery/voice';

export type TableCue = NonNullable<MiniCues['table']>;
export type TableThing = TableCue['things'][number];

/** One thing, or several alike, that a command names. */
export interface Mention {
  of: number[];
  count?: number;
  many?: true;
  to?: true;
  rank?: number;
  suit?: string;
  /** Whether it was named by a near miss. */
  near?: boolean;
  /** Whether it names a whole holder, such as a column. */
  whole?: boolean;
}

export interface Command {
  verb?: string;
  /** Whether a verb of any kind was said. */
  acted: boolean;
  said: Mention[];
  /** Where a second command begins in `said`, after "then" or "and". */
  breaks: number[];
}

const set = (t: string) => new Set(t.trim().split(/\s+/));

const FILL = set(`i i'll ill i'm im i'd id we we'll let's lets let me gonna going want wanna would
like will can could you um uh er hmm oh well so ok okay alright please just maybe probably think
guess say it's its is are be should that's thats the a an this that these those it there here now
my mine your our some for of as by at in inside into on onto upon over under to from with between
through thru via towards toward and also plus then next after one ones both each other another
number no tile tiles card cards piece pieces thing things spot place area spot up down off out
away back again them em 'em together side hand table board map way road route path line link
connection bridge bridges lane lanes deck troops troop army armies soldiers units guys men do does go goes going`);
const ACT = set(`take taking pick picking choose choosing select selecting play playing put
putting place placing move moving use using get grab go send bring drop lay make do have give
tap press click hit match matching pair pairing remove clear connect join link build claim
attack march travel start begin`);
const TOWARD = set('to onto into on upon over towards toward at');
const FROM = set('from');
const BREAK = set('and then plus also');
const MANY = set('all every both each');

const SIDES: Record<string, [number, number]> = {
  left: [-1, 0],
  leftmost: [-1, 0],
  west: [-1, 0],
  western: [-1, 0],
  right: [1, 0],
  rightmost: [1, 0],
  east: [1, 0],
  eastern: [1, 0],
  top: [0, -1],
  topmost: [0, -1],
  upper: [0, -1],
  up: [0, -1],
  above: [0, -1],
  higher: [0, -1],
  highest: [0, -1],
  north: [0, -1],
  northern: [0, -1],
  bottom: [0, 1],
  lower: [0, 1],
  lowest: [0, 1],
  down: [0, 1],
  below: [0, 1],
  south: [0, 1],
  southern: [0, 1],
  middle: [0, 0],
  center: [0, 0],
  centre: [0, 0],
  central: [0, 0],
};

const RANKS: Record<string, number> = {
  ace: 14,
  deuce: 2,
  jack: 11,
  knave: 11,
  queen: 12,
  king: 13,
  j: 11,
  q: 12,
  k: 13,
};
const SUITS: Record<string, string> = {
  club: 'C',
  clubs: 'C',
  diamond: 'D',
  diamonds: 'D',
  heart: 'H',
  hearts: 'H',
  spade: 'S',
  spades: 'S',
};
const MELDS: Record<string, string> = {
  run: 'run',
  straight: 'run',
  sequence: 'run',
  flush: 'run',
  set: 'set',
  meld: 'any',
  group: 'any',
};
const rankOf = (c: string) => '23456789TJQKA'.indexOf(c[0]) + 2;

/** "kings" is "king", "sixes" is "six". */
function single(w: string): string {
  if (/^\d+s$/.test(w)) return w.slice(0, -1);
  if (w.length < 4 || !w.endsWith('s') || w.endsWith('ss') || w.endsWith("'s")) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (/(x|ch|sh|ss)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}

interface Word {
  w: string;
  /** The word without a plural ending. */
  one: string;
  many: boolean;
  n?: number;
  nth?: number;
}

function wordsOf(text: string): Word[] {
  const raw = plainWords(
    text
      .replace(/#/g, ' number ')
      .replace(/&/g, ' and ')
      .replace(/(\d)\s*[-–]\s*(\d)/g, '$1 to $2'),
  )
    .split(' ')
    .filter(Boolean);
  const out: Word[] = [];
  for (let i = 0; i < raw.length; ) {
    const w = raw[i];
    const r = numberAt(raw, i);
    if (r) {
      out.push({ w: `${r.n}`, one: `${r.n}`, many: false, n: r.n });
      i = r.end;
      continue;
    }
    i++;
    const nth = ordinalOf(w);
    if (nth !== null) {
      out.push({ w, one: w, many: false, nth });
      continue;
    }
    const one = single(w);
    if (one !== w) {
      const p = /^\d+$/.test(one)
        ? { n: Number(one) }
        : (numberAt([one], 0) ?? numberAt([w.slice(0, -1)], 0));
      if (p) {
        out.push({ w: `${p.n}`, one: `${p.n}`, many: true, n: p.n });
        continue;
      }
    }
    out.push({ w, one, many: one !== w });
  }
  return out;
}

/** How a made-up word roughly sounds. */
function sound(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/^kn/, 'n')
    .replace(/^wr/, 'r')
    .replace(/ph/g, 'f')
    .replace(/gh/g, '')
    .replace(/ck|q|c(?=[aouklr]|$)/g, 'k')
    .replace(/c/g, 's')
    .replace(/x/g, 'ks')
    .replace(/z/g, 's')
    .replace(/wh/g, 'w')
    .replace(/(.)\1+/g, '$1')
    .replace(/e$/, '')
    .replace(/[aeiouy]+/g, (v, at: number) => (at === 0 ? 'a' : ''));
}

function edits(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** How alike two spellings are, from 0 to 1. */
export function likeness(a: string, b: string): number {
  if (a === b) return 1;
  const most = Math.max(a.length, b.length);
  if (!most) return 0;
  const plain = 1 - edits(a, b) / most;
  const [x, y] = [sound(a), sound(b)];
  const heard = x.length > 1 && y.length > 1 ? 1 - edits(x, y) / Math.max(x.length, y.length) : 0;
  return Math.max(plain, heard * 0.6 + plain * 0.4 + (x === y ? 0.1 : 0));
}

interface Name {
  words: string[];
  joined: string;
  of: number[];
  /** Whether it is only part of a longer name. */
  part: boolean;
}

interface Book {
  cue: TableCue;
  names: Name[];
  verbs: { verb: string; words: string[] }[];
  numbered: Map<number, number[]>;
  held: Map<number, number[]>;
  cards: number[];
  melds: number[];
  noun: string;
}

const books = new WeakMap<TableCue, Book>();

function bookOf(cue: TableCue): Book {
  const had = books.get(cue);
  if (had) return had;
  const names = new Map<string, Name>();
  const add = (words: string[], i: number, part: boolean) => {
    if (!words.length) return;
    const k = `${part ? '~' : ''}${words.join(' ')}`;
    const n = names.get(k);
    if (n) {
      if (!n.of.includes(i)) n.of.push(i);
    } else names.set(k, { words, joined: words.join(''), of: [i], part });
  };
  const numbered = new Map<number, number[]>();
  const held = new Map<number, number[]>();
  const cards: number[] = [];
  const melds: number[] = [];
  const push = (m: Map<number, number[]>, k: number, i: number) =>
    m.set(k, [...(m.get(k) ?? []), i]);
  cue.things.forEach((t, i) => {
    if (t.n !== undefined) push(numbered, t.n, i);
    if (t.in !== undefined) push(held, t.in, i);
    if (t.card) cards.push(i);
    if (t.meld) melds.push(i);
    for (const text of [t.name, ...(t.also ?? [])]) {
      if (!text) continue;
      const words = wordsOf(text)
        .map((w) => w.one)
        .filter((w) => w !== 'of' && w !== 'the');
      add(words, i, false);
      // "the imp" for the Acorn Imp, "dragon" for the red dragon.
      if (words.length > 1 && !cue.fuzzy)
        for (const w of words)
          if (w.length > 2 && !FILL.has(w) && !ACT.has(w) && !/^\d+$/.test(w)) add([w], i, true);
    }
  });
  const verbs = Object.entries(cue.verbs ?? {})
    .flatMap(([verb, more]) =>
      [verb, ...more].map((v) => ({ verb, words: wordsOf(v).map((w) => w.w) })),
    )
    .sort((a, b) => b.words.length - a.words.length);
  const book = {
    cue,
    names: [...names.values()].sort((a, b) => +a.part - +b.part || b.words.length - a.words.length),
    verbs,
    numbered,
    held,
    cards,
    melds,
    noun: single(plainWords(cue.noun ?? '')),
  };
  books.set(cue, book);
  return book;
}

const NOUNS: Record<string, string[]> = {
  column: ['col', 'pile', 'stack', 'lane', 'colin', 'collum'],
  territory: ['land', 'region', 'province', 'country', 'area', 'zone', 'square', 'space'],
  parcel: ['land', 'plot', 'piece', 'area', 'region', 'territory', 'space'],
  tile: ['piece', 'spot'],
  bridge: ['lane', 'row'],
};

/** The things among `of` that lie furthest the way `side` points. */
function toward(cue: TableCue, of: number[], [dx, dy]: [number, number]): number[] {
  const placed = of.filter((i) => cue.things[i].xy);
  if (placed.length < 2) return of;
  const at = (i: number) => cue.things[i].xy!;
  let score: (i: number) => number;
  if (!dx && !dy) {
    const xs = placed.map((i) => at(i)[0]);
    const ys = placed.map((i) => at(i)[1]);
    const mx = (Math.min(...xs) + Math.max(...xs)) / 2;
    const my = (Math.min(...ys) + Math.max(...ys)) / 2;
    score = (i) => -Math.hypot(at(i)[0] - mx, at(i)[1] - my);
  } else score = (i) => at(i)[0] * dx + at(i)[1] * dy;
  const best = Math.max(...placed.map(score));
  return placed.filter((i) => score(i) >= best - 4);
}

/** A holder and everything in it. */
const within = (b: Book, of: number[]) => of.flatMap((i) => [i, ...(b.held.get(i) ?? [])]);

/**
 * What `heard` names on the table, or null when some of it means nothing
 * here. `among` holds the things a bare side such as "the left one" picks from.
 */
export function readCommand(cue: TableCue, heard: string, among?: number[]): Command | null {
  const b = bookOf(cue);
  const w = wordsOf(heard.replace(/\b(a )?(pair|couple) of\b/i, 'two '));
  if (!w.length) return null;
  const out: Command = { acted: false, said: [], breaks: [] };
  let count: number | undefined;
  let many = false;
  let to = false;
  let from = -1;
  let side: [number, number] | null = null;
  let inside = false;
  /** Mentions of bare ranks waiting for a suit, as in "5, 6 and 7 of hearts". */
  let open: Mention[] = [];
  let lastRank: number | null = null;
  let span = false;

  const isNoun = (x?: Word) =>
    !!x && !!b.noun && (x.one === b.noun || !!NOUNS[b.noun]?.includes(x.one));
  const numAt = (i: number, loose: boolean) => {
    const x = w[i];
    if (!x) return null;
    if (x.n !== undefined) return x.n;
    return loose && SOUNDS[x.w] && SOUNDS[x.w] !== '0' ? Number(SOUNDS[x.w]) : null;
  };
  const rankAt = (i: number) => {
    const x = w[i];
    if (!x || !b.cards.length) return null;
    if (x.n !== undefined) return x.n >= 2 && x.n <= 10 ? x.n : null;
    return RANKS[x.one] ?? null;
  };
  const cardsOf = (rank: number | null, suit: string | null) =>
    b.cards.filter((i) => {
      const c = cue.things[i].card!;
      return (rank === null || rankOf(c) === rank) && (!suit || c[1] === suit);
    });
  const suitAt = (i: number): [string, number] | null => {
    const j = w[i]?.w === 'of' ? i + 1 : i;
    const s = SUITS[w[j]?.w ?? ''];
    return s ? [s, j + 1] : null;
  };

  const emit = (of: number[], more: Partial<Mention> = {}, plural = false): Mention => {
    let list = of;
    const prev = out.said[out.said.length - 1];
    if (inside && prev && more.whole) {
      // "the 7 in column 3"
      prev.of = prev.of.filter((i) => list.includes(i));
      inside = false;
      return prev;
    }
    inside = false;
    if (side) list = toward(cue, list, side);
    const m: Mention = { of: list, ...more };
    if (count !== undefined) m.count = count;
    if (many || plural) m.many = true;
    if (to) m.to = true;
    count = undefined;
    many = false;
    to = false;
    side = null;
    out.said.push(m);
    return m;
  };

  const nameAt = (i: number): { name: Name; end: number; plural: boolean } | null => {
    for (const name of b.names) {
      let j = i;
      let k = 0;
      let plural = false;
      while (k < name.words.length && j < w.length) {
        if (k > 0 && (w[j].w === 'of' || w[j].w === 'the')) {
          j++;
          continue;
        }
        if (w[j].one !== name.words[k] && w[j].w !== name.words[k]) break;
        if (w[j].many) plural = true;
        j++;
        k++;
      }
      if (k === name.words.length) return { name, end: j, plural };
    }
    return null;
  };

  const nearAt = (i: number): { of: number[]; end: number } | null => {
    let best: { of: number[]; end: number; score: number } | null = null;
    for (let len = 1; len <= 3 && i + len <= w.length; len++) {
      const part = w.slice(i, i + len);
      const tail = part[len - 1];
      if (tail.n !== undefined || (len > 1 && (TOWARD.has(tail.w) || BREAK.has(tail.w)))) break;
      const said = part.map((x) => x.w).join('');
      if (said.length < 4) continue;
      for (const name of b.names) {
        if (name.part || Math.abs(name.joined.length - said.length) > 4) continue;
        const score = likeness(said, name.joined) - (len - name.words.length > 0 ? 0.03 : 0);
        if (score < 0.72) continue;
        if (!best || score > best.score + 0.001) best = { of: [...name.of], end: i + len, score };
        else if (Math.abs(score - best.score) <= 0.001 && best.end === i + len)
          best.of.push(...name.of.filter((k) => !best!.of.includes(k)));
      }
    }
    return best;
  };

  /** The melds on the table that the words from `i` name, such as "the run of hearts". */
  const meldAt = (i: number): { of: number[]; end: number } | null => {
    if (!b.melds.length) return null;
    let kind = '';
    let rank: number | null = null;
    let suit: string | null = null;
    let plural = false;
    let other = false;
    let end = i;
    for (let j = i; j < w.length; j++) {
      const y = w[j];
      const r = rankAt(j);
      if (MELDS[y.one]) kind = MELDS[y.one];
      else if (r !== null) {
        rank ??= r;
        plural ||= y.many;
      } else if (SUITS[y.w]) suit = SUITS[y.w];
      else if (y.w === 'table' || y.w === 'board') kind ||= 'any';
      else if (y.w.endsWith("'s") || ['their', 'his', 'her', 'opponent'].includes(y.one))
        other = true;
      else if (
        !['the', 'a', 'an', 'of', 'my', 'that', 'this', 'existing', 'to', 'through', 'on'].includes(
          y.w,
        )
      ) {
        // Someone's name before "run".
        if (w.slice(j + 1, j + 3).some((z) => MELDS[z.one])) other = true;
        else return null;
      }
      end = j + 1;
    }
    if (end === i) return null;
    const held = rank !== null && cardsOf(rank, suit).length > 0;
    // "4 to 7" is a run in hand. "The 8 onto the 7s" points at the table.
    if (!kind && !other && !(out.said.length === 1 && (plural || (rank !== null && !held))))
      return null;
    const of = b.melds.filter((k) => {
      const m = cue.things[k].meld!;
      const run = m.length > 1 && m[0][0] !== m[1][0];
      if ((kind === 'run' && !run) || (kind === 'set' && run)) return false;
      if (suit && !m.some((c) => c[1] === suit)) return false;
      return rank === null || m.some((c) => rankOf(c) === rank);
    });
    return { of, end };
  };

  for (let i = 0; i < w.length; ) {
    if (cue.runs && MELDS[w[i].one] && w[i].one !== 'meld') {
      // "a set of kings", "the run of hearts"
      many = true;
      i++;
      continue;
    }
    const x = w[i];
    const exact = nameAt(i);
    const full = exact && !exact.name.part ? exact : null;

    const v = b.verbs.find((v) => v.words.every((y, k) => w[i + k]?.w === y));
    if (v && !(full && full.end - i > v.words.length)) {
      if (out.verb && out.verb !== v.verb) {
        if (!cue.chain) return null;
        if (out.said.length) out.breaks.push(out.said.length);
      }
      out.verb ??= v.verb;
      out.acted = true;
      i += v.words.length;
      continue;
    }
    if (full) {
      const holder = full.name.of.some((k) => b.held.has(k));
      emit(
        holder ? within(b, full.name.of) : full.name.of,
        holder ? { whole: true } : {},
        full.plural,
      );
      open = [];
      i = full.end;
      continue;
    }

    // "column 3", "number 3", "third column"
    if (isNoun(x) || x.w === 'number') {
      const j = w[i + 1]?.w === 'number' ? i + 2 : i + 1;
      const n = numAt(j, true);
      const hit = n === null ? undefined : b.numbered.get(n);
      if (hit) {
        emit(within(b, hit), { whole: true });
        open = [];
        i = j + 1;
        continue;
      }
      if (n !== null && b.numbered.size) return null;
      i++;
      continue;
    }
    if (x.nth !== undefined && isNoun(w[i + 1])) {
      const hit = b.numbered.get(x.nth);
      if (!hit) return null;
      emit(within(b, hit), { whole: true });
      i += 2;
      continue;
    }

    // "three kings", "two dragons"
    if (x.n !== undefined && !x.many && x.n >= 2 && x.n <= 4 && count === undefined) {
      const y = w[i + 1];
      const after = y && y.w !== 'of' ? nameAt(i + 1) : null;
      if ((y?.many && rankAt(i + 1) !== null) || (after?.plural && after.name.words[0] !== x.one)) {
        count = x.n;
        i++;
        continue;
      }
    }

    const rank = rankAt(i);
    if (rank !== null) {
      const suit = suitAt(i + 1);
      const ranks = [rank];
      if (span && lastRank !== null) {
        let [p, q] = [lastRank, rank];
        if (p === 14 && q <= 6) p = 1;
        if (q === 14 && p <= 6) q = 1;
        const step = q > p ? 1 : -1;
        ranks.length = 0;
        for (let r = p + step; r !== q + step && Math.abs(q - p) < 13; r += step)
          ranks.push(r === 1 ? 14 : r);
        if (!ranks.length) ranks.push(rank);
      }
      span = false;
      for (const r of ranks) {
        open.push(emit(cardsOf(r, suit?.[0] ?? null), { rank: r }, x.many));
      }
      if (suit) {
        for (const o of open) {
          o.of = cardsOf(o.rank!, suit[0]);
          o.suit = suit[0];
        }
        open = [];
      }
      lastRank = rank;
      i = suit ? suit[1] : i + 1;
      continue;
    }
    if (b.cards.length && SUITS[x.w]) {
      const r = rankAt(i + 1);
      if (r !== null) {
        emit(cardsOf(r, SUITS[x.w]), { rank: r, suit: SUITS[x.w] }, w[i + 1].many);
        lastRank = r;
        i += 2;
      } else {
        emit(cardsOf(null, SUITS[x.w]), { suit: SUITS[x.w] }, true);
        i++;
      }
      open = [];
      continue;
    }

    if (x.n !== undefined) {
      const hit = cue.bare === false ? undefined : b.numbered.get(x.n);
      if (!hit) return null;
      emit(within(b, hit), { whole: true });
      i++;
      continue;
    }

    if (MANY.has(x.w)) {
      if (x.w === 'both') count = 2;
      many = true;
      i++;
      continue;
    }

    if (exact) {
      emit(exact.name.of, {}, exact.plural);
      i = exact.end;
      continue;
    }

    const dir = SIDES[x.w];
    if (dir && cue.things.some((t) => t.xy)) {
      const y = w[i + 1];
      const dy = y ? SIDES[y.w] : undefined;
      const both: [number, number] =
        dy && !!dy[0] !== !!dir[0] ? [dir[0] + dy[0], dir[1] + dy[1]] : dir;
      const prev = out.said[out.said.length - 1];
      const soft = x.w === 'up' || x.w === 'down';
      if (!(soft && (out.acted || prev) && !among)) {
        const next = both === dir ? i + 1 : i + 2;
        const follows = w.slice(next).some((_, k) => nameAt(next + k) || rankAt(next + k) !== null);
        const trailing = prev && ['on', 'at', 'in', 'the'].includes(w[i - 1]?.w ?? '');
        if (prev && (trailing || !follows) && prev.of.length > 1)
          prev.of = toward(cue, prev.of, both);
        else if (follows) side = both;
        else if (among) emit(toward(cue, among, both));
        else if (!prev) return null;
        i = next;
        continue;
      }
    }

    if (BREAK.has(x.w)) {
      if (out.said.length && out.breaks.at(-1) !== out.said.length)
        out.breaks.push(out.said.length);
      i++;
      continue;
    }
    if (cue.runs && TOWARD.has(x.w) && out.said.length) {
      const goal = meldAt(i + 1);
      if (goal) {
        to = true;
        count = undefined;
        many = false;
        emit(goal.of);
        i = goal.end;
        continue;
      }
    }
    if (
      cue.runs &&
      lastRank !== null &&
      ['to', 'through', 'thru'].includes(x.w) &&
      rankAt(i + 1) !== null
    ) {
      span = true;
      i++;
      continue;
    }
    if (
      (x.w === 'in' || x.w === 'from' || x.w === 'of' || x.w === 'on') &&
      out.said.length &&
      b.held.size
    ) {
      const j = w[i + 1]?.w === 'the' ? i + 2 : i + 1;
      const prev = out.said[out.said.length - 1];
      if (
        !prev.whole &&
        (isNoun(w[j]) || w[j]?.w === 'number' || (w[j]?.nth !== undefined && isNoun(w[j + 1])))
      ) {
        const n =
          w[j].nth === undefined
            ? numAt(w[j + 1]?.w === 'number' ? j + 2 : j + 1, true)
            : w[j].nth!;
        const hit = n === null ? undefined : b.numbered.get(n);
        // "7 on column 4" names where it goes unless the 7 lies there.
        if (hit && (x.w !== 'on' || prev.of.some((k) => hit.includes(cue.things[k].in ?? -1)))) {
          inside = true;
          i++;
          continue;
        }
      }
    }
    if (FROM.has(x.w)) {
      if (out.said.length === 1) from = 1;
      i++;
      continue;
    }
    if (TOWARD.has(x.w) && out.said.length) to = true;
    if (ACT.has(x.w)) {
      out.acted = true;
      i++;
      continue;
    }
    if (FILL.has(x.w) || FILL.has(x.one)) {
      // "3 to 5" may be heard as is; "5 for" stays filler.
      i++;
      continue;
    }
    if (cue.fuzzy) {
      const near = nearAt(i);
      if (near) {
        emit(near.of, { near: true });
        i = near.end;
        continue;
      }
    }
    return null;
  }
  // "to 5 from 3"
  if (from === 1 && out.said.length === 2) {
    out.said.reverse();
    delete out.said[0].to;
    out.said[1].to = true;
  }
  return out;
}

/** The verb of `cue.verbs` that a move's label starts with. */
export function verbOf(cue: TableCue, label: string): string | undefined {
  const l = plainWords(label);
  return Object.keys(cue.verbs ?? {}).find((v) => l === v || l.startsWith(`${v} `));
}
