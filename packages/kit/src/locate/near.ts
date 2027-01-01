// Finds targets on screen by what their labels say: coordinates, names,
// distinctive words, and last of all their place among equals.
import { agree, has, type Mapping } from './same';
import type { Target, TargetPart } from './targets';
import { IS, type Sighting, type Spot } from './wire';
import {
  cardsIn,
  headOf,
  numbered,
  numbersIn,
  type Place,
  placeIn,
  plain,
  restOf,
  sideOf,
  wordsOf,
} from './words';

const mid = (s: Spot): [number, number] => [s.x + s.w / 2, s.y + s.h / 2];
const live = (s: Spot) => has(s, IS.live);

function tally<T>(list: T[], key: (x: T) => string) {
  const out = new Map<string, T[]>();
  for (const x of list) {
    const k = key(x);
    if (!k) continue;
    const l = out.get(k);
    if (l) l.push(x);
    else out.set(k, [x]);
  }
  return out;
}

/** Everything read once from one sighting. */
export interface Screen {
  seen: Sighting;
  groups: number[][];
  read: Read[];
  /** Spots that can stand for a target named in words. */
  open: number[];
}

interface Read {
  full: string;
  head: string;
  text: string;
  place: Place | null;
  side: string;
  words: Set<string>;
  cards: string[];
  nums: Map<string, string>;
  /** What follows a colon, up to the next comma. */
  detail: string;
  /** The name without "empty" before it. */
  bare: string;
}

const detailOf = (t: string) => {
  const at = t.indexOf(':');
  return at < 0 ? '' : plain(t.slice(at + 1).split(/[,;]/)[0]);
};

function readOf(label: string, text = ''): Read {
  return {
    full: plain(label),
    head: headOf(label),
    text: plain(text),
    place: placeIn(label),
    side: sideOf(label),
    words: new Set(wordsOf(restOf(label))),
    cards: cardsIn(label),
    nums: numbered(label),
    detail: detailOf(label),
    bare: headOf(label).replace(/^empty (?=\S)/, ''),
  };
}

export function screenOf(seen: Sighting, groups: number[][]): Screen {
  const read = seen.spots.map((s) => readOf(s.label, s.text));
  const open = seen.spots.flatMap((s, i) => {
    if (!read[i].full || s.kind === 'line' || s.kind === 'die') return [];
    // A card inside a pile is reached through its pile.
    if (s.within >= 0 && seen.spots[s.within].kind === 'pile') return [];
    if (
      s.kind === 'thing' &&
      (s.w * s.h > seen.w * seen.h * 0.3 || (s.label.length > 60 && !read[i].detail))
    )
      return [];
    return [i];
  });
  return { seen, groups, read, open };
}

// Coordinates.

const file = (p: Place) => ('sq' in p ? p.sq.charCodeAt(0) - 96 : p.rc[1]);
const rank = (p: Place) => ('sq' in p ? +p.sq.slice(1) : p.rc[0]);

/** A key for a cell or for the line on one of its sides. */
function cellKey(r: number, c: number, side: string) {
  switch (side) {
    case 'top':
      return `h${r},${c}`;
    case 'bottom':
      return `h${r + 1},${c}`;
    case 'left':
      return `v${r},${c}`;
    case 'right':
      return `v${r},${c + 1}`;
    default:
      return `${r},${c}`;
  }
}

/** How well the words left after the coordinates agree. Null when they say nothing. */
function likeness(pairs: [Set<string>, Set<string>][]): number | null {
  const fa = new Map<string, number>();
  const fb = new Set<string>();
  for (const [a, b] of pairs) {
    for (const w of a) fa.set(w, (fa.get(w) ?? 0) + 1);
    for (const w of b) fb.add(w);
  }
  let n = 0;
  let hit = 0;
  for (const [a, b] of pairs) {
    const mine = [...a].filter((w) => fb.has(w) && fa.get(w)! < pairs.length * 0.8);
    if (!mine.length) continue;
    n++;
    if (mine.some((w) => b.has(w))) hit++;
  }
  return n >= 3 ? hit / n : null;
}

function layout(pairs: [Target, Spot][]) {
  const p = pairs.filter(([t]) => t.at);
  if (p.length < 3) return [1, 1];
  return [0, 1].map((k) =>
    agree(
      p.map(([t]) => t.at![k]),
      p.map(([, s]) => mid(s)[k]),
    ),
  );
}

