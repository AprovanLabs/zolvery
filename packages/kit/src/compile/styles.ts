// Keeps the kit's styles as separate rules, so a frame carries only the rules
// that can match something in it.

/** One rule of the kit's styles, or several neighbors that need the same classes. */
export interface StyleRule {
  css?: string;
  /**
   * Ways the rule can match. Each lists classes, split by spaces, that must
   * all be in the frame. Absent when the rule needs none.
   */
  needs?: string[];
  /** The head of an `@media` or `@container` block around `rules`. */
  around?: string;
  rules?: StyleRule[];
  /** The name of a `@keyframes` rule, kept when something uses it. */
  motion?: string;
}

const CLASS = /(?<![\w-])z-[\w-]+/g;
// In kit code `.z-name` only looks for an element that other code made.
const MADE = /(?<![\w.-])z-[\w-]+/g;
// A class put together at run time, as in `z-${kind}` or 'z-card-' + kind.
const JOINED = /(?<![\w-])z-[\w-]*(?:\$\{|['"`]\s*\+)/;

/** The kit classes `code` may put on an element. */
export const madeClasses = (code: string) => [...new Set(code.match(MADE) ?? [])];

/** The kit classes a game's `text` names, or null when it may build some at run time. */
export function namedClasses(texts: string[]): Set<string> | null {
  const found = new Set<string>();
  for (const text of texts) {
    if (!text.includes('z-')) continue;
    if (JOINED.test(text)) return null;
    for (const c of text.match(CLASS) ?? []) found.add(c);
  }
  return found;
}

/** Index just past the string or escape at `i`, or `i` when there is none. */
function skip(css: string, i: number) {
  const c = css[i];
  if (c === '\\') return i + 2;
  if (c !== '"' && c !== "'") return i;
  for (let j = i + 1; j < css.length; j++) {
    if (css[j] === '\\') j++;
    else if (css[j] === c) return j + 1;
  }
  return css.length;
}

/** Index of the first of `stops` at or after `i`, outside strings and brackets. */
function until(css: string, i: number, stops: string) {
  let depth = 0;
  while (i < css.length) {
    const next = skip(css, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const c = css[i];
    if (depth === 0 && stops.includes(c)) return i;
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    i++;
  }
  return i;
}

function list(selectors: string) {
  const out: string[] = [];
  for (let i = 0; i <= selectors.length; ) {
    const end = until(selectors, i, ',');
    out.push(selectors.slice(i, end));
    i = end + 1;
  }
  return out;
}

type Ways = string[][];
const ALWAYS: Ways = [[]];
const MOST = 12;

function tidy(ways: Ways): Ways {
  const seen = new Map(ways.map((w) => [[...new Set(w)].sort().join(' '), w]));
  if (seen.has('') || seen.size > MOST) return ALWAYS;
  return [...seen.keys()].map((k) => k.split(' '));
}

const both = (a: Ways, b: Ways): Ways => tidy(a.flatMap((x) => b.map((y) => [...x, ...y])));

const waysOf = (selectors: string): Ways => tidy(list(selectors).flatMap(needsOf));

/** The classes one selector can't match without. */
function needsOf(selector: string): Ways {
  if (selector.includes('\\')) return ALWAYS;
  let ways = ALWAYS;
  for (let i = 0; i < selector.length; ) {
    const next = skip(selector, i);
    if (next !== i) {
      i = next;
      continue;
    }
    const c = selector[i];
    if (c === '[') {
      i = until(selector, i + 1, ']') + 1;
    } else if (c === '(') {
      const end = until(selector, i + 1, ')');
      // Other functions, `:not()` above all, need none of the classes inside.
      if (/(?:^|[^:]):(?:is|where|has|matches)$/.test(selector.slice(0, i)))
        ways = both(ways, waysOf(selector.slice(i + 1, end)));
      i = end + 1;
    } else if (c === '.') {
      const name = /^z-[\w-]+/.exec(selector.slice(i + 1))?.[0];
      if (name) ways = both(ways, [[name]]);
      i += 1 + (name?.length ?? 0);
    } else i++;
  }
  return ways;
}

/** Splits minified CSS into rules that keep their order. */
export function splitStyles(css: string): StyleRule[] {
  const out: StyleRule[] = [];
  let i = 0;
  while (i < css.length) {
    const open = until(css, i, '{;');
    if (css[open] !== '{') {
      const rest = css.slice(i, open + 1).trim();
      if (rest) out.push({ css: rest });
      i = open + 1;
      continue;
    }
    const close = until(css, open + 1, '}');
    const head = css.slice(i, open).trim();
    const whole = css.slice(i, close + 1).trim();
    const motion = /^@(?:-webkit-)?keyframes\s+(z-[\w-]+)$/.exec(head)?.[1];
    if (motion) out.push({ css: whole, motion });
    else if (/^@(?:media|container|supports)\b/.test(head))
      out.push({ around: head, rules: splitStyles(css.slice(open + 1, close)) });
    else if (head.startsWith('@')) out.push({ css: whole });
    else {
      const ways = waysOf(head);
      const needs = ways[0].length ? ways.map((w) => w.join(' ')) : undefined;
      const last = out.at(-1);
      if (last?.css !== undefined && !last.motion && last.needs?.join() === needs?.join())
        last.css += whole;
      else out.push(needs ? { css: whole, needs } : { css: whole });
    }
    i = close + 1;
  }
  return out;
}

const join = (rules: StyleRule[], keep: (r: StyleRule) => boolean): string => {
  let css = '';
  for (const r of rules) {
    if (r.rules) {
      const inner = join(r.rules, keep);
      if (inner) css += `${r.around}{${inner}}`;
    } else if (keep(r)) css += r.css;
  }
  return css;
};

/**
 * The rules that can match when only `classes` are in a frame, with the
 * animations they or `classes` name. `null` keeps every rule.
 */
export function joinStyles(rules: StyleRule[], classes: Set<string> | null): string {
  if (!classes) return join(rules, () => true);
  const fits = (r: StyleRule) =>
    !r.needs || r.needs.some((w) => w.split(' ').every((c) => classes.has(c)));
  const still = join(rules, (r) => !r.motion && fits(r));
  const moving = new Set(still.match(CLASS) ?? []);
  return join(rules, (r) => (r.motion ? moving.has(r.motion) || classes.has(r.motion) : fits(r)));
}
