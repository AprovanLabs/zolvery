import { BUDGET } from '../config';
import { StoreError } from './errors';

export type Value = string | number | null;
/** An array fills the `?` of `IN (?)` or `NOT IN (?)`. */
export type Param = Value | readonly (string | number)[];

export interface Token {
  kind: 'word' | 'string' | 'name' | 'number' | 'param' | 'mark' | 'space';
  text: string;
}

const TOKEN =
  /(--[^\n]*|\/\*[\s\S]*?\*\/|\s+)|('(?:[^']|'')*')|("(?:[^"]|"")*")|(\?\d*)|([A-Za-z_][\w$]*)|(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|([\s\S])/gi;
const KINDS: Token['kind'][] = ['space', 'string', 'name', 'param', 'word', 'number', 'mark'];

export function tokens(sql: string): Token[] {
  const out: Token[] = [];
  for (const m of sql.matchAll(TOKEN)) {
    const i = m.slice(1).findIndex((g) => g !== undefined);
    out.push({ kind: KINDS[i], text: m[0] });
  }
  return out;
}

/** The statement with strings and comments blanked and spaces collapsed. */
export function bare(sql: string): string {
  return tokens(sql)
    .map((t) => (t.kind === 'string' ? "''" : t.kind === 'space' ? ' ' : t.text))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits a script at semicolons outside strings. */
export function statements(sql: string): string[] {
  const out: string[] = [];
  let cur = '';
  let any = false;
  for (const t of tokens(sql)) {
    if (t.kind === 'mark' && t.text === ';') {
      if (any) out.push(cur.trim());
      cur = '';
      any = false;
    } else {
      cur += t.text;
      if (t.kind !== 'space') any = true;
    }
  }
  if (any) out.push(cur.trim());
  return out;
}

export const isRead = (sql: string) =>
  /^\s*select\b/i.test(sql) ||
  (/^\s*with\b/i.test(sql) && !/\b(insert|update|delete|replace)\b/i.test(bare(sql)));

export const bytes = (v: Value) =>
  typeof v === 'string' ? Buffer.byteLength(v) : v === null ? 0 : 8;

const isWord = (t: Token | undefined, w: string) =>
  t?.kind === 'word' && t.text.toLowerCase() === w;

/** Index of the first token of the operand that ends at `end`. */
function operandStart(sig: Token[], end: number): number {
  let i = end;
  if (sig[i]?.text === ')') {
    let depth = 0;
    for (; i >= 0; i--) {
      if (sig[i].text === ')') depth++;
      else if (sig[i].text === '(' && --depth === 0) break;
    }
    if (i < 0) return -1;
    const before = sig[i - 1];
    if (before?.kind === 'word' && !/^(and|or|where|on|not|when|having|select)$/i.test(before.text))
      i--;
    else return i;
  }
  if (sig[i]?.kind !== 'word' && sig[i]?.kind !== 'name') return -1;
  while (sig[i - 1]?.text === '.' && i >= 2) i -= 2;
  return i;
}

/**
 * Fills in list parameters and, for Postgres, numbers the placeholders.
 * Returns the statement unchanged when there is nothing to do.
 */
export function bind<V>(
  sql: string,
  params: readonly (V | readonly (string | number)[])[],
  numbered = false,
): { sql: string; params: V[] } {
  const lists = params.some((p) => Array.isArray(p));
  if (!lists && !numbered) return { sql, params: params as V[] };
  const all = tokens(sql);
  const sig = all.filter((t) => t.kind !== 'space');
  const at = new Map(sig.map((t, i) => [t, i]));
  const out: V[] = [];
  const text = new Map<Token, string>();
  const hole = (v: V) => {
    out.push(v);
    return numbered ? `$${out.length}` : '?';
  };
  let n = 0;
  for (const t of sig) {
    if (t.kind !== 'param') continue;
    if (t.text !== '?') throw new Error(`Use plain ? placeholders: ${sql}`);
    if (n >= params.length) throw new Error(`Too few parameters: ${sql}`);
    const p = params[n++];
    if (!Array.isArray(p)) {
      text.set(t, hole(p as V));
      continue;
    }
    const i = at.get(t)!;
    if (sig[i - 1]?.text !== '(' || sig[i + 1]?.text !== ')' || !isWord(sig[i - 2], 'in'))
      throw new Error(`A list parameter belongs in IN (?): ${sql}`);
    if (p.length) {
      text.set(t, p.map((v) => hole(v as V)).join(', '));
      continue;
    }
    const negated = isWord(sig[i - 3], 'not');
    const last = negated ? i - 4 : i - 3;
    const first = operandStart(sig, last);
    if (first < 0) throw new Error(`Can't empty this list: ${sql}`);
    for (let k = first; k <= i + 1; k++) text.set(sig[k], '');
    text.set(sig[first], negated ? '(1 = 1)' : '(1 = 0)');
  }
  if (n !== params.length) throw new Error(`Too many parameters: ${sql}`);
  if (out.length > BUDGET.db.params)
    throw new StoreError('limit', `More than ${BUDGET.db.params} parameters in one statement`);
  return { sql: all.map((t) => text.get(t) ?? t.text).join(''), params: out };
}

/** Text Postgres accepts: no NUL characters and no lone surrogates. */
export function clean(s: string): string {
  const whole = s.replace(/\p{Cs}/gu, '\ufffd');
  return whole.includes('\0') ? whole.replaceAll('\0', '�') : whole;
}

export function ident(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unsupported name ${name}`);
  return name;
}

/** Finds the arguments of each call to `fn` in a bared statement. */
function calls(sql: string, fn: RegExp): string[] {
  const out: string[] = [];
  for (const m of sql.matchAll(fn)) {
    let depth = 1;
    let i = m.index + m[0].length;
    const from = i;
    for (; i < sql.length && depth; i++) {
      if (sql[i] === '(') depth++;
      else if (sql[i] === ')') depth--;
    }
    out.push(sql.slice(from, i - 1));
  }
  return out;
}

/** Splits at commas outside parentheses. */
export function commas(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const t of tokens(s)) {
    if (t.text === '(') depth++;
    else if (t.text === ')') depth--;
    if (t.text === ',' && !depth) {
      out.push(cur.trim());
      cur = '';
    } else cur += t.text;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const RULES: [RegExp, string][] = [
  [/\b(insert|update) or (ignore|replace|abort|fail|rollback)\b/i, 'use ON CONFLICT'],
  [/(?<!\bor )\breplace into\b/i, 'use ON CONFLICT'],
  [/\b(rowid|_rowid_|oid)\b/i, 'use the primary key or a sequence column'],
  [/\blast_insert_rowid\b/i, 'use RETURNING'],
  [/\bjson\w*\s*\(/i, 'use IN (?) with a list, a column, or edit JSON in code'],
  [/\blimit\s*-\s*1\b/i, 'use a large limit or row_number()'],
  [/\?\d/, 'repeat the parameter'],
  [/\bis (not )?\?/i, 'use IS [NOT] DISTINCT FROM ?'],
  [/\?\s*is (not )?null\b/i, 'build the clause in code'],
  [
    /(?<!\bis )\b(and|or|where|when|not)\s+\?\s*($|\)|\b(and|or|then|order|group|limit)\b)/i,
    'build the clause in code',
  ],
  [/\bAS [a-z_]+[A-Z]\w*/, 'use a lowercase alias'],
  [/\binsert into \w+ (values|select)\b/i, 'name the columns'],
  [/\bon conflict do update\b/i, 'name the key in ON CONFLICT (...)'],
];

const FUNCTIONS =
  /\b(ifnull|iif|instr|group_concat|total|typeof|strftime|julianday|unixepoch|datetime|randomblob|printf|changes)\s*\(/i;
const WORDS = /\b(glob|regexp|collate|pragma|sqlite_\w+)\b/i;

/** What in `sql` only SQLite accepts. Empty when it is portable. */
export function unportable(sql: string): string[] {
  const s = bare(sql).replace(/\bbetween (\S+) and /gi, 'between $1 to ');
  const found: string[] = [];
  for (const [re, fix] of RULES) {
    const m = re.exec(s);
    if (m) found.push(`${m[0].trim()}: ${fix}`);
  }
  for (const re of [FUNCTIONS, WORDS]) {
    const m = re.exec(s);
    if (m) found.push(`${m[0].trim()}: only SQLite has this`);
  }
  for (const args of calls(s, /\b(max|min)\s*\(/gi))
    if (commas(args).length > 1) found.push(`max/min(${args}): use CASE WHEN`);
  for (const m of s.matchAll(/\bexists\s*\(/gi)) {
    const before = s.slice(0, m.index);
    if (/(select|,)\s*(not\s+)?$/i.test(before)) found.push('EXISTS as a value: use CASE WHEN');
  }
  if (/(select|,)\s*[\w.]+\s+is\s+(not\s+)?null\s+as\b/i.test(s))
    found.push('comparison as a value: use CASE WHEN');
  return found;
}