function byPlace(part: TargetPart, mine: Map<number, Read>, sc: Screen): Mapping | null {
  let placed = part.targets.filter((t) => mine.get(t.t)!.place);
  // Worked-out rows say nothing on a board the game names in squares.
  if (placed.some((t) => !t.guessed && 'sq' in mine.get(t.t)!.place!))
    placed = placed.filter((t) => !t.guessed);
  if (!placed.length) return null;
  const rcA = 'rc' in mine.get(placed[0].t)!.place!;
  const fits: { map: Mapping; score: number }[] = [];
  sc.groups.forEach((g, k) => {
    const spots = g.filter((i) => sc.read[i].place);
    if (!spots.length) return;
    const rcB = 'rc' in sc.read[spots[0]].place!;
    const topA = Math.max(...placed.map((t) => rank(mine.get(t.t)!.place!)));
    const topB = Math.max(...spots.map((i) => rank(sc.read[i].place!)));
    const wideA = Math.max(...placed.map((t) => file(mine.get(t.t)!.place!)));
    const wideB = Math.max(...spots.map((i) => file(sc.read[i].place!)));
    const cross = rcA !== rcB;
    // Crossing between notations needs the whole board on both sides. A mini
    // grid may keep one spare column for buttons.
    const spare = rcA && part.kind === 'grid' && wideA === wideB + 1;
    if (cross && (topA !== topB || (wideA !== wideB && !spare) || placed.length < 4)) return;
    const key = (r: Read) => {
      const p = r.place!;
      const row = cross && 'sq' in p ? topA + 1 - rank(p) : rank(p);
      return cellKey(row, file(p), r.side);
    };
    const a = tally(placed, (t) => key(mine.get(t.t)!));
    const b = tally(spots, (i) => key(sc.read[i]));
    const map: Mapping = new Map();
    const pairs: [Target, number][] = [];
    for (const [c, ts] of a) {
      const is = b.get(c);
      if (ts.length !== 1 || is?.length !== 1) continue;
      map.set(ts[0].t, is[0]);
      pairs.push([ts[0], is[0]]);
    }
    if (!map.size || map.size < placed.length * 0.6) return;
    const like = likeness(pairs.map(([t, i]) => [mine.get(t.t)!.words, sc.read[i].words]));
    const [x, y] = layout(pairs.map(([t, i]) => [t, sc.seen.spots[i]]));
    const firsts = pairs.filter(([t]) => t.first);
    const lives = pairs.filter(([, i]) => live(sc.seen.spots[i]));
    const both = firsts.filter(([, i]) => live(sc.seen.spots[i])).length;
    const tells = firsts.length && lives.length && lives.length < pairs.length;
    const inside = tells ? both / Math.min(firsts.length, lives.length) : 1;
    if (cross) {
      if (x < 0.8 || y < 0.8) return;
      if (like !== null ? like < 0.6 : !(tells && inside >= 0.8)) return;
      if (spare && (like ?? 0) < 0.8) return;
    } else {
      if (like !== null && like < 0.3) return;
      if (inside < 0.5 && (like ?? 0) < 0.7) return;
      if (Math.max(Math.abs(x), Math.abs(y)) < 0.5) return;
    }
    const named = !!sc.seen.groups[k].label && plain(sc.seen.groups[k].label) === plain(part.label);
    fits.push({
      map,
      score: map.size / placed.length + (like ?? 0.5) + (lives.length ? 1 : 0) + (named ? 0.5 : 0),
    });
  });
  fits.sort((p, q) => q.score - p.score);
  if (!fits.length || (fits[1] && fits[0].score - fits[1].score < 0.3)) return null;
  return fits[0].map;
}

/** Numbers the lines that values fall on, from the lowest. */
function ranker(values: number[], slack: number) {
  const lines: number[] = [];
  for (const v of [...values].sort((a, b) => a - b))
    if (!lines.length || v - lines[lines.length - 1] > slack) lines.push(v);
  return (v: number) => lines.findLastIndex((l) => v >= l - slack);
}

/**
 * Finds cells named by row and column on a board whose cells name none, when
 * both have the same shape and show the same things.
 */
