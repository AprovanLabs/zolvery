// Checked answers and what they become.
import type { Json, Move } from '../../api';
import type { MiniAnswerKind } from '../../mini/answer';
import type { MiniCueKind } from '../../mini/areas';
import type { MiniIcon } from '../../mini/types';
import { check, checkMove, copy, isInt, isNum, isObject, oneOf } from '../check';
import type { Draft } from '../drafts';
import { words } from '../summary';
import { isCueKind } from './areas';
import type { Words } from './check';

export const ANSWER_LIMITS = {
  /** Answers in one view. */
  answers: 8,
  /** Characters of a text answer. */
  text: 120,
  /** Letters of a text answer without known names, as many as `enter` takes. */
  word: 16,
  /** Largest size of a number. */
  number: 1e24,
  known: 600,
  /** Characters of all known answers together. */
  knownChars: 24_000,
  /** Characters of `data` and of a custom value. */
  data: 16_000,
  lead: 8,
  /** Results kept from `resolve`. */
  results: 6,
} as const;

/** What voice control needs to read an answer. */
export interface MiniAnswerSpec {
  id: string;
  kind: MiniAnswerKind;
  reader?: MiniCueKind;
  data?: Json;
  min: number;
  max: number;
  decimals: boolean;
  known?: { name: string; aliases?: string[] }[];
  lead?: string[];
  open: 'always' | 'asked';
  hint?: string;
  /** Whether the game works out the move with `resolve`. */
  resolves?: true;
  /** Whether the answer changes the draft. */
  drafts?: true;
}

/** A checked answer. */
export interface Answer extends MiniAnswerSpec {
  a11y?: Words;
  /** The move to fill, or the change to the draft. Absent when it resolves. */
  move?: Move;
  news?: string;
  quick?: true;
  sample?: Json;
}

/** One checked result of an answer. A change to the draft is a move named `~draft`. */
export interface MiniAnswered {
  move: Move;
  label: string;
  about?: string[];
  aliases?: string[];
  icon?: MiniIcon;
  caution?: string;
  targets: number[];
  travels?: true;
  news?: string;
  quick?: true;
  /** The words as the game wrote them, when `miniSession()` filled in players' names. */
  unnamed?: { label: string; about?: string[]; aliases?: string[] };
}

/** What came of an answer. No results means the words weren't meant for it. */
export type MiniAnswering = { ok: true; results: MiniAnswered[] } | { ok: false; reason: string };

/** What a `MiniShown` carries back when an answer was asked for. */
export type Resolved =
  | {
      results: (Omit<MiniAnswered, 'label' | 'about' | 'aliases' | 'icon' | 'caution'> & {
        a11y?: Words;
      })[];
    }
  | { refused: string };

/**
 * The draft to send when voice control asks for a view. It travels as the
 * draft so that every way of running rules carries it.
 */
export function voiceDraft(draft?: Draft, ask?: { id: string; value: Json }): Draft {
  const out = {
    ...(draft ?? { name: '', key: '', value: null }),
    voice: true,
    ...(ask ? { ask } : {}),
  };
  return out;
}

const A = ANSWER_LIMITS;
const tidy = <T extends object>(o: T): T => {
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined) delete o[k];
  return o;
};
const text = (v: unknown, max: number, what: string) =>
  v == null ? undefined : words(v, max, what) || undefined;
const must = (v: unknown, max: number, what: string) => {
  const t = text(v, max, what);
  check(t, `${what} is missing`);
  return t;
};
const list = (v: unknown, max: number, what: string): any[] => {
  if (v == null) return [];
  check(Array.isArray(v) && v.length <= max, `${what} is a list of at most ${max}`);
  return v;
};
const KINDS: readonly MiniAnswerKind[] = ['text', 'number', 'span', 'letter', 'custom'];

/** A number as people read it. */
export function answerNumber(n: number): string {
  if (Math.abs(n) >= 1e21 || (n !== 0 && Math.abs(n) < 1e-6)) return String(n);
  const [whole, part] = String(Math.abs(n)).split('.');
  return `${n < 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+$)/g, ',')}${part ? `.${part}` : ''}`;
}

