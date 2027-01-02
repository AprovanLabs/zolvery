// Cuts long lists of choices down to those a command could mean.
import { letterAt } from './board-letters';
import { VOICE_LIMITS } from './decide';
import { inDigits, plainWords } from './words';

/** Lists longer than this are cut down, as on large grids. */
const LONG = 40;
/** Most choices sent when the words point somewhere, and when they don't. */
const NEAR = 24;
const WIDE = 60;

const QUIET = new Set(
  `a an the of to in on at and or with from for by is it its this that my your i i'll me please
  let's lets want would like can could you um uh just then now one`.split(/\s+/),
);

const root = (w: string) => {
  const r = w.replace(/'s$/, '');
  if (r.length > 4 && r.endsWith('ies')) return `${r.slice(0, -3)}y`;
  if (r.length > 5 && r.endsWith('ing')) return r.slice(0, -3);
  if (r.length > 4 && r.endsWith('ed')) return r.slice(0, -2);
  if (r.length > 3 && r.endsWith('s') && !r.endsWith('ss')) return r.slice(0, -1);
  return r;
};

/** Words of a text, with "e 4" and "echo four" joined as "e4". */
function tokens(text: string, spoken: boolean): string[] {
  const w = inDigits(text);
  const out: string[] = [];
  for (let i = 0; i < w.length; i++) {
    const l = spoken ? letterAt(w, i) : null;
    if (l && /^\d{1,2}$/.test(w[l.end] ?? '') && (l.sure || (w[i].length === 1 && w[i] !== 'a'))) {
      out.push(l.letter + w[l.end]);
      i = l.end;
      continue;
    }
    if (!QUIET.has(w[i])) out.push(root(w[i]));
  }
  return out;
}

const SAME: string[][] = [
  ['center', 'centre', 'middle', 'central', 'mid'],
  ['top', 'upper', 'up', 'north', 'above'],
  ['bottom', 'lower', 'down', 'south', 'below'],
  ['left', 'leftmost', 'west'],
  ['right', 'rightmost', 'east'],
  ['capture', 'take', 'attack', 'kill', 'eat', 'hit'],
  ['hint', 'clue', 'tip'],
  ['pass', 'skip'],
  ['discard', 'throw', 'toss', 'dump'],
  ['clear', 'erase', 'remove', 'delete'],
  ['biggest', 'largest', 'highest', 'most'],
  ['smallest', 'lowest', 'least', 'fewest'],
].map((g) => g.map(root));

const spread = <T>(l: readonly T[], n: number): T[] =>
  l.length <= n ? [...l] : Array.from({ length: n }, (_, i) => l[Math.floor((i * l.length) / n)]);

/**
 * The choices of a long list on a board worth sending to a model for `heard`, as indexes
 * in their first order. Choices that share rare words with it go first, and
 * one-off choices such as "pass" always go. Null for a short list.
 */
export function shortlistAny(texts: readonly string[], heard: string): number[] | null {
  if (texts.length <= LONG) return null;
  const docs = texts.map((t) => new Set(tokens(t, false)));
  const heads = texts.map((t) => new Set(tokens(t.split(' (')[0], false)));
  const df = new Map<string, number>();
  for (const d of docs) for (const w of d) df.set(w, (df.get(w) ?? 0) + 1);
  const weight = (w: string) => Math.log(texts.length / (df.get(w) ?? texts.length));

  const asked = new Map<string, number>();
  for (const w of tokens(plainWords(heard), true)) {
    if (df.has(w)) asked.set(w, 1);
    for (const g of SAME)
      if (g.includes(w)) for (const o of g) if (df.has(o) && !asked.has(o)) asked.set(o, 0.6);
  }
  const shape = (t: string) =>
    plainWords(t.split(' (')[0])
      .replace(/\b[a-z]?\d+\b/g, '#')
      .split(' ')[0];
  const kinds = new Map<string, number[]>();
  texts.forEach((t, i) => {
    const k = shape(t);
    kinds.set(k, [...(kinds.get(k) ?? []), i]);
  });
  const lone = [...kinds.values()].filter((l) => l.length <= 2).flat();
  const kept = new Set(lone.length <= 12 ? lone : []);

  const ranked = docs
    .map((d, i) => {
      let n = 0;
      for (const [w, f] of asked) if (d.has(w)) n += weight(w) * f * (heads[i].has(w) ? 1.5 : 1);
      return { i, n };
    })
    .sort((a, b) => b.n - a.n || a.i - b.i);
  const top = ranked[0].n;
  if (top > 0.5) {
    const close = ranked.filter((x) => x.n >= top * 0.6);
    const best = ranked.filter((x) => x.n >= top * 0.95);
    const pick =
      close.length <= NEAR ? close : best.length > NEAR ? spread(best, NEAR) : close.slice(0, NEAR);
    for (const x of pick) kept.add(x.i);
  } else {
    // Nothing points anywhere: an even share of each kind.
    const groups = [...kinds.values()].filter((l) => !kept.has(l[0]));
    const total = groups.reduce((n, l) => n + l.length, 0);
    const room = Math.min(WIDE, VOICE_LIMITS.choices) - kept.size;
    for (const l of groups)
      for (const i of spread(l, Math.max(1, Math.floor((room * l.length) / total)))) kept.add(i);
  }
  return [...kept].sort((a, b) => a - b).slice(0, VOICE_LIMITS.choices);
}

/** Words that say little about which choice is meant, in any game. */
const FILLER = new Set(
  `i i'll ill i'm im i'd id i've we we'll we're us our you your you're me my mine he she they them
  their it it's its this that that's these those there there's here what which who where how why
  when the a an some any all each every other another both either one ones thing things stuff
  something anything way kind sort bit lot of to in into on onto at and or but nor so with without
  from for by as about over off out up down back again around near next through than too very
  really just only also even still then now soon well oh ok okay alright um uh er hmm yeah yes no
  not please thanks maybe probably actually instead rather like is are am was were be been being
  do does did don't doesn't didn't have has had having can can't could would should will won't
  shall may might must let let's lets want wanna need gonna going go goes get gets got give make
  makes made try take takes put place play plays move moves use choose pick select start
  game turn round player players opponent seat action option choice said`.split(/\s+/),
);

/** Most choices tried first, and the share of a list one telling word may appear in. */
const FEW = 60;
const TELLING = 0.25;

const telling = (text: string, spoken: boolean) =>
  tokens(
    plainWords(text)
      .split(' ')
      .filter((w) => !FILLER.has(w))
      .join(' '),
    spoken,
  ).filter((w) => !FILLER.has(w) && (w.length > 1 || /\d/.test(w)));

/**
 * A few choices to try first when a list is too long for one question, as
 * indexes in their first order. Every choice that shares a telling word with
 * `heard` goes, with one-off choices such as "pass". Null when the list fits,
 * when no word tells, or when too many choices match.
 */
export function shortlistFirst(texts: readonly string[], heard: string): number[] | null {
  if (texts.length <= VOICE_LIMITS.choices) return null;
  const docs = texts.map((t) => new Set(telling(t.replace(/also said: /, ''), false)));
  const df = new Map<string, number>();
  for (const d of docs) for (const w of d) df.set(w, (df.get(w) ?? 0) + 1);
  const asked = [...new Set(telling(heard, true))].filter(
    (w) => df.has(w) && df.get(w)! <= texts.length * TELLING,
  );
  if (!asked.length) return null;
  const kept = new Set<number>();
  docs.forEach((d, i) => {
    if (asked.some((w) => d.has(w))) kept.add(i);
  });
  if (kept.size > FEW) return null;
  const kinds = new Map<string, number[]>();
  texts.forEach((t, i) => {
    const k = plainWords(t.split(' (')[0]).split(' ')[0];
    kinds.set(k, [...(kinds.get(k) ?? []), i]);
  });
  const lone = [...kinds.values()].filter((l) => l.length <= 2).flat();
  if (lone.length <= 12) for (const i of lone) kept.add(i);
  return [...kept].sort((a, b) => a - b);
}