function byShape(part: TargetPart, mine: Map<number, Read>, sc: Screen): Mapping | null {
  const placed = part.targets.filter((t) => mine.get(t.t)!.place);
  if (placed.length < 6) return null;
  if (placed.some((t) => t.guessed || mine.get(t.t)!.side || !('rc' in mine.get(t.t)!.place!)))
    return null;
  const at = (t: Target) => mine.get(t.t)!.place!;
  const rows = [...new Set(placed.map((t) => rank(at(t))))].sort((a, b) => a - b);
  const cols = [...new Set(placed.map((t) => file(at(t))))].sort((a, b) => a - b);
  if (rows.length < 2 || cols.length < 2) return null;
  const cells = new Map(
    placed.map((t) => [`${rows.indexOf(rank(at(t)))},${cols.indexOf(file(at(t)))}`, t]),
  );
  if (cells.size !== placed.length) return null;
  const fits: Mapping[] = [];
  for (const g of sc.groups) {
    if (g.length !== placed.length || g.some((i) => sc.read[i].place)) continue;
    const spots = g.map((i) => sc.seen.spots[i]);
    const side = Math.min(...spots.map((s) => Math.min(s.w, s.h)));
    const row = ranker(
      spots.map((s) => mid(s)[1]),
      side / 2,
    );
    const col = ranker(
      spots.map((s) => mid(s)[0]),
      side / 2,
    );
    const map: Mapping = new Map();
    let same = 0;
    let odd = 0;
    for (const i of g) {
      const s = sc.seen.spots[i];
      const t = cells.get(`${row(mid(s)[1])},${col(mid(s)[0])}`);
      if (!t || map.has(t.t)) break;
      map.set(t.t, i);
      const face = plain(t.text ?? '');
      const shown = plain(s.text);
      if (face && face === shown) same++;
      else if (face || shown) odd++;
    }
    if (map.size === placed.length && same >= 3 && !odd) fits.push(map);
  }
  return fits.length === 1 ? fits[0] : null;
}

// Names.

const starts = (long: string, short: string) => !!short && long.startsWith(`${short} `);
const bare = (t: string) => !/[a-z]{2}/.test(t);

/** Whether a label opens with "empty", as "Empty free cell 1" does for "Free cell 1: empty". */
const emptied = (a: Read, b: Read) =>
  a.bare !== a.head && a.bare === b.head && /\bempty\b/.test(b.full);

/** The numbered name a label opens with, such as "your pit 3". */
function opening(label: string) {
  const h = headOf(label);
  const m = /^((?:[a-z]+ ){0,2}?)([a-z]{3,}) (\d{1,3})$/.exec(h);
  if (!m || !numbered(h).has(m[2])) return null;
  return { lead: m[1].trim(), noun: m[2], n: m[3] };
}

type Keyer = [(t: Target, r: Read) => string, (i: number, r: Read) => string];

/** Pairs by a key both sides share. Equal runs of the same length pair in order. */
function byKey(
  targets: Target[],
  spots: number[],
  mine: Map<number, Read>,
  sc: Screen,
  [ka, kb]: Keyer,
  out: Mapping,
  taken: Set<number>,
  runs: boolean,
) {
  const a = tally(
    targets.filter((t) => !out.has(t.t)),
    (t) => ka(t, mine.get(t.t)!),
  );
  const b = tally(
    spots.filter((i) => !taken.has(i)),
    (i) => kb(i, sc.read[i]),
  );
  for (const [k, ts] of a) {
    let is = b.get(k);
    if (!is) continue;
    if (is.length > ts.length) {
      // A control beats a picture of the same name.
      const ctl = is.filter((i) => has(sc.seen.spots[i], IS.control));
      if (ctl.length === ts.length) is = ctl;
    }
    if (is.length !== ts.length || (ts.length > 1 && !runs)) continue;
    ts.forEach((t, n) => {
      out.set(t.t, is[n]);
      taken.add(is[n]);
    });
  }
}

const ALIKE: Record<string, string[]> = {
  reset: ['start over', 'restart'],
  restart: ['start over', 'reset'],
  'start over': ['reset', 'restart'],
};

/** Whether the numbers in two labels contradict each other. */
function clash(a: string, b: string) {
  const x: string[] = numbersIn(a);
  const y: string[] = numbersIn(b);
  return x.length > 0 && y.length > 0 && !x.some((n) => y.includes(n));
}

