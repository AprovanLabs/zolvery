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
}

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
  };
}

export function screenOf(seen: Sighting, groups: number[][]): Screen {
  const read = seen.spots.map((s) => readOf(s.label, s.text));
  const open = seen.spots.flatMap((s, i) => {
    if (!read[i].full || s.kind === 'line' || s.kind === 'die') return [];
    // A card inside a pile is reached through its pile.
    if (s.within >= 0 && seen.spots[s.within].kind === 'pile') return [];
    if (s.kind === 'thing' && (s.w * s.h > seen.w * seen.h * 0.3 || s.label.length > 60)) return [];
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
  const placed = part.targets.filter((t) => mine.get(t.t)!.place);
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

// Names.

const starts = (long: string, short: string) => !!short && long.startsWith(`${short} `);
const bare = (t: string) => !/[a-z]{2}/.test(t);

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
  key([(_, r) => r.cards[0] ?? '', (_, r) => r.cards[0] ?? ''], false);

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
    const placed = byPlace(part, mine, sc);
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
