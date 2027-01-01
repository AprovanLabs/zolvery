// Finds targets on screen by what both sides call them: a cell's index, a
// card's code, a die's face, a key's character.
import type { Target, TargetPart } from './targets';
import { IS, type Sighting, type Spot } from './wire';
import { numbered, placeIn, placeKey, plain, restOf, wordsOf } from './words';

/** Spots of the sighting, by index, for each group. */
export function grouped(seen: Sighting): number[][] {
  const out = seen.groups.map((): number[] => []);
  seen.spots.forEach((s, i) => {
    out[s.group].push(i);
  });
  return out;
}

export const has = (s: Spot, bit: number) => (s.is & bit) !== 0;
const mid = (s: Spot): [number, number] => [s.x + s.w / 2, s.y + s.h / 2];

/** Rank agreement of two lists of numbers, from -1 to 1. */
export function agree(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 3) return 0;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return aa < 1e-9 || bb < 1e-9 ? 1 : ab / Math.sqrt(aa * bb);
}

const overlap = (a: Set<number>, b: Set<number>) => {
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return { n, share: n / (new Set([...a, ...b]).size || 1) };
};

/** Whether two sets of cells say anything about each other. */
const telling = (a: Set<number>, b: Set<number>, all: number) =>
  a.size > 0 && b.size > 0 && a.size < all && b.size < all;

interface Verdict {
  ok: boolean;
  /** How much evidence supports it. */
  score: number;
}

/** Judges whether pairing cells this way matches what both sides show. */
function judge(part: TargetPart, pairs: [Target, Spot][], strict: boolean): Verdict {
  let good = 0;
  let bad = 0;
  let turned = 0;
  let score = 0;
  let named = 0;
  let misnamed = 0;
  let shared = 0;
  let compared = 0;
  const vocabA = new Set<string>();
  const vocabB = new Set<string>();
  const rest = pairs.map(([t, s]) => {
    const a = new Set(wordsOf(restOf(t.label)));
    const b = new Set(wordsOf(`${restOf(s.label)} ${s.text}`));
    for (const w of a) vocabA.add(w);
    for (const w of b) vocabB.add(w);
    return [a, b] as const;
  });
  // Only words both sides use for some cells and not for all can tell cells apart.
  const freq = new Map<string, number>();
  for (const [a] of rest) for (const w of a) freq.set(w, (freq.get(w) ?? 0) + 1);
  const common = new Set(
    [...vocabA].filter((w) => vocabB.has(w) && freq.get(w)! < pairs.length * 0.8),
  );

  pairs.forEach(([t, s], i) => {
    const pa = placeIn(t.label);
    const pb = placeIn(s.label);
    if (pa && pb && 'rc' in pa === 'rc' in pb) {
      if (placeKey(pa) === placeKey(pb)) good++;
      // Worked-out rows count from the top, where some games count from the bottom.
      else if (
        t.guessed &&
        part.rows &&
        'rc' in pa &&
        'rc' in pb &&
        pa.rc[1] === pb.rc[1] &&
        pa.rc[0] + pb.rc[0] === part.rows + 1
      )
        turned++;
      else bad++;
    }
    const na = numbered(t.label);
    const nb = numbered(s.label);
    for (const [w, n] of na) {
      const m = nb.get(w);
      if (m === undefined) continue;
      if (m === n) named++;
      else misnamed++;
    }
    const [a, b] = rest[i];
    const mine = [...a].filter((w) => common.has(w));
    if (mine.length) {
      compared++;
      if (mine.some((w) => b.has(w))) shared++;
    }
    if (t.text && /\w/.test(t.text) && s.text && s.text.length <= 4) {
      if (plain(t.text) === plain(s.text)) shared++;
      else if (/\d/.test(t.text) && /^\d+$/.test(s.text)) misnamed++;
    }
  });

  if (turned) {
    if (good > turned) bad += turned;
    else good += turned;
  }
  if (bad > good * 0.2) return { ok: false, score: 0 };
  if (misnamed > 1 && misnamed > named * 0.25) return { ok: false, score: 0 };
  if (good) score += 3;
  if (named >= 2) score += 3;
  if (compared >= 3) {
    const share = shared / compared;
    if (share < 0.4) return { ok: false, score: 0 };
    if (share >= 0.7) score += 2;
  } else if (shared >= 2) score += 1;

  const all = pairs.length;
  const pick = (f: (t: Target, s: Spot) => boolean) =>
    new Set(pairs.flatMap(([t, s]) => (f(t, s) ? [t.j] : [])));
  const full = pick((t) => !!t.full);
  const held = pick((_, s) => has(s, IS.full));
  if (telling(full, held, all)) {
    const o = overlap(full, held);
    if (o.share >= 0.7) score += 2;
    else if (o.share < 0.3 && full.size >= 2 && held.size >= 2 && !good && !named)
      return { ok: false, score: 0 };
  }
  const first = pick((t) => t.first);
  const live = pick((_, s) => has(s, IS.live));
  if (telling(first, live, all)) {
    const o = overlap(first, live);
    const inside = o.n / Math.min(first.size, live.size);
    if (o.share >= 0.6 || (inside === 1 && o.n >= 2)) score += 2;
    else if (inside < 0.5 && !good && !named) return { ok: false, score: 0 };
  }

  // The two drawings should run the same way.
  const placed = pairs.filter(([t]) => t.at);
  const xs = agree(
    placed.map(([t]) => t.at![0]),
    placed.map(([, s]) => mid(s)[0]),
  );
  const ys = agree(
    placed.map(([t]) => t.at![1]),
    placed.map(([, s]) => mid(s)[1]),
  );
  const sure = good >= 3 || named >= 3;
  if (part.kind === 'grid') {
    if ((xs < 0.8 || ys < 0.8) && !sure) return { ok: false, score: 0 };
    if (xs < -0.5 && ys < -0.5 && good < all / 2) return { ok: false, score: 0 };
    return { ok: !strict || score >= 2, score: score + 1 };
  }
  if (!sure && Math.max(Math.abs(xs), Math.abs(ys)) < 0.6) return { ok: false, score: 0 };
  return { ok: score >= 2, score };
}

