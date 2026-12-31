// Prompts, forgiving matching, and scoring for Past the Obvious.

export const ROUNDS = 5;
export const FULL = 100;
export const LEAST = 10;
/** Misses allowed on the first answer and on the bolder one. */
export const TRIES = [3, 2];
export const LONGEST = 60;

export interface Prompt {
  ask: string;
  /** What counts, in a few words. */
  scope: string;
  topic: string;
  /** Most familiar first. Each is "Name|alias|alias". */
  answers: string[];
  /** Borderline answers that are accepted for a middling score. */
  also?: string[];
  /** Names from the wider list that don't fit, so a near miss isn't taken for another. */
  others?: string;
  /** Words players may add around an answer, such as "county". */
  strip?: string;
}

export const nameOf = (entry: string) => {
  const i = entry.indexOf('|');
  return i < 0 ? entry : entry.slice(0, i);
};

/** Rarer answers score more, by their place in the list. */
export function points(rank: number, count: number): number {
  if (rank >= count) return 50;
  const share = count > 1 ? rank / (count - 1) : 1;
  // The last tenth all earn full marks, so nobody needs the single rarest.
  return Math.round(LEAST + (FULL - LEAST) * Math.min(1, share / 0.9));
}

export function tier(p: number): string {
  if (p >= 90) return 'Hidden gem';
  if (p >= 70) return 'Uncommon';
  if (p >= 45) return 'Thoughtful';
  if (p >= 25) return 'Familiar';
  return 'Obvious';
}

const FOLD: Record<string, string> = {
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ı: 'i',
  ð: 'd',
  þ: 'th',
};
const SAME: Record<string, string> = {
  saint: 'st',
  sainte: 'st',
  ste: 'st',
  mount: 'mt',
  mountain: 'mt',
  fort: 'ft',
  v: '5',
  x: '10',
  xi: '11',
  xv: '15',
  ii: '2',
  iii: '3',
  iv: '4',
  vi: '6',
  vii: '7',
  viii: '8',
  ix: '9',
  xii: '12',
  xiii: '13',
  xiv: '14',
  xvi: '16',
};

const ORDINAL = 'first second third fourth fifth sixth seventh eighth'.split(' ');