/** The words for a value, when the game gives none. */
export function answerLabel(a: MiniAnswerSpec, v: Json): string {
  if (a.kind === 'span')
    return `${answerNumber((v as number[])[0])} to ${answerNumber((v as number[])[1])}`;
  if (a.kind === 'number') return answerNumber(v as number);
  if (a.kind === 'letter') return (v as string).toUpperCase();
  return typeof v === 'string' ? v.slice(0, 120) : typeof v === 'number' ? answerNumber(v) : '';
}

/**
 * Whether a value carries free text. Moves are kept and what players say
 * isn't, so an answer may hold only short single words.
 */
function holdsPhrase(v: unknown): boolean {
  if (typeof v === 'string') return v.length > 24 || /\s/.test(v.trim());
  if (Array.isArray(v)) return v.some(holdsPhrase);
  return isObject(v) && Object.values(v).some(holdsPhrase);
}

/** Why a text answer would keep whatever was said, or null. */
export function freeText(g: any): string | null {
  if (!isObject(g) || (g.kind ?? 'text') !== 'text') return null;
  const listed = Array.isArray(g.known) && g.known.length > 0;
  if (!g.loose && !g.verbatim && (listed || g.words === 1)) return null;
  return 'A text answer needs known names or words: 1, since what players say is never kept';
}

/** Why `v` doesn't fit answer `a`, or null when it does. */
export function answerProblem(a: MiniAnswerSpec, v: unknown): string | null {
  const number = (n: unknown) => {
    if (!isNum(n)) return 'Say a number';
    if (!a.decimals && !Number.isInteger(n)) return 'Say a whole number';
    if (n < a.min) return `Say ${answerNumber(a.min)} or more`;
    if (n > a.max) return `Say ${answerNumber(a.max)} or less`;
    return null;
  };
  switch (a.kind) {
    case 'number':
      return number(v);
    case 'span': {
      if (!Array.isArray(v) || v.length !== 2) return 'Say two numbers';
      return number(v[0]) ?? number(v[1]) ?? (v[0] > v[1] ? 'Say the lower number first' : null);
    }
    case 'letter':
      return typeof v === 'string' && /^[a-z]$/.test(v) ? null : 'Say one letter';
    case 'text': {
      if (typeof v !== 'string' || !v.trim()) return 'Say your answer';
      if (a.known)
        return a.known.some((k) => k.name === v) ? null : "That isn't one of the answers";
      if (!/^[a-z]+$/.test(v)) return 'Say one word';
      if (v.length < a.min) return `Say a word of at least ${a.min} letters`;
      if (v.length > Math.min(a.max, A.word)) return `Say a word of at most ${a.max} letters`;
      return null;
    }
    case 'custom': {
      const json = JSON.stringify(v);
      return v == null || json === undefined || json.length > A.data || holdsPhrase(v)
        ? "That doesn't fit"
        : null;
    }
  }
}