/** Cells of one board on screen by their index. */
function byIndex(seen: Sighting, g: number[]) {
  const out = new Map<number, number>();
  for (const i of g) {
    const n = Number(seen.spots[i].id);
    if (!/^\d+$/.test(seen.spots[i].id) || out.has(n)) return null;
    out.set(n, i);
  }
  return out;
}

export type Mapping = Map<number, number>;

function board(part: TargetPart, seen: Sighting, groups: number[][]): Mapping | null {
  const cells = part.targets.filter((t) => t.kind === 'cell');
  if (!cells.length) return null;
  const fits: { map: Mapping; score: number }[] = [];
  seen.groups.forEach((g, k) => {
    if (g.kind !== 'grid' && g.kind !== 'free' && g.kind !== 'places') return;
    const idx = byIndex(seen, groups[k]);
    if (!idx?.size) return;
    const top = Math.max(...idx.keys());
    if (top >= part.size) return;
    if (part.kind === 'grid' && g.kind === 'grid' && g.cols !== part.cols) return;
    const same = idx.size === cells.length || idx.size === part.size;
    const pairs = cells.flatMap((t): [Target, Spot][] =>
      idx.has(t.j) ? [[t, seen.spots[idx.get(t.j)!]]] : [],
    );
    if (pairs.length < cells.length * 0.9) return;
    if (!same && top !== part.size - 1) return;
    const v = judge(part, pairs, !same || g.kind !== 'grid');
    if (!v.ok) return;
    // Between boards alike, prefer the one that can be played and has the same name.
    const open = cells.some((t) => t.first) && pairs.some(([, s]) => has(s, IS.live));
    const named = !!g.label && plain(g.label) === plain(part.label);
    fits.push({
      score: v.score + (open ? 0.5 : 0) + (named ? 0.25 : 0),
      map: new Map(cells.flatMap((t) => (idx.has(t.j) ? [[t.t, idx.get(t.j)!]] : []))),
    });
  });
  fits.sort((a, b) => b.score - a.score);
  if (!fits.length || (fits[1] && fits[1].score >= fits[0].score)) return null;
  return fits[0].map;
}

const says = (s: Spot, name: string) => {
  const l = plain(s.label);
  const n = plain(name);
  return l === n || l.startsWith(`${n} `);
};

const isCode = (t: Target, s: Spot) =>
  !!t.code &&
  (s.id === t.code ||
    (/^\d\d$/.test(t.code) && s.id === t.code[1] + t.code[0]) ||
    (!s.id && says(s, t.name!)));

