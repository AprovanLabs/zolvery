// Clues in plain words, with a few ways to say each.
import type { Clue, Kind, Street } from './street';
import { type Theme, themeOf } from './themes';

/** A stretch of a clue: plain text, or the name of an item. */
export type Part = string | number;

const plural = (t: Theme) => `${t.home}s`;

// `{a}`, `{b}`, and `{c}` stand for the clue's items.
function sayings(kind: Kind, t: Theme, resident: boolean): string[] {
  const [has, hasnt] = t.has;
  const home = t.home;
  const homes = plural(t);
  switch (kind) {
    case 'with':
      return [`{a} ${has} {b}.`, `It's {a} who ${has} {b}.`, `{b} is with {a}.`];
    case 'without':
      return [`{a} ${hasnt} {b}.`, `{b} isn't with {a}.`, `Someone other than {a} ${has} {b}.`];
    case 'beside':
      return [
        '{a} lives next door to {b}.',
        '{a} and {b} are next-door neighbors.',
        `{b} lives in the ${home} beside {a}.`,
      ];
    case 'apart':
      return [
        "{a} doesn't live next door to {b}.",
        "{a} and {b} aren't next-door neighbors.",
        `{a} and {b} have at least one ${home} between them.`,
      ];
    case 'next':
      return [
        '{a} lives just left of {b}.',
        '{b} lives just right of {a}.',
        `{a} lives one ${home} left of {b}.`,
      ];
    case 'before':
      return [
        '{a} lives somewhere left of {b}.',
        '{b} lives somewhere right of {a}.',
        `{a}'s ${home} is left of {b}'s.`,
      ];
    case 'gap':
      return [
        `Exactly one ${home} stands between {a} and {b}.`,
        `{a} lives two doors away from {b}.`,
        `One ${home} separates {a} from {b}.`,
      ];
    case 'end':
      return [
        '{a} lives at one end of the row.',
        `{a} has an end ${home}.`,
        '{a} has only one neighbor.',
      ];
    case 'inside':
      return [
        "{a} doesn't live at either end.",
        '{a} has neighbors on both sides.',
        `{a}'s ${home} isn't at an end.`,
      ];
    case 'between':
      return [
        '{a} lives somewhere between {b} and {c}.',
        '{b} and {c} live on opposite sides of {a}.',
        '{a} is somewhere in between {b} and {c}.',
      ];
    case 'either':
      return resident
        ? [`{a} ${has} either {b} or {c}.`, `{a} ${has} {b} or else {c}.`]
        : [`Either {b} or {c} ${has} {a}.`, `{a} is with {b} or {c}.`];
    case 'ends':
      return [
        '{a} and {b} live at opposite ends of the row.',
        `{a} and {b} have the two end ${homes}.`,
      ];
    case 'nearer':
      return ['{a} lives closer to {b} than {c} does.', '{b} lives nearer to {a} than to {c}.'];
    case 'flanked':
      return [
        '{a} lives right between {b} and {c}.',
        "{b} and {c} are {a}'s two next-door neighbors.",
      ];
  }
}

/** What each weekend kind of clue is called. */
export const SPECIAL: Partial<Record<Kind, string>> = {
  either: 'either-or',
  ends: 'opposite ends',
  nearer: 'closer to',
  flanked: 'right between',
};

export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** An item's name inside a sentence. */
export const called = (s: Street, i: number) => (i < s.n ? s.cast[i] : `the ${s.cast[i]}`);

const LOOKS = 8;

/** The picture in `art/` for each item of a cast. Looks never repeat along one street. */
export function portraits({ theme, n, cast }: Pick<Street, 'theme' | 'n' | 'cast'>) {
  const { people } = themeOf(theme)!;
  const looks: number[] = [];
  for (let i = 0; i < n; i++) {
    let l = people.indexOf(cast[i]) % LOOKS;
    while (looks.includes(l)) l = (l + 1) % LOOKS;
    looks.push(l);
  }
  return cast.map((name, i) => (i < n ? `person-${looks[i] + 1}` : name));
}

function hash(text: string): number {
  let h = 7;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) % 100003;
  return h;
}

/** The words of clue `k`, in parts. Repeated kinds on one street are worded differently. */
export function phrase(s: Street, k: number): Part[] {
  const t = themeOf(s.theme)!;
  const c: Clue = s.clues[k];
  let [a, b, d] = c.of;
  if ((c.kind === 'with' || c.kind === 'without') && a >= s.n) [a, b] = [b, a];
  const list = sayings(c.kind, t, a < s.n);
  const earlier = s.clues.slice(0, k).filter((x) => x.kind === c.kind).length;
  const text = list[(hash(s.cast.join() + c.kind) + earlier) % list.length];
  const who: Record<string, number> = { a, b, c: d };
  return text
    .split(/(\{[abc]\})/)
    .filter(Boolean)
    .map((p) => (/^\{[abc]\}$/.test(p) ? who[p[1]] : p));
}

export function sentence(s: Street, k: number): string {
  return cap(
    phrase(s, k)
      .map((p) => (typeof p === 'number' ? called(s, p) : p))
      .join(''),
  );
}