/** How well one target's words fit one spot, from 0 to 1. */
function fit(t: Target, a: Read, b: Read, weight: (w: string) => number): number {
  if (!b.full) return 0;
  if (a.full === b.full) return 1;
  if (a.place || b.place) return 0;
  if (a.cards.length && b.cards.length) return a.cards[0] === b.cards[0] ? 0.9 : 0;
  for (const [w, n] of a.nums) if (b.nums.has(w) && b.nums.get(w) !== n) return 0;
  const text = plain(t.text ?? '');
  const named = (t.kind === 'choice' || t.kind === 'pile') && text && !bare(text) ? text : '';
  if (named && (named === b.full || named === b.head)) return 0.95;
  if (a.head && a.head === b.head) return clash(a.full, b.full) ? 0.6 : 0.92;
  if (emptied(a, b)) return 0.92;
  for (const al of [...t.aliases, ...(ALIKE[a.head] ?? [])]) {
    const p = plain(al);
    if (p && !bare(p) && (p === b.full || p === b.head)) return 0.8;
  }
  if (clash(a.head, b.head)) return 0;
  const oa = opening(a.head);
  const ob = opening(b.head);
  if (oa && ob && oa.noun === ob.noun && oa.n === ob.n && (!oa.lead || !ob.lead)) return 0.85;
  if (!bare(a.head) && starts(b.head, a.head)) return 0.82;
  // A list item numbered on screen, such as "2 River floods land".
  if (!bare(a.head) && starts(b.head.replace(/^\d+ /, ''), a.head)) return 0.8;
  if (!bare(b.head) && starts(a.head, b.head)) return 0.8;
  if (named && starts(b.head, named)) return 0.8;

  // Distinctive words in common.
  const sum = (ws: Iterable<string>) => {
    let n = 0;
    for (const w of ws) n += weight(w);
    return n;
  };
  const ha = new Set(wordsOf(a.head));
  const hb = new Set(wordsOf(b.head));
  const score = (x: Set<string>, y: Set<string>) => {
    const both = [...x].filter((w) => y.has(w));
    const named = both.filter((w) => !/^\d+$/.test(w));
    if (!named.length) return 0;
    const s = sum(both);
    const [p, q] = [sum(x), sum(y)];
    const whole = (0.9 * s) / Math.min(p, q);
    // Two telling words that make up all of one label are a strong sign.
    const even = (2 * s) / (p + q);
    if (named.length > 1 && s >= Math.min(p, q) * 0.99) return 0.8 + 0.2 * even;
    return Math.max(even, named.length > 1 ? whole : whole * 0.8);
  };
  if (clash(a.full, b.full)) return 0;
  return 0.85 * Math.max(score(ha, hb), score(a.words, b.words), score(ha, b.words) * 0.9);
}

function weigher(sets: Set<string>[]) {
  const df = new Map<string, number>();
  for (const s of sets) for (const w of s) df.set(w, (df.get(w) ?? 0) + 1);
  const n = sets.length + 1;
  return (w: string) => Math.log(1 + n / (df.get(w) ?? 1)) * (/^\d+$/.test(w) ? 0.7 : 1);
}

/** The one best of some scores, when it clearly beats the rest. */
function clear(list: { i: number; s: number }[], least: number, margin: number) {
  list.sort((p, q) => q.s - p.s);
  const [one, two] = list;
  return one && one.s >= least && (!two || one.s - two.s >= margin) ? one : null;
}