/** Pairs targets with spots that share a key, in order when several do. */
function pairUp(
  targets: Target[],
  spots: number[],
  keyT: (t: Target) => string,
  keyS: (i: number) => string,
): Mapping {
  const out: Mapping = new Map();
  const a = new Map<string, Target[]>();
  const b = new Map<string, number[]>();
  for (const t of targets) {
    const k = keyT(t);
    if (k) a.set(k, [...(a.get(k) ?? []), t]);
  }
  for (const i of spots) {
    const k = keyS(i);
    if (k) b.set(k, [...(b.get(k) ?? []), i]);
  }
  for (const [k, ts] of a) {
    const ss = b.get(k);
    if (!ss || ss.length !== ts.length) continue;
    ts.forEach((t, i) => {
      out.set(t.t, ss[i]);
    });
  }
  return out;
}

const norm = (c: string) => (/^\d\d$/.test(c) && c[0] > c[1] ? c[1] + c[0] : c);

function hand(part: TargetPart, seen: Sighting, groups: number[][]): Mapping {
  const coded = part.targets.filter((t) => t.code);
  if (!coded.length) return new Map();
  let best: Mapping = new Map();
  let tie = false;
  seen.groups.forEach((g, k) => {
    if (g.kind !== 'hand') return;
    const cards = groups[k].filter((i) => !has(seen.spots[i], IS.down));
    const map = pairUp(
      coded,
      cards,
      (t) => norm(t.code!),
      (i) => {
        const s = seen.spots[i];
        if (s.id) return norm(s.id);
        const t = coded.find((x) => isCode(x, s));
        return t ? norm(t.code!) : '';
      },
    );
    // Most of the hand has to be there for it to be the same hand.
    if (map.size < Math.min(coded.length, Math.max(2, coded.length * 0.6))) return;
    if (map.size > best.size) {
      best = map;
      tie = false;
    } else if (map.size === best.size) tie = true;
  });
  return tie ? new Map() : best;
}

function table(part: TargetPart, seen: Sighting): Mapping {
  const out: Mapping = new Map();
  const cards = seen.spots.flatMap((s, i) =>
    s.kind === 'card' && seen.groups[s.group].kind === 'cards' && !has(s, IS.down) ? [i] : [],
  );
  const coded = part.targets.filter((t) => t.code);
  for (const t of coded) {
    const hits = cards.filter((i) => isCode(t, seen.spots[i]));
    if (hits.length !== 1) continue;
    // A pile and its own top card share a code; two piles may not.
    if (coded.some((o) => o !== t && o.kind === t.kind && norm(o.code!) === norm(t.code!)))
      continue;
    const i = hits[0];
    const up = seen.spots[i].within;
    if (t.kind === 'pile') out.set(t.t, up >= 0 ? up : i);
    else out.set(t.t, i);
  }
  return out;
}

function dice(part: TargetPart, seen: Sighting, groups: number[][]): Mapping {
  const faces = part.targets.map((t) => String(t.face)).join();
  if (!faces) return new Map();
  const fits = groups.filter(
    (g, k) =>
      seen.groups[k].kind === 'dice' &&
      g.length === part.size &&
      g.map((i) => seen.spots[i].id).join() === faces,
  );
  const live = fits.filter((g) => g.some((i) => has(seen.spots[i], IS.live)));
  const one = fits.length === 1 ? fits[0] : live.length === 1 ? live[0] : null;
  return new Map(one ? part.targets.map((t, i) => [t.t, one[i]]) : []);
}

function keys(part: TargetPart, seen: Sighting, groups: number[][]): Mapping {
  let best: Mapping = new Map();
  let tie = false;
  seen.groups.forEach((g, k) => {
    if (g.kind !== 'keys') return;
    const map = pairUp(
      part.targets,
      groups[k],
      (t) => t.text!.toLowerCase(),
      (i) => seen.spots[i].id.toLowerCase(),
    );
    if (map.size < part.targets.length * 0.6) return;
    if (map.size > best.size) {
      best = map;
      tie = false;
    } else if (map.size && map.size === best.size) tie = true;
  });
  return tie ? new Map() : best;
}

/** Targets of one part found by shared identity. */
export function sameAs(part: TargetPart, seen: Sighting, groups: number[][]): Mapping {
  switch (part.kind) {
    case 'grid':
    case 'track':
      return board(part, seen, groups) ?? new Map();
    case 'hand':
      return hand(part, seen, groups);
    case 'table':
      return table(part, seen);
    case 'dice':
      return dice(part, seen, groups);
    case 'keys':
      return keys(part, seen, groups);
    default:
      return new Map();
  }
}
