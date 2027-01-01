// The day's habitat, tray of parts, names, and example creatures.
import { dayNumber, type Entry, type Random, textProblem, whim } from 'zolvery';
import {
  type Build,
  body,
  extra,
  eyes,
  KINDS,
  type Kind,
  legs,
  PARTS,
  part,
  partsOf,
  portrait,
} from './beast';
import type { Part } from './bodies';
import { isPlace, type Place } from './places';
import list from './prompts.txt';
import { isTrait, TRAITS, type Trait } from './traits';
import { ANY_WORDS, WORDS } from './words';

export const BUDGET = 8;
export const MAX_EXTRAS = 3;
/** Examples that shape the tray, and all examples of a day. */
const SHAPING = 4;
export const EXAMPLES = 8;
const TRAY: Record<Kind, number> = { body: 4, legs: 4, eyes: 4, extra: 8 };
const NAMES = 8;

export type Tray = Record<Kind, string[]>;
export type Beast = Build & { name: string };

export interface Day {
  place: Place;
  habitat: string;
  problem: string;
  /** The two things this problem calls for. */
  needs: Trait[];
  tray: Tray;
  /** Describing words and creature words for names. */
  first: string[];
  second: string[];
  examples: Beast[];
}

// Builds

export const costOf = (b: Build) => partsOf(b).reduce((n, p) => n + p.cost, 0);
export const has = (b: Build, t: Trait) => partsOf(b).some((p) => p.traits.includes(t));
export const met = (b: Build, needs: Trait[]) => needs.filter((t) => has(b, t));
export const sameBuild = (a: Build, b: Build) =>
  a.body === b.body &&
  a.legs === b.legs &&
  a.eyes === b.eyes &&
  a.extras.length === b.extras.length &&
  a.extras.every((x) => b.extras.includes(x));

/** Puts a part on a creature. An extra replaces the one in its spot, or comes off. */
export function wear(b: Build, kind: Kind, id: string): Build {
  if (kind !== 'extra') return { ...b, [kind]: id };
  if (b.extras.includes(id)) return { ...b, extras: b.extras.filter((x) => x !== id) };
  return { ...b, extras: [...b.extras.filter((x) => extra[x].spot !== extra[id].spot), id] };
}

/** Why a creature can't be entered, or null. */
export function buildProblem(b: unknown, tray: Tray): string | null {
  const v = b as Build;
  if (!v || typeof v !== 'object') return 'Build a creature first';
  const offered = (k: Kind, id: unknown) => typeof id === 'string' && tray[k].includes(id);
  if (!offered('body', v.body) || !offered('legs', v.legs) || !offered('eyes', v.eyes))
    return "Choose parts from today's tray";
  if (!Array.isArray(v.extras) || !v.extras.every((x) => offered('extra', x)))
    return "Choose parts from today's tray";
  if (v.extras.length > MAX_EXTRAS) return `Keep to ${MAX_EXTRAS} extras`;
  if (new Set(v.extras.map((x) => extra[x].spot)).size < v.extras.length)
    return 'Only one extra fits in each spot';
  const over = costOf(v) - BUDGET;
  return over > 0 ? `That's ${over} over the ${BUDGET} points` : null;
}

export function nameProblem(name: unknown, d: Day): string | null {
  const [a, b, ...rest] = typeof name === 'string' ? name.split(' ') : [];
  return rest.length || !d.first.includes(a) || !d.second.includes(b)
    ? 'Pick a name from the lists'
    : null;
}

/** A field-guide note on what the creature does. */
export function noteOf(b: Build, needs: Trait[]): string {
  const parts = partsOf(b);
  const said: Part[] = [];
  for (const t of needs) {
    // Extras say the most, then legs and eyes.
    const p = [...parts].reverse().find((q) => q.traits.includes(t) && !said.includes(q));
    if (p) said.push(p);
  }
  for (const p of [...parts].reverse()) if (said.length < 2 && !said.includes(p)) said.push(p);
  return `It ${said[0].does} and ${said[1].does}.`;
}

/** The habitat stays in the round's prompt, which is shown with every entry. */
export function entryOf(b: Beast, d: Day): Entry {
  const tags = met(b, d.needs).map((t) => TRAITS[t]);
  const label = `${b.name}: ${partsOf(b)
    .map((p) => p.name.toLowerCase())
    .join(', ')}`;
  return {
    title: b.name,
    text: noteOf(b, d.needs),
    ...(tags.length ? { tags } : {}),
    scene: portrait(b, d.place, d.needs, label.length > 120 ? b.name : label),
  };
}

// Building by chance

const fits = (p: Part, needs: Trait[]) => p.traits.filter((t) => needs.includes(t)).length;

/** How many parts two creatures share. */
const shared = (a: Build, b: Build) =>
  (a.body === b.body ? 2 : 0) +
  (a.legs === b.legs ? 1 : 0) +
  (a.eyes === b.eyes ? 1 : 0) +
  a.extras.filter((x) => b.extras.includes(x)).length;