function byWords(
  part: TargetPart,
  mine: Map<number, Read>,
  sc: Screen,
  out: Mapping,
  taken: Set<number>,
) {
  const targets = part.targets.filter((t) => t.kind !== 'line' && !mine.get(t.t)!.place);
  if (!targets.length || targets.length > 120) return;
  if (part.sizes && !out.size) {
    const laid = inOrder(part, mine, sc, taken);
    if (laid) {
      for (const [t, i] of laid) {
        out.set(t, i);
        taken.add(i);
      }
      return;
    }
  }
  const all = sc.open.filter(
    (i) =>
      !sc.read[i].place &&
      // A button in mini mode is a button on screen.
      ((part.kind !== 'choices' && part.kind !== 'grid') || has(sc.seen.spots[i], IS.control)),
  );
  const spots = all.filter((i) => !taken.has(i));
  if (!spots.length) return;
  const runs = part.kind === 'hand' || part.kind === 'keys';
  const key = (k: Keyer, many = runs) => byKey(targets, spots, mine, sc, k, out, taken, many);

  if (part.kind === 'groups') {
    // Things to arrange may show only a number, such as "10" in "10 King".
    // A card drawn inside a control counts once, as that control.
    const ctl = spots.filter((i) => {
      const s = sc.seen.spots[i];
      return has(s, IS.control) && !(s.within >= 0 && has(sc.seen.spots[s.within], IS.control));
    });
    const face = (t: Target) => plain(t.text ?? '');
    const faces = new Set(targets.map(face));
    const got: Mapping = new Map();
    const keyB = (_: number, r: Read) => {
      const n = /^(\d+) /.exec(r.head)?.[1];
      return !faces.has(r.head) && n && faces.has(n) ? n : r.head;
    };
    byKey(targets, ctl, mine, sc, [face, keyB], got, new Set(), false);
    if (got.size >= Math.max(2, targets.length * 0.8)) {
      for (const [t, i] of got) {
        out.set(t, i);
        taken.add(i);
      }
      return;
    }
  }
  if (part.kind === 'keys' || (part.kind === 'hand' && targets.every((t) => !t.code))) {
    // Short faces count only when most of the set is there.
    const got: Mapping = new Map();
    const ctl = spots.filter((i) => has(sc.seen.spots[i], IS.control));
    byKey(
      targets,
      ctl,
      mine,
      sc,
      [(t) => plain(t.text ?? ''), (_, r) => r.head],
      got,
      new Set(),
      true,
    );
    if (got.size >= Math.max(2, targets.length * 0.8)) {
      for (const [t, i] of got) {
        out.set(t, i);
        taken.add(i);
      }
      return;
    }
    if (part.kind === 'keys') return;
  }
  const word = (k: string) => (bare(k) ? '' : k);
  key([(_, r) => word(r.full), (_, r) => r.full]);
  key([(_, r) => word(r.head), (_, r) => r.head]);
  if (part.kind === 'scene') byCard(targets, mine, sc, out, taken);
  key([(_, r) => r.cards[0] ?? '', (_, r) => r.cards[0] ?? ''], false);
  key(
    [
      (_, r) => (r.bare !== r.head ? word(r.bare) : ''),
      (_, r) => (/\bempty\b/.test(r.full) ? r.head : ''),
    ],
    false,
  );
  // Things told apart by what follows the colon, such as "Order: 2 apples for 5 points".
  const told = (r: Read) => (r.detail.split(' ').length >= 3 && !bare(r.detail) ? r.detail : '');
  const kin = (r: Read, o: Read) => {
    const last = r.head.split(' ').at(-1);
    return !!last && o.head.split(' ').includes(last);
  };
  const details: Mapping = new Map();
  byKey(
    targets,
    spots,
    mine,
    sc,
    [(_, r) => told(r), (_, r) => told(r)],
    details,
    new Set(taken),
    false,
  );
  for (const [t, i] of details)
    if (kin(mine.get(t)!, sc.read[i])) {
      out.set(t, i);
      taken.add(i);
    }

  if (part.kind === 'scene') byOwner(targets, spots, sc, out, taken);

  const left = targets.filter((t) => !out.has(t.t));
  const free = spots.filter((i) => !taken.has(i));
  if (!left.some((t) => t.live) || !free.length) return;
  const weight = weigher([
    ...targets.map((t) => mine.get(t.t)!.words),
    ...spots.map((i) => sc.read[i].words),
  ]);
  const rows = left.map((t) =>
    free
      .map((i) => ({ i, s: fit(t, mine.get(t.t)!, sc.read[i], weight) }))
      .filter((c) => c.s > 0.3),
  );
  const best = new Map<number, { n: number; s: number; next: number }>();
  rows.forEach((row, n) => {
    // An idle target that fits several spots alike, such as a person's name
    // beside their buttons, stands in nobody's way.
    const top = Math.max(0, ...row.map((c) => c.s));
    if (!left[n].live && row.filter((c) => c.s === top).length > 1) return;
    for (const { i, s } of row) {
      const b = best.get(i);
      if (!b) best.set(i, { n, s, next: 0 });
      else if (s > b.s) best.set(i, { n, s, next: b.s });
      else if (s > b.next) b.next = s;
    }
  });
  const won: [Target, number, number][] = [];
  const gone = all.filter((i) => taken.has(i));
  rows.forEach((row, n) => {
    const c = clear(row, 0.5, 0.12);
    if (!c) return;
    // Spots already claimed still count as rivals, or the last of several
    // look-alikes would seem clear.
    const t = left[n];
    if (c.s < 0.9 && gone.some((i) => fit(t, mine.get(t.t)!, sc.read[i], weight) > c.s - 0.12))
      return;
    const b = best.get(c.i)!;
    if (b.n !== n || b.s - b.next < 0.12) return;
    won.push([left[n], c.i, c.s]);
  });
  for (const [t, i, s] of won) {
    if (s < 0.78) {
      // Looser fits need company: others of this part found in the same group.
      const g = sc.seen.spots[i].group;
      const kin =
        won.filter(([, j]) => j !== i && sc.seen.spots[j].group === g).length +
        [...out.values()].filter((j) => sc.seen.spots[j].group === g).length;
      if (!kin || !has(sc.seen.spots[i], IS.control)) continue;
    }
    out.set(t.t, i);
    taken.add(i);
  }
  if (runs) {
    // Twins in a hand pair up in order.
    const twins = tally(
      left.filter((t) => !out.has(t.t)),
      (t) => mine.get(t.t)!.full,
    );
    for (const ts of twins.values()) {
      if (ts.length < 2) continue;
      const row = rows[left.indexOf(ts[0])]
        .filter((c) => !taken.has(c.i))
        .sort((p, q) => q.s - p.s);
      const top = row.filter((c) => c.s === row[0].s && c.s >= 0.78);
      if (top.length !== ts.length) continue;
      top
        .sort((p, q) => p.i - q.i)
        .forEach((c, n) => {
          out.set(ts[n].t, c.i);
          taken.add(c.i);
        });
    }
  }
  byNearness(part, mine, sc, out, taken, weight);
}

