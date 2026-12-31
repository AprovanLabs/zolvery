// Rounds for Either Side. Each shows a target and six things whose values
// are hidden. The player picks the two that sit just either side of it.

export const ROUNDS = 5;
export const OFFERED = 6;
export const FULL = 100;
export const PENALTY = 20;

export type Fact = { name: string; value: number };

export type Round = {
  topic: string;
  prompt: string;
  unit: string;
  target: number;
  facts: Fact[];
};

export interface Topic {
  id: string;
  group: string;
  name: string;
  prompt: string;
  unit: string;
  /** Least distance between two values in one round. */
  gap: number;
  /** Whether `gap` is a share of the smaller value. */
  relative: boolean;
  /** Sorted from least to greatest. */
  facts: Fact[];
}

/** The fewest facts on either side of a target. */
const SIDE = 2;

export const UNITS = ['year', 'm', 'n', 'kkm', 'mil', 'lat'];

/** Reads `# id|group|name|prompt|unit|gap` headings, each followed by `name|value` lines. */
export function readTopics(text: string): Topic[] {
  const out: Topic[] = [];
  for (const line of text.split('\n')) {
    if (!line) continue;
    if (line[0] === '#') {
      const [id, group, name, prompt, unit, gap] = line.slice(2).split('|');
      out.push({
        id,
        group,
        name,
        prompt,
        unit,
        gap: Number.parseFloat(gap),
        relative: gap.endsWith('%'),
        facts: [],
      });
    } else {
      const cut = line.lastIndexOf('|');
      out[out.length - 1].facts.push({
        name: line.slice(0, cut),
        value: Number(line.slice(cut + 1)),
      });
    }
  }
  for (const t of out) t.facts.sort((a, b) => a.value - b.value);
  return out;
}

const apart = (t: Topic, lo: number, hi: number) =>
  t.relative ? hi >= lo * (1 + t.gap / 100) : hi - lo >= t.gap;

/** A small repeatable source of chance, so a day's rounds depend only on the day. */
export function dice(seed: number) {
  let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1;
  const next = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 4; i++) next();
  return next;
}
type Chance = () => number;
const below = (chance: Chance, n: number) => Math.floor(chance() * n);

function mixed<T>(list: readonly T[], chance: Chance): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = below(chance, i + 1);
    const x = out[i];
    out[i] = out[j];
    out[j] = x;
  }
  return out;
}

/** The next fact from `i` in direction `dir` that is far enough from `from`, or -1. */
function seek(t: Topic, from: number, i: number, dir: number): number {
  for (let k = i + dir; k >= 0 && k < t.facts.length; k += dir) {
    const v = t.facts[k].value;
    if (dir > 0 ? apart(t, from, v) : apart(t, v, from)) return k;
  }
  return -1;
}

/** How many well-spaced facts fit beyond fact `i`, counting up to `most`. */
function room(t: Topic, i: number, dir: number, most: number): number {
  let n = 0;
  let at = i;
  while (n < most) {
    at = seek(t, t.facts[at].value, at, dir);
    if (at < 0) break;
    n++;
  }
  return n;
}

/** `count` facts going outward from fact `i`, sometimes skipping a few for variety. */
function outward(t: Topic, i: number, dir: number, count: number, chance: Chance): number[] {
  const out = [i];
  let at = i;
  while (out.length < count) {
    let k = seek(t, t.facts[at].value, at, dir);
    const left = count - out.length - 1;
    const skips = below(chance, 4);
    for (let s = 0; s < skips; s++) {
      const far = k + dir;
      if (far < 0 || far >= t.facts.length || room(t, far, dir, left) < left) break;
      k = far;
    }
    out.push(k);
    at = k;
  }
  return out;
}

/** A round number near the middle of two values. */
export function between(lo: number, hi: number, relative: boolean): number {
  const mid = relative ? Math.sqrt(lo * hi) : (lo + hi) / 2;
  const span = hi - lo;
  const edge = span * 0.3;
  let step = 10000;
  while (step > span && step > 0.01) step /= 10;
  for (let s = step; s > span / 100; s /= 10) {
    for (const by of [s * 5, s * 2, s]) {
      const v = Math.round(Math.round(mid / by) * by * 1000) / 1000;
      if (v >= lo + edge && v <= hi - edge) return v;
    }
  }
  return mid;
}

/** Facts that can sit just below a target, each with the nearest fact that can sit above. */
function anchors(t: Topic): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < t.facts.length; i++) {
    const j = seek(t, t.facts[i].value, i, 1);
    if (j < 0) break;
    const down = room(t, i, -1, OFFERED);
    const up = room(t, j, 1, OFFERED);
    if (down >= SIDE - 1 && up >= SIDE - 1 && down + up >= OFFERED - 2) out.push([i, j]);
  }
  return out;
}

const known = new Map<string, [number, number][]>();
/** A topic's anchors in a fixed shuffled order, so successive turns visit each once. */
function order(t: Topic): [number, number][] {
  let list = known.get(t.id);
  if (!list) {
    let seed = 7;
    for (let i = 0; i < t.id.length; i++) seed = seed * 31 + t.id.charCodeAt(i);
    list = mixed(anchors(t), dice(seed % 100000));
    known.set(t.id, list);
  }
  return list;
}

export const anchorCount = (t: Topic) => order(t).length;