/** Lowercase words without accents or punctuation. */
export function plain(s: string): string {
  let t = s.toLowerCase();
  if (/[^ -~]/.test(t)) {
    t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    t = t.replace(/[øłđßæœıðþ]/g, (c) => FOLD[c]).replace(/[‘’]/g, "'");
  }
  t = t
    .replace(/&/g, ' and ')
    .replace(/['.]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  t = t.replace(
    / the (first|second|third|fourth|fifth|sixth|seventh|eighth)$/,
    (_, o) => ` ${ORDINAL.indexOf(o) + 1}`,
  );
  t = t.replace(/ (\d)(st|nd|rd|th)$/, ' $1');
  const words = t.split(' ');
  if (words.length > 1 && words[0] === 'the') words.shift();
  return words
    .map((w, i) => {
      if (!Object.hasOwn(SAME, w)) return w;
      // Numerals only count after a name, as in Henry V.
      return i === 0 && /^\d/.test(SAME[w]) ? w : SAME[w];
    })
    .join(' ');
}

const squash = (s: string) => s.replace(/ /g, '');

/** Edits between two words, counting a swap of neighbors as one. Stops early past `max`. */
export function edits(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let low = i;
    for (let j = 1; j <= b.length; j++) {
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        d = Math.min(d, before[j - 2] + 1);
      row.push(d);
      if (d < low) low = d;
    }
    if (low > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length];
}

const slack = (n: number) => (n < 4 ? 0 : n < 7 ? 1 : n < 12 ? 2 : 3);

/** Spellings that sound alike, folded together. */
const sound = (s: string) =>
  s
    .replace(/ph/g, 'f')
    .replace(/ck|q|c(?=[aoult])/g, 'k')
    .replace(/z/g, 's')
    .replace(/y/g, 'i')
    .replace(/(.)\1+/g, '$1');

const singular = (s: string) =>
  s.length > 4 && s.endsWith('ies')
    ? `${s.slice(0, -3)}y`
    : s.length > 4 && /(ch|sh|x|ss|o)es$/.test(s)
      ? s.slice(0, -2)
      : s.length > 3 && s.endsWith('s') && !s.endsWith('ss')
        ? s.slice(0, -1)
        : s;

export type Found =
  { kind: 'hit'; rank: number } | { kind: 'other'; name: string } | { kind: 'miss' };

interface Key {
  key: string;
  /** Index of the answer, or -1 for a name that doesn't fit. */
  rank: number;
  name: string;
}

function keysOf(p: Prompt): Key[] {
  const out: Key[] = [];
  p.answers.forEach((e, rank) => {
    const [name, ...more] = e.split('|');
    out.push({ key: squash(plain(name)), rank, name });
    for (const m of more) out.push({ key: squash(m), rank, name });
  });
  p.also?.forEach((e, i) => {
    const [name, ...more] = e.split('|');
    const rank = p.answers.length + i;
    out.push({ key: squash(plain(name)), rank, name });
    for (const m of more) out.push({ key: squash(m), rank, name });
  });
  if (p.others)
    for (const o of p.others.split('|')) {
      const [name, ...more] = o.split('=');
      out.push({ key: squash(plain(name)), rank: -1, name });
      for (const m of more) out.push({ key: squash(m), rank: -1, name });
    }
  return out;
}

const found = (k: Key): Found =>
  k.rank < 0 ? { kind: 'other', name: k.name } : { kind: 'hit', rank: k.rank };

const digits = (s: string) => s.replace(/\D/g, '');

/** Finds the answer meant. Answers come before other names, and familiar ones first. */
export function find(p: Prompt, typed: string): Found {
  const words = plain(typed);
  let want = squash(words);
  if (!want) return { kind: 'miss' };
  const keys = keysOf(p);
  const exact = keys.find((k) => k.key === want);
  if (exact) return found(exact);
  if (p.strip) {
    const drop = p.strip.split(' ');
    const w = words.split(' ');
    while (w.length > 1 && drop.includes(w[0])) w.shift();
    while (w.length > 1 && drop.includes(w[w.length - 1])) w.pop();
    want = w.join('');
    const bare = keys.find((k) => k.key === want);
    if (bare) return found(bare);
  }

  const one = singular(want);
  const plural = keys.find(
    (k) => k.key === one || singular(k.key) === want || singular(k.key) === one,
  );
  if (plural) return found(plural);

  const max = slack(want.length);
  const heard = sound(want);
  const nums = digits(want);
  let best: Key | null = null;
  let least = Infinity;
  for (const k of keys) {
    if (Math.abs(k.key.length - want.length) > Math.max(max, 2)) continue;
    if (nums !== digits(k.key) && (nums || digits(k.key))) continue;
    const room = Math.min(max, slack(k.key.length));
    let d = sound(k.key) === heard && want.length >= 4 ? 0.5 : Infinity;
    if (room > 0 && d > 1) {
      const e = edits(want, k.key, room);
      if (e <= room) d = e;
    }
    if (d < least) {
      least = d;
      best = k;
    }
  }
  return best ? found(best) : { kind: 'miss' };
}

const text = (v: unknown, max: number) => typeof v === 'string' && v.length > 0 && v.length <= max;

export function readPrompts(v: unknown): Prompt[] {
  if (!Array.isArray(v) || v.length !== ROUNDS) throw new Error(`Give ${ROUNDS} prompts`);
  return v.map((p) => {
    if (
      !p ||
      !text(p.ask, 120) ||
      !text(p.scope, 120) ||
      !text(p.topic, 30) ||
      !Array.isArray(p.answers) ||
      p.answers.length < 4 ||
      p.answers.length > 400 ||
      !p.answers.every((a: unknown) => text(a, 600)) ||
      (p.also !== undefined &&
        !(Array.isArray(p.also) && p.also.every((a: unknown) => text(a, 600)))) ||
      (p.others !== undefined && !text(p.others, 20000)) ||
      (p.strip !== undefined && !text(p.strip, 100))
    )
      throw new Error('A prompt needs ask, scope, topic, and at least 4 answers');
    return p as Prompt;
  });
}