/**
 * Things to arrange that lie on a board in the same order, each group a row
 * as wide as the board. Most of them have to say the same.
 */
function inOrder(
  part: TargetPart,
  mine: Map<number, Read>,
  sc: Screen,
  taken: Set<number>,
): Mapping | null {
  const { targets } = part;
  const { spots, groups } = sc.seen;
  const says = (t: Target, i: number) => {
    const name = mine.get(t.t)!.full;
    const there = wordsOf(restOf(spots[i].label));
    const want = wordsOf(name);
    return want.length > 0 && want.every((w) => there.includes(w));
  };
  const fits: Mapping[] = [];
  groups.forEach((g, k) => {
    if (g.kind !== 'grid' || !part.sizes!.every((n) => n === g.cols)) return;
    const row = sc.groups[k]
      .filter((i) => !taken.has(i))
      .sort((p, q) => mid(spots[p])[1] - mid(spots[q])[1] || mid(spots[p])[0] - mid(spots[q])[0]);
    let best = 0;
    let at = -1;
    let tie = false;
    for (let o = 0; o + targets.length <= row.length; o += g.cols) {
      const n = targets.filter((t, j) => says(t, row[o + j])).length;
      if (n > best) [best, at, tie] = [n, o, false];
      else if (n === best) tie = true;
    }
    if (tie || at < 0 || best < Math.max(3, targets.length * 0.6)) return;
    // What disagrees may only be an empty place.
    const odd = targets.some((t, j) => !says(t, row[at + j]) && has(spots[row[at + j]], IS.full));
    if (!odd) fits.push(new Map(targets.map((t, j) => [t.t, row[at + j]])));
  });
  return fits.length === 1 ? fits[0] : null;
}

/** Whose a thing is, and the rest of its name: "Theo's keys" or "You are unguarded". */
function owned(label: string) {
  const m = /^\s*(?:(your|you are|you're)|(.+?)(?:['’]s| is))\s+(.+)$/i.exec(label);
  if (!m) return null;
  return { who: m[1] ? 'you' : plain(m[2]), rest: m[3] };
}

/** Finds things inside an area that names their owner, such as "Keys" in "Theo's nest". */
function byOwner(targets: Target[], spots: number[], sc: Screen, out: Mapping, taken: Set<number>) {
  const areas = sc.seen.groups.map((g, k) =>
    g.kind === 'other' && sc.groups[k].some((i) => sc.seen.spots[i].within >= 0)
      ? (owned(g.label)?.who ?? '')
      : '',
  );
  if (!areas.some(Boolean)) return;
  const core = (t: string) =>
    wordsOf(headOf(t))
      .filter((w) => !/^\d+$/.test(w))
      .join(' ');
  const a = tally(
    targets.filter((t) => !out.has(t.t)),
    (t) => {
      const o = owned(t.label);
      const c = o && core(o.rest);
      return c ? `${o!.who}|${c}` : '';
    },
  );
  const b = tally(spots, (i) => {
    const who = areas[sc.seen.spots[i].group];
    const c = who && core(sc.seen.spots[i].label);
    return c ? `${who}|${c}` : '';
  });
  for (const [k, ts] of a) {
    const is = b.get(k);
    if (ts.length !== 1 || is?.length !== 1 || taken.has(is[0])) continue;
    out.set(ts[0].t, is[0]);
    taken.add(is[0]);
  }
}

/** Finds a card named outright, also when it lies in a pile. */
function byCard(
  targets: Target[],
  mine: Map<number, Read>,
  sc: Screen,
  out: Mapping,
  taken: Set<number>,
) {
  const { spots } = sc.seen;
  const cards = spots.flatMap((s, i) =>
    s.kind === 'card' && !has(s, IS.down) && sc.read[i].cards.length === 1 ? [i] : [],
  );
  if (!cards.length) return;
  const a = tally(
    targets.filter((t) => !out.has(t.t)),
    (t) => {
      const r = mine.get(t.t)!;
      // Only a label that opens with the card stands for the card itself.
      return r.cards.length === 1 && cardsIn(r.head.split(' ').slice(0, 3).join(' ')).length
        ? r.cards[0]
        : '';
    },
  );
  const b = tally(cards, (i) => sc.read[i].cards[0]);
  for (const [k, ts] of a) {
    const is = b.get(k);
    if (ts.length !== 1 || is?.length !== 1) continue;
    const [t] = ts;
    const i = is[0];
    const up = spots[i].within;
    if (taken.has(i) || (up >= 0 && taken.has(up))) continue;
    const r = mine.get(t.t)!;
    if (up >= 0 && [...r.nums].some(([w, n]) => (sc.read[up].nums.get(w) ?? n) !== n)) continue;
    out.set(t.t, i);
    taken.add(i);
    if (up >= 0) taken.add(up);
  }
  // A pile known by the card on top of it.
  for (const t of targets) {
    const r = mine.get(t.t)!;
    if (out.has(t.t) || r.cards.length !== 1 || !/\bon top\b/.test(r.full)) continue;
    const is = b.get(r.cards[0]);
    const up = is?.length === 1 ? spots[is[0]].within : -1;
    if (up < 0 || taken.has(up) || spots[up].kind !== 'pile') continue;
    const head = sc.read[up].head;
    if (bare(head) || !starts(r.head, head)) continue;
    out.set(t.t, up);
    taken.add(up);
  }
}