/** Checks the answers of one view. */
export function checkAnswers(
  given: any[],
  o: {
    said: (v: any) => Words | undefined;
    drafted: (d: unknown) => Move;
    prompt: number;
  },
): Answer[] {
  check(given.length <= A.answers, `A view has at most ${A.answers} answers`);
  const kinds = given.map((g) => {
    check(isObject(g), 'answer must be an object');
    return oneOf(g.kind ?? undefined, KINDS, 'text', "An answer's kind");
  });
  const ids = new Set<string>();
  return given.map((g, i): Answer => {
    const kind = kinds[i];
    const id = g.id ?? String(i);
    check(
      typeof id === 'string' && /^[\w-]{1,24}$/.test(id),
      "An answer's id must be a short name",
    );
    check(!ids.has(id), `Two answers are named ${id}`);
    ids.add(id);
    const ways = [g.move != null, g.draft != null, !!g.resolves].filter(Boolean).length;
    check(ways === 1, 'An answer needs one of move, draft, and resolve');
    const numeric = kind === 'number' || kind === 'span';
    const bound = (v: unknown, usual: number, what: string) => {
      if (v == null) return usual;
      check(isNum(v) && Math.abs(v) <= A.number, `${what} of an answer must be a number`);
      return v;
    };
    let min = 0;
    let max = 0;
    if (numeric) {
      min = bound(g.min, -A.number, 'min');
      max = bound(g.max, A.number, 'max');
    } else if (kind === 'text') {
      min = bound(g.min, 1, 'min');
      max = bound(g.max, A.text, 'max');
      check(
        isInt(min, 0, A.text) && isInt(max, 1, A.text),
        `A text answer has at most ${A.text} characters`,
      );
    } else if (kind === 'letter') min = max = 1;
    check(min <= max, "An answer's min is above its max");
    if (kind === 'custom') check(isCueKind(g.reader), 'A custom answer names its reader');
    const known = list(g.known, A.known, 'known').map((k) => {
      if (typeof k === 'string') return { name: must(k, A.text, 'A known answer') };
      check(isObject(k), 'A known answer is a name');
      const aliases = list(k.aliases, 12, 'aliases').map((x) => must(x, A.text, 'An alias'));
      return tidy({
        name: must(k.name, A.text, 'A known answer'),
        aliases: aliases.length ? aliases : undefined,
      });
    });
    check(!known.length || kind === 'text', 'Only text answers take known');
    check(JSON.stringify(known).length <= A.knownChars, 'known holds too much');
    if (kind === 'text' && !known.length) {
      max = Math.min(max, A.word);
      check(min <= max, `A word has at most ${A.word} letters`);
    }
    const lead = list(g.lead, A.lead, 'lead').map((x) => must(x, 40, 'A lead'));
    const alone = kinds.filter((k) => k === kind).length === 1;
    const out = tidy<Answer>({
      id,
      kind,
      reader: kind === 'custom' ? g.reader : undefined,
      data:
        kind === 'custom' && g.data != null ? copy(g.data, "An answer's data", A.data) : undefined,
      min,
      max: known.reduce((n, k) => Math.max(n, k.name.length), max),
      decimals: numeric && g.decimals !== false,
      known: known.length ? known : undefined,
      lead: lead.length ? lead : undefined,
      open: oneOf(
        g.open ?? undefined,
        ['always', 'asked'] as const,
        alone ? 'always' : 'asked',
        'open',
      ),
      hint: text(g.hint, 80, 'hint'),
      resolves: g.resolves ? true : undefined,
      drafts: g.draft != null ? true : undefined,
      a11y: o.said(g),
      move: g.resolves ? undefined : g.draft != null ? o.drafted(g.draft) : checkMove(g.move),
      news: text(g.news, o.prompt, 'news'),
      quick: g.quick ? true : undefined,
      sample: g.sample == null ? undefined : copy(g.sample, 'sample', A.data),
    });
    if (out.sample !== undefined) {
      const why = answerProblem(out, out.sample);
      check(!why, `The sample of answer ${id} doesn't fit: ${why}`);
    }
    return out;
  });
}

/** What of an answer voice control reads. */
export function answerSpec({
  a11y: _,
  move: __,
  news: ___,
  quick: _q,
  sample: ____,
  ...spec
}: Answer): MiniAnswerSpec {
  return spec;
}

export function checkResolved(
  v: any,
  o: {
    said: (v: any) => Words | undefined;
    drafted: (d: unknown) => Move;
    targets: (l: unknown) => number[];
    prompt: number;
  },
): Resolved {
  check(isObject(v), 'Invalid answer');
  if (v.refused != null)
    return {
      refused: String(v.refused).replace(/\s+/g, ' ').trim().slice(0, 140) || "That doesn't work",
    };
  return {
    results: list(v.results, A.results, 'results').map((r) => {
      check(
        isObject(r) && (r.move != null) !== (r.draft != null),
        'A result needs a move or a draft',
      );
      return tidy({
        move: r.draft != null ? o.drafted(r.draft) : checkMove(r.move),
        a11y: o.said(r),
        targets: o.targets(r.targets),
        travels: r.travels ? (true as const) : undefined,
        news: text(r.news, o.prompt, 'news'),
        quick: r.draft != null && r.quick ? true : undefined,
      });
    }),
  };
}