/** Tastes of the builders behind the later examples: weight on needs and on spending. */
const TASTES = [
  [10, 0.5],
  [4, -1],
  [10, 1.5],
  [2, 0.5],
];

/** A creature from the tray that tries to meet the needs within budget. */
export function invent(
  tray: Tray,
  needs: Trait[],
  r: () => number,
  among: Build[] = [],
  [care, spend] = TASTES[0],
): Build {
  const any = <T>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  let best: Build | null = null;
  let top = -Infinity;
  for (let i = 0; i < 12; i++) {
    let b: Build = { body: any(tray.body), legs: any(tray.legs), eyes: any(tray.eyes), extras: [] };
    const want = 1 + Math.floor(r() * MAX_EXTRAS);
    const pool = tray.extra
      .map((id) => ({ id, s: fits(part[id], needs) + r() * 1.5 }))
      .sort((p, q) => q.s - p.s);
    for (const { id } of pool) {
      if (b.extras.length >= want) break;
      if (b.extras.some((x) => extra[x].spot === extra[id].spot)) continue;
      if (costOf(b) + part[id].cost <= BUDGET) b = wear(b, 'extra', id);
    }
    let score = met(b, needs).length * care + costOf(b) * spend + r() * 3;
    if (among.length) {
      score -= 4 * Math.max(...among.map((o) => shared(o, b)));
      if (among.some((o) => sameBuild(o, b))) score -= 1000;
    }
    if (score > top) [best, top] = [b, score];
  }
  return best!;
}

/** A cheap creature to start from, leaving the needs for the player to meet. */
export function starter(tray: Tray, needs: Trait[], random: Random): Build {
  const one = (k: Kind) => {
    const ids = random.shuffle(tray[k]);
    const s = (id: string) => fits(part[id], needs) * 4 + part[id].cost;
    return ids.sort((p, q) => s(p) - s(q))[0];
  };
  return { body: one('body'), legs: one('legs'), eyes: one('eyes'), extras: [] };
}

// The built-in days

const EVERYTHING = Object.fromEntries(KINDS.map((k) => [k, PARTS[k].map((p) => p.id)])) as Tray;

interface Prompt {
  place: Place;
  habitat: string;
  problem: string;
  needs: Trait[];
  first: string[];
  second: string[];
  star: Build;
}

const rows = list.trim().split('\n');
export const promptCount = rows.length;

export function promptAt(i: number): Prompt {
  const [place, habitat, problem, needs, first, second, star] = rows[i].split('|');
  const [b, l, e, ...extras] = star.split(' ');
  return {
    place: place as Place,
    habitat,
    problem,
    needs: needs.split(' ') as Trait[],
    first: first.split(','),
    second: second.split(','),
    star: { body: b, legs: l, eyes: e, extras },
  };
}

function chance(seed: number) {
  let n = 0;
  return () => whim(seed, ++n);
}

/** The same creature with an extra added or swapped for each need it misses. */
function adapt(b: Build, needs: Trait[], r: () => number): Build {
  let out = b;
  for (const t of needs) {
    if (has(out, t)) continue;
    const before = met(out, needs).length;
    const options = PARTS.extra
      .filter((q) => q.traits.includes(t))
      .map((q) => ({ b: wear(out, 'extra', q.id), s: r() - q.cost * 0.5 }))
      .filter((o) => !buildProblem(o.b, EVERYTHING) && met(o.b, needs).length > before)
      .sort((p, q) => q.s - p.s);
    if (options.length) out = options[0].b;
  }
  return out;
}

const idsOf = (b: Build, k: Kind) => (k === 'extra' ? b.extras : [b[k]]);

/** Every prompt comes up once before any repeats. Later rounds get new trays. */
export const dayFor = (day: string): Day => {
  const n = dayNumber(day);
  return makeDay(n % promptCount, n);
};