/** Fits a line through pairs of numbers. */
function line(a: number[], b: number[]) {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let ab = 0;
  let aa = 0;
  a.forEach((v, i) => {
    ab += (v - ma) * (b[i] - mb);
    aa += (v - ma) ** 2;
  });
  const k = aa > 1e-6 ? ab / aa : 0;
  return (v: number) => mb + k * (v - ma);
}

/** Settles look-alikes by where they sit, once enough others show how the drawing maps. */
function byNearness(
  part: TargetPart,
  mine: Map<number, Read>,
  sc: Screen,
  out: Mapping,
  taken: Set<number>,
  weight: (w: string) => number,
) {
  const known = part.targets.filter((t) => t.at && out.has(t.t));
  const groups = tally(known, (t) => `${sc.seen.spots[out.get(t.t)!].group}`);
  for (const [g, anchors] of groups) {
    if (anchors.length < 3) continue;
    const pairs = anchors.map((t): [Target, Spot] => [t, sc.seen.spots[out.get(t.t)!]]);
    const [x, y] = layout(pairs);
    if (x < 0.9 || y < 0.9) continue;
    const [fx, fy] = [0, 1].map((k) =>
      line(
        pairs.map(([t]) => t.at![k]),
        pairs.map(([, s]) => mid(s)[k]),
      ),
    );
    const members = sc.groups[+g];
    const reach = Math.max(24, 1.2 * Math.min(...members.map((i) => sc.seen.spots[i].w)));
    const off = (t: Target, i: number) => {
      const [px, py] = mid(sc.seen.spots[i]);
      return Math.hypot(fx(t.at![0]) - px, fy(t.at![1]) - py);
    };
    if (anchors.some((t) => off(t, out.get(t.t)!) > reach)) continue;
    const left = part.targets.filter((t) => t.at && !out.has(t.t) && !mine.get(t.t)!.place);
    for (const t of left) {
      const near = members
        .filter((i) => !taken.has(i) && sc.open.includes(i))
        .map((i) => ({ i, d: off(t, i) }))
        .sort((p, q) => p.d - q.d);
      const [one, two] = near;
      if (!one || one.d > reach || (two && two.d < one.d * 2)) continue;
      if (left.some((o) => o !== t && off(o, one.i) < one.d * 2)) continue;
      if (fit(t, mine.get(t.t)!, sc.read[one.i], weight) < 0.3) continue;
      out.set(t.t, one.i);
      taken.add(one.i);
    }
  }
}

// Position among equals.

/** Orders things as they are read: rows from the top, then left to right. */
function reading<T>(list: T[], at: (x: T) => [number, number], slack: number): T[] {
  const down = [...list].sort((p, q) => at(p)[1] - at(q)[1]);
  const out: T[] = [];
  let row: T[] = [];
  for (const x of down) {
    if (row.length && at(x)[1] - at(row[0])[1] > slack) {
      out.push(...row.sort((p, q) => at(p)[0] - at(q)[0]));
      row = [];
    }
    row.push(x);
  }
  return [...out, ...row.sort((p, q) => at(p)[0] - at(q)[0])];
}