export function makeRound(t: Topic, chance: Chance, turn?: number): Round {
  const list = order(t);
  const [lo, hi] = list[turn === undefined ? below(chance, list.length) : turn % list.length];
  const down = room(t, lo, -1, OFFERED) + 1;
  const up = room(t, hi, 1, OFFERED) + 1;
  const least = Math.max(SIDE, OFFERED - up);
  const most = Math.min(OFFERED - SIDE, down);
  const under = least + below(chance, most - least + 1);
  const picked = [
    ...outward(t, lo, -1, under, chance),
    ...outward(t, hi, 1, OFFERED - under, chance),
  ];
  return {
    topic: t.name,
    prompt: t.prompt,
    unit: t.unit,
    target: between(t.facts[lo].value, t.facts[hi].value, t.relative),
    facts: mixed(
      picked.map((i) => ({ ...t.facts[i] })),
      chance,
    ),
  };
}

/** How many rounds each group of topics gets in one game. */
const SHARE: [string, number][] = [
  ['past', 2],
  ['culture', 1],
  ['world', 2],
];

/** Five rounds on different topics. With a day number, topics and targets take turns. */
export function makeRounds(topics: Topic[], chance: Chance, day?: number): Round[] {
  const out: Round[] = [];
  for (const [group, share] of SHARE) {
    const list = topics.filter((t) => t.group === group);
    if (day === undefined) {
      for (const t of mixed(list, chance).slice(0, share)) out.push(makeRound(t, chance));
      continue;
    }
    for (let k = 0; k < share; k++) {
      const slot = day * share + k;
      out.push(makeRound(list[slot % list.length], chance, Math.floor(slot / list.length)));
    }
  }
  return mixed(out, chance);
}

export const dailyRounds = (topics: Topic[], day: number) => makeRounds(topics, dice(day), day);

/** How many facts lie inside the pair, or -1 when both are on one side. */
export function skipped(r: Round, a: number, b: number): number {
  const lo = Math.min(r.facts[a].value, r.facts[b].value);
  const hi = Math.max(r.facts[a].value, r.facts[b].value);
  if (lo > r.target || hi < r.target) return -1;
  return r.facts.filter((f) => f.value > lo && f.value < hi).length;
}

export function points(r: Round, a: number, b: number): number {
  const n = skipped(r, a, b);
  return n < 0 ? 0 : Math.max(0, FULL - PENALTY * n);
}

/** The tightest pair, lower first. */
export function best(r: Round): [number, number] {
  let lo = -1;
  let hi = -1;
  r.facts.forEach((f, i) => {
    if (f.value < r.target) {
      if (lo < 0 || f.value > r.facts[lo].value) lo = i;
    } else if (hi < 0 || f.value < r.facts[hi].value) hi = i;
  });
  return [lo, hi];
}

const text = (v: unknown) => typeof v === 'string' && v.length > 0 && v.length <= 60;
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v);

/** Checks rounds from daily content. */
export function readRounds(v: any): Round[] {
  const ok =
    Array.isArray(v) &&
    v.length === ROUNDS &&
    v.every(
      (r) =>
        !!r &&
        text(r.topic) &&
        text(r.prompt) &&
        UNITS.includes(r.unit) &&
        num(r.target) &&
        Array.isArray(r.facts) &&
        r.facts.length === OFFERED &&
        r.facts.every((f: any) => !!f && text(f.name) && num(f.value) && f.value !== r.target) &&
        new Set(r.facts.map((f: Fact) => f.value)).size === OFFERED &&
        r.facts.some((f: Fact) => f.value < r.target) &&
        r.facts.some((f: Fact) => f.value > r.target),
    );
  if (!ok)
    throw new Error(
      'Content is five rounds, each with a topic, prompt, unit, target, and six facts on both sides of it',
    );
  return v.map((r: Round) => ({
    topic: r.topic,
    prompt: r.prompt,
    unit: r.unit,
    target: r.target,
    facts: r.facts.map(({ name, value }) => ({ name, value })),
  }));
}

const grouped = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const short = (n: number, places = 100) => String(Math.round(n * places) / places);

/** A value as players read it. */
export function show(unit: string, v: number): string {
  if (unit === 'm') return `${grouped(v)} m`;
  if (unit === 'kkm')
    return v >= 1000
      ? `${short(v / 1000, 10)} million km²`
      : `${grouped(Math.round(v * 1000))} km²`;
  if (unit === 'mil') return v >= 1000 ? `${short(v / 1000)} billion` : `${short(v)} million`;
  if (unit === 'lat') return v === 0 ? '0°' : `${Math.abs(v)}° ${v > 0 ? 'N' : 'S'}`;
  return String(v);
}

/** What to look for in a round. */
export function ask(unit: string): string {
  if (unit === 'year') return 'Pick the one just before and the one just after.';
  if (unit === 'lat') return 'Pick the one just north and the one just south.';
  if (unit === 'm') return 'Pick the one just taller and the one just shorter.';
  if (unit === 'kkm') return 'Pick the one just larger and the one just smaller.';
  return 'Pick the one just below and the one just above.';
}

/** Words for the two sides of a target. */
export function sides(unit: string): [string, string] {
  if (unit === 'year') return ['before', 'after'];
  if (unit === 'lat') return ['south of', 'north of'];
  return ['below', 'above'];
}