export function makeDay(i: number, seed: number): Day {
  const r = chance(seed);
  const p = promptAt(i);

  // Other days' creatures that suit this one, each with a body of its own.
  const others = rows
    .map((_, j) => ({ j, s: r() }))
    .filter(({ j }) => j !== i)
    .map(({ j, s }) => {
      const q = promptAt(j);
      const fit = met(q.star, p.needs).length;
      return { b: q.star, s: fit * 2 + (q.place === p.place ? 1.5 : 0) + s * 1.5 };
    })
    .sort((a, b) => b.s - a.s);
  const chosen = [p.star];
  for (const o of others) {
    if (chosen.length === SHAPING) break;
    if (chosen.some((c) => c.body === o.b.body)) continue;
    const b = adapt(o.b, p.needs, r);
    if (met(b, p.needs).length < p.needs.length) continue;
    const room = KINDS.every(
      (k) =>
        new Set([...chosen, b].flatMap((c) => idsOf(c, k))).size <=
        TRAY[k] - (k === 'extra' ? 1 : 0),
    );
    if (room) chosen.push(b);
  }

  const tray = {} as Tray;
  const offered = (t: Trait) =>
    KINDS.reduce(
      (n, k) => n + (tray[k] ?? []).filter((id) => part[id].traits.includes(t)).length,
      0,
    );
  for (const k of KINDS) {
    const ids = [...new Set(chosen.flatMap((c) => idsOf(c, k)))];
    tray[k] = ids;
    const rest = PARTS[k].filter((q) => !ids.includes(q.id)).map((q) => ({ q, s: r() }));
    while (ids.length < TRAY[k]) {
      // Lean toward useful parts, keep one cheap part, and spread extras over every spot.
      const scarce = k === 'extra' ? p.needs.filter((t) => offered(t) < 3) : [];
      const score = ({ q, s }: { q: Part; s: number }) => {
        let v = s * 2 + (fits(q, p.needs) ? 1.2 : 0) + fits(q, scarce) * 4;
        if (q.cost === 1 && !ids.some((id) => part[id].cost === 1)) v += 5;
        if (k === 'extra') {
          const same = ids.filter((id) => extra[id].spot === extra[q.id].spot).length;
          v -= same * 1.5;
        }
        return v;
      };
      rest.sort((a, b) => score(b) - score(a));
      ids.push(rest.shift()!.q.id);
    }
    tray[k] = ids
      .map((id) => ({ id, s: r() }))
      .sort((a, b) => a.s - b.s)
      .map(({ id }) => id);
  }

  const words = (w: 0 | 1, own: string[]) => {
    const mix = (xs: string[]) =>
      xs
        .map((x) => ({ x, s: r() }))
        .sort((a, b) => a.s - b.s)
        .map(({ x }) => x);
    const [a, b] = p.needs.map((t) => mix(WORDS[t][w]));
    return [...new Set([...own, a[0], b[0], a[1], b[1], ...mix(ANY_WORDS[w])])].slice(0, NAMES);
  };
  const first = words(0, p.first);
  const second = words(1, p.second);
  while (chosen.length < SHAPING) chosen.push(invent(tray, p.needs, r));
  // Others built from the finished tray, each by a builder of another taste.
  while (chosen.length < EXAMPLES)
    chosen.push(invent(tray, p.needs, r, chosen, TASTES[chosen.length % TASTES.length]));
  const examples = chosen.map((b, n) => ({ ...b, name: `${first[n]} ${second[n]}` }));
  return {
    place: p.place,
    habitat: p.habitat,
    problem: p.problem,
    needs: p.needs,
    tray,
    first,
    second,
    examples,
  };
}

// Checking content

const SHAPE =
  'Content is {"place", "habitat", "problem", "needs", "tray", "first", "second", "examples"}';
const LOOKUP: Record<Kind, Record<string, Part>> = { body, legs, eyes, extra };

function need(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why);
}
const unique = (v: unknown, min: number, max: number): v is string[] =>
  Array.isArray(v) && v.length >= min && v.length <= max && new Set(v).size === v.length;
const text = (v: unknown, longest: number) =>
  typeof v === 'string' && !textProblem(v, { longest, words: 20 });
const word = (v: unknown) =>
  typeof v === 'string' && v.length <= 16 && !textProblem(v, { words: 1, longest: 16 });

export function readDay(c: unknown): Day {
  const d = c as Day;
  need(d && typeof d === 'object' && !Array.isArray(d), SHAPE);
  need(isPlace(d.place), 'Unknown place');
  need(text(d.habitat, 40), 'The habitat needs up to 40 characters');
  need(text(d.problem, 80), 'The problem needs up to 80 characters');
  need(unique(d.needs, 2, 2) && d.needs.every(isTrait), 'Give two different needs');
  need(d.tray && typeof d.tray === 'object', SHAPE);
  for (const k of KINDS)
    need(
      unique(d.tray[k], 2, 12) && d.tray[k].every((id) => typeof id === 'string' && LOOKUP[k][id]),
      `The tray needs 2 to 12 known parts for ${k}`,
    );
  const least = (k: Kind) => Math.min(...d.tray[k].map((id) => part[id].cost));
  need(
    least('body') + least('legs') + least('eyes') <= BUDGET,
    'Nothing in the tray is affordable',
  );
  for (const w of [d.first, d.second])
    need(unique(w, 2, 16) && w.every(word), 'Names need 2 to 16 single words in each list');
  need(
    Array.isArray(d.examples) && d.examples.length >= 4 && d.examples.length <= 10,
    'Give 4 to 10 examples',
  );
  for (const e of d.examples) {
    const why = buildProblem(e, d.tray) ?? nameProblem(e.name, d);
    need(!why, `Example: ${why}`);
  }
  return d;
}