function byOrder(
  part: TargetPart,
  mine: Map<number, Read>,
  sc: Screen,
  out: Mapping,
  taken: Set<number>,
) {
  const targets = part.targets.filter((t) => t.kind !== 'line');
  if (targets.length < 2 || targets.length > 40 || out.size) return;
  if (targets.some((t) => mine.get(t.t)!.place)) return;
  const fits: Mapping[] = [];
  sc.groups.forEach((g) => {
    const spots = g.filter((i) => has(sc.seen.spots[i], IS.control) && !taken.has(i));
    if (spots.length !== targets.length || spots.length !== g.length) return;
    if (spots.some((i) => sc.read[i].place || !sc.open.includes(i))) return;
    const tall = Math.min(...spots.map((i) => sc.seen.spots[i].h));
    const b = reading(spots, (i) => mid(sc.seen.spots[i]), tall / 2);
    const a = targets.every((t) => t.at) ? reading(targets, (t) => t.at!, 0.05) : targets;
    const pairs = a.map((t, n): [Target, number] => [t, b[n]]);
    const [x, y] = layout(pairs.map(([t, i]) => [t, sc.seen.spots[i]]));
    if (x < 0.8 || y < 0.8) return;
    // Every pair shares something, and the pairing beats any shifted one.
    const shared = (t: Target, i: number) => {
      let n = 0;
      for (const w of mine.get(t.t)!.words) if (sc.read[i].words.has(w)) n++;
      return n;
    };
    const total = (shift: number) =>
      pairs.reduce((n, [t], k) => n + shared(t, b[(k + shift) % b.length]), 0);
    const now = total(0);
    if (pairs.some(([t, i]) => !shared(t, i) || clash(mine.get(t.t)!.full, sc.read[i].full)))
      return;
    for (let k = 1; k < b.length; k++) if (total(k) >= now) return;
    fits.push(new Map(pairs.map(([t, i]) => [t.t, i])));
  });
  if (fits.length === 1)
    for (const [t, i] of fits[0]) {
      out.set(t, i);
      taken.add(i);
    }
}

/** Targets of one part found by their labels or positions. */
export function nearTo(part: TargetPart, sc: Screen, known: Mapping, taken: Set<number>): Mapping {
  const out: Mapping = new Map(known);
  if (part.kind === 'dice' || part.kind === 'roster' || !part.targets.length) return out;
  const mine = new Map(part.targets.map((t) => [t.t, readOf(t.label)]));
  if (!out.size) {
    const placed = byPlace(part, mine, sc) ?? byShape(part, mine, sc);
    if (placed) {
      for (const [t, i] of placed)
        if (!taken.has(i)) {
          out.set(t, i);
          taken.add(i);
        }
      // What is left in a spare column is a button.
      if (part.kind === 'grid')
        for (const t of part.targets)
          if (!out.has(t.t) && t.guessed)
            mine.set(t.t, readOf(restOf(t.label).replace(/^[\s,]+/, '')));
    }
  }
  if (part.targets.some((t) => t.live && !out.has(t.t))) {
    byWords(part, mine, sc, out, taken);
    byOrder(part, mine, sc, out, taken);
  }
  return out;
}

/** A control with the same name as a move. */
export function byMove(label: string, sc: Screen): number | null {
  const a = plain(label);
  if (bare(a)) return null;
  const same = sc.open.filter(
    (i) =>
      has(sc.seen.spots[i], IS.control) &&
      !sc.read[i].place &&
      (sc.read[i].full === a || sc.read[i].head === a),
  );
  return same.length === 1 ? same[0] : null;
}

/** The puzzle tool a move asks for, by the name the kit gives its button. */
const TOOLS: [string, RegExp][] = [
  [
    'hint',
    /^(?:(?:take|get|use|ask for|show|give me|play|buy) )?(?:(?:a|an|another|one|the) )?hint\b/,
  ],
  ['check', /^check\b/],
  ['reveal', /^reveal\b/],
  ['undo', /^undo\b/],
  ['reset', /^(?:start over|restart|reset)\b/],
  ['clear', /^(?:clear|start over|reset)\b/],
];

/**
 * The control a move without a target presses, when the control's name is
 * shorter or longer: a puzzle tool, an alias, or the same opening words.
 */
export function byTool(label: string, aliases: string[], sc: Screen): number | null {
  const a = plain(label);
  if (bare(a)) return null;
  const ctl = sc.open.filter((i) => sc.seen.spots[i].kind === 'control' && !sc.read[i].place);
  const one = (l: number[]) => (l.length === 1 ? l[0] : null);
  for (const [tool, re] of TOOLS) {
    if (!re.test(a)) continue;
    const hit = one(ctl.filter((i) => sc.seen.spots[i].id === tool));
    if (hit !== null) return hit;
  }
  const names = aliases.map(plain).filter((n) => n && !bare(n));
  const alias = one(ctl.filter((i) => names.includes(sc.read[i].full)));
  if (alias !== null) return alias;
  return one(
    ctl.filter((i) => {
      const b = sc.read[i].full;
      return b.includes(' ') && !bare(b) && starts(a, b) && !clash(a, b);
    }),
  );
}

/** The one control a move names by number, such as "stack 3" in "Take 6 from stack 3". */
export function byMention(label: string, target: string, sc: Screen): number | null {
  const said = numbered(label);
  const own = numbered(target);
  const hits = sc.open.filter((i) => {
    if (!has(sc.seen.spots[i], IS.control)) return false;
    const o = opening(sc.read[i].head);
    return !!o && !o.lead && said.get(o.noun) === o.n && own.get(o.noun) === o.n;
  });
  return hits.length === 1 ? hits[0] : null;
}
