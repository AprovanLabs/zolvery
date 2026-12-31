// Close in Meaning's vocabulary, the neighbors of each secret word, and drafts
// of new secrets. Words come from the English Speller Database. Nearness blends
// ConceptNet Numberbatch (CC BY-SA 4.0) with GloVe (PDDL). Vectors load only
// when `loadWords` is called.
import { createReadStream, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { createGunzip, createInflateRaw } from 'node:zlib';
import {
  BASE,
  DIGITS,
  NEAR,
  pair,
  SHORTEST,
  stems,
  unpair,
} from '../../../games/close-in-meaning/codec';
import { type Puzzle, wordAt } from '../../../games/close-in-meaning/meaning';
import type { Random } from '../../../packages/kit/src/api';
import { CACHE, download, sourceLines } from '../sources';
import { type Fact, fact, grade } from './bank';
import { type Draft, sourcesOf } from './draft';

const NUMBERBATCH_PAGE = 'https://github.com/commonsense/conceptnet-numberbatch';
const ESDB = '92f7c7b7943e0f51d29a267cb5f402d5ed78f28b';
const GLOVE =
  'https://huggingface.co/stanfordnlp/glove/resolve/1db2080b2d94def6e5b0386a523102f9d8849e9d/glove.6B.zip';
const NUMBERBATCH =
  'https://conceptnet.s3.amazonaws.com/downloads/2019/numberbatch/numberbatch-en-19.08.txt.gz';
const VOCAB = 7500;
const DIM = 300;
/** Share of Numberbatch in the blend. */
const MIX = 0.65;
const LONGEST = 13;

/** The built-in secrets and the words kept in or out of the vocabulary. */
export function wordLists() {
  const secrets: string[] = [];
  const skip = new Set<string>();
  const keep = new Set<string>();
  let part = '';
  for (const line of sourceLines('close-in-meaning')) {
    if (line.startsWith('[')) part = line;
    else
      for (const w of line.split(/\s+/)) {
        if (part === '[skip]') skip.add(w);
        else if (part === '[keep]') keep.add(w);
        else secrets.push(w);
      }
  }
  return { secrets, skip, keep };
}

/** Candidate secrets from `facts/words.txt`, each with its group. */
export function candidates(): [word: string, group: string][] {
  const out: [string, string][] = [];
  let group = '';
  for (const line of sourceLines('facts/words')) {
    if (line.startsWith('[')) group = line.slice(1, -1);
    else for (const w of line.split(/\s+/)) out.push([w, group]);
  }
  return out;
}

async function vectors(stream: Readable, most: number, wanted: (w: string) => boolean) {
  const out = new Map<string, { v: Float32Array; rank: number }>();
  let rank = 0;
  for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
    if (rank++ > most) break;
    const sp = line.indexOf(' ');
    const w = line.slice(0, sp);
    if (!wanted(w)) continue;
    const v = Float32Array.from(line.slice(sp + 1).split(' '), Number);
    if (v.length === DIM) out.set(w, { v, rank });
  }
  stream.destroy();
  return out;
}

/** Fetches one member of the remote GloVe zip, compressed. */
async function gloveMember(name: string): Promise<string> {
  const file = resolve(CACHE, `${name}.deflate`);
  if (existsSync(file)) return file;
  const range = async (a: number, b: number) => {
    const res = await fetch(GLOVE, { headers: { range: `bytes=${a}-${b}` } });
    if (res.status !== 206) throw new Error(`GloVe: ${res.status}`);
    return {
      body: Buffer.from(await res.arrayBuffer()),
      total: Number(res.headers.get('content-range')!.split('/')[1]),
    };
  };
  const { total } = await range(0, 0);
  const tail = (await range(total - 65536, total - 1)).body;
  const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  let at = tail.readUInt32LE(end + 16) - (total - 65536);
  for (;;) {
    if (tail.readUInt32LE(at) !== 0x02014b50) throw new Error(`${name} is missing`);
    const len = tail.readUInt16LE(at + 28);
    if (tail.toString('latin1', at + 46, at + 46 + len) === name) break;
    at += 46 + len + tail.readUInt16LE(at + 30) + tail.readUInt16LE(at + 32);
  }
  const size = tail.readUInt32LE(at + 20);
  const off = tail.readUInt32LE(at + 42);
  const head = (await range(off, off + 29)).body;
  const start = off + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  console.log(`Downloading ${name}`);
  writeFileSync(file, (await range(start, start + size - 1)).body);
  return file;
}

const norm = (v: Float32Array) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
};

/** Whether one word is built from the other, as "baker" from "bake". */
export function kin(a: string, b: string) {
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  const root = s.endsWith('e') || s.endsWith('y') ? s.slice(0, -1) : s;
  if (s.length >= 4 && l.includes(root)) return true;
  if (s.length === 3 && l.startsWith(s)) return true;
  let k = 0;
  while (k < s.length && s[k] === l[k]) k++;
  return k >= 5;
}

/** The dictionary: lemmas with their size and parts of speech, and inflections. */
export async function dictionary(skip = wordLists().skip) {
  const esdb = readFileSync(
    await download(
      `https://raw.githubusercontent.com/en-wl/wordlist/${ESDB}/data/scowl-pre.txt`,
      'scowl-pre.txt',
    ),
    'utf8',
  );
  const lemmas = new Map<string, { size: number; pos: Set<string> }>();
  const forms = new Map<string, string[]>();
  const other = new Set<string>();
  const WORD = /^[a-z]+$/;
  for (const block of esdb.split('\n\n')) {
    let lemma = '';
    for (const raw of block.split('\n')) {
      const line = raw.replace(/ # .*$/, '');
      const m =
        /^(\d+)([^:]*): (?:([A-Z_][^ :]{0,2}(?: [A-Z_][^ :]{0,2})*): )?([^ <]+) <([a-z]*)(\/[^>]*)?>([^{:(]*)(?:\{[^}]*\})?([^:]*)(?:: (.*))?$/.exec(
          line,
        );
      if (!m) continue;
      const size = Number(m[1]);
      const [, , , spelling, word, pos, cls, n1, n2, rest] = m;
      if (spelling && !/(^| )[A_][.=]?( |$)/.test(spelling)) continue;
      if (word !== '-') lemma = word;
      if (!WORD.test(lemma)) continue;
      const notes = n1 + n2;
      const infl = (rest ?? '')
        .split(/[,|()]/)
        .map((f) => f.trim())
        .filter((f) => WORD.test(f));
      if (/vulgar|offensive/.test(notes)) {
        if (size <= 60) for (const w of [lemma, ...infl]) skip.add(w);
        continue;
      }
      if (size > 50) continue;
      if (['c', 'd', 'pn', 'pp', 's', 'i'].includes(pos) || /number|ordinal/.test(cls ?? '')) {
        if (size <= 40) other.add(lemma);
        continue;
      }
      if (!['n', 'v', 'aj', 'm', 'a'].includes(pos) || cls || notes.trim()) continue;
      if (word !== '-') {
        const l = lemmas.get(lemma) ?? { size, pos: new Set<string>() };
        l.size = Math.min(l.size, size);
        l.pos.add(pos);
        lemmas.set(lemma, l);
      }
      if (pos !== 'aj')
        for (const f of infl) {
          const had = forms.get(f) ?? [];
          if (!had.includes(lemma)) had.push(lemma);
          forms.set(f, had);
        }
    }
  }
  return { lemmas, forms, other, skip };
}

/** Loads the dictionary and vectors, and builds the vocabulary around the built-in secrets. */
export async function loadWords() {
  const { secrets, skip, keep } = wordLists();
  const { lemmas, forms, other } = await dictionary(skip);

  const wanted = (w: string) =>
    w.length >= SHORTEST &&
    w.length <= LONGEST &&
    !skip.has(w) &&
    !other.has(w) &&
    ((lemmas.get(w)?.size ?? 99) <= 40 || (secrets.includes(w) && lemmas.has(w)));

  const glove = await vectors(
    createReadStream(await gloveMember('glove.6B.300d.txt')).pipe(createInflateRaw()),
    120_000,
    wanted,
  );
  const batch = await vectors(
    createReadStream(await download(NUMBERBATCH, 'numberbatch-en-19.08.txt.gz')).pipe(
      createGunzip(),
    ),
    Infinity,
    wanted,
  );

  const chosen = new Set(secrets);
  const lost = secrets.filter((w) => !glove.has(w) || !batch.has(w));
  if (lost.length) throw new Error(`No vector for ${lost.join(' ')}`);
  if (chosen.size !== secrets.length) throw new Error('A secret word repeats');

  /** An inflection listed as a word of its own, such as "played" or "running". */
  const folded = (w: string) => {
    if (chosen.has(w) || keep.has(w)) return false;
    const base = forms.get(w)?.find((b) => b !== w && wanted(b));
    if (!base) return false;
    return true;
  };
  const ranked = [...glove.keys()].filter((w) => batch.has(w) && !folded(w));
  const vocab = [...new Set([...secrets, ...ranked])].slice(0, VOCAB);
  if (vocab.length > BASE * BASE) throw new Error('Vocabulary too large');
  vocab.sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
  const index = new Map(vocab.map((w, i) => [w, i]));

  // Inflections the suffix rules miss.
  const guess = (w: string) => stems(w).find((s) => index.has(s));
  const odd: string[] = [];
  for (const [f, bases] of [...forms].sort()) {
    if (index.has(f) || skip.has(f) || f.length > 16) continue;
    const base = bases.find((b) => index.has(b));
    if (!base) continue;
    const g = guess(f);
    if (g && bases.includes(g)) continue;
    odd.push(`${f}:${base}`);
  }

  const X = new Float32Array(vocab.length * DIM * 2);
  vocab.forEach((w, i) => {
    const a = norm(batch.get(w)!.v);
    const b = norm(glove.get(w)!.v);
    for (let k = 0; k < DIM; k++) {
      X[i * DIM * 2 + k] = a[k] * Math.sqrt(MIX);
      X[i * DIM * 2 + DIM + k] = b[k] * Math.sqrt(1 - MIX);
    }
  });
  const D = DIM * 2;
  function nearest(w: string): number[] {
    const i = index.get(w)!;
    const s = new Float32Array(vocab.length);
    for (let j = 0; j < vocab.length; j++) {
      let t = 0;
      for (let k = 0; k < D; k++) t += X[i * D + k] * X[j * D + k];
      s[j] = t;
    }
    s[i] = -9;
    return Array.from(s.keys())
      .sort((a, b) => s[b] - s[a] || a - b)
      .slice(0, -1);
  }

  return {
    secrets,
    vocab,
    index,
    /** Inflections the suffix rules miss, as `form:base`. */
    odd,
    /** Every other word's place in `vocab`, nearest first. */
    nearest,
    /** How common a word is in GloVe's text. Lower is more common. */
    rank: (w: string) => glove.get(w)!.rank,
    /** The vocabulary as the game's `words.txt` holds it. */
    packed: () => {
      let packed = '';
      for (let n = SHORTEST; n <= LONGEST; n++)
        packed += `${vocab.filter((w) => w.length === n).join('')}\n`;
      return packed;
    },
  };
}

/** Neighbors fit to give as hints, as [place in vocab, rank]. */
export const hintsFor = (
  w: string,
  near: number[],
  vocab: string[],
  unfit = (_: string) => false,
) =>
  near
    .slice(0, NEAR)
    .map((j, r) => [j, r])
    .filter(([j]) => !kin(w, vocab[j]) && !unfit(vocab[j]));

/** The puzzle the game reads for a secret and its neighbors. */
export function encode(w: string, near: number[], hints: number[][]): Puzzle {
  const far = new Array<string>(near.length + 1).fill(DIGITS[BASE - 1]);
  const rest = near.length - NEAR;
  near.forEach((j, r) => {
    far[j] = DIGITS[r < NEAR ? 0 : Math.min(BASE - 1, Math.floor(((r - NEAR) / rest) * BASE))];
  });
  return {
    word: w,
    near: near.slice(0, NEAR).map(pair).join(''),
    far: far.join(''),
    // Ranks fit to give as hints.
    hints: hints
      .filter((_, k) => k < 60 || k % 4 === 0)
      .map(([, r]) => pair(r))
      .join(''),
  };
}

/** How many neighbors two words share among their nearest 40. */
export const shared = (a: number[], b: Set<number>) =>
  a.slice(0, 40).filter((j) => b.has(j)).length;
export const topOf = (near: number[]) => new Set(near.slice(0, 40));

/** Shuffles items, then keeps similar ones apart. */
export function spread<T>(items: T[], near: (t: T) => number[], random: Random): T[] {
  const tops: Set<number>[] = [];
  const out: T[] = [];
  const left = random.shuffle(items);
  while (left.length) {
    let pick = left.findIndex((t) => tops.slice(-20).every((s) => shared(near(t), s) < 6));
    if (pick < 0) pick = 0;
    const [t] = left.splice(pick, 1);
    out.push(t);
    tops.push(topOf(near(t)));
  }
  return out;
}

/** The places in the vocabulary of a puzzle's nearest `n` neighbors. */
export const nearOf = (p: Puzzle, n = 40) =>
  Array.from({ length: Math.min(n, p.near.length / 2) }, (_, r) => unpair(p.near, r));

/** The puzzles the game ships, in rotation order. */
export function builtIn(): Puzzle[] {
  const dir = resolve('games/close-in-meaning/data/words');
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')));
}

/** A secret word as a fact, with its puzzle and the neighbors the game reveals. */
export const wordFact = (p: Puzzle, set: string, day: string, more: Record<string, number> = {}) =>
  fact({
    id: `word:${p.word}`,
    kind: 'word',
    subject: p.word,
    set,
    topic: 'Words',
    more: {
      near: nearOf(p, 12).map(wordAt).join(', '),
      ...more,
    },
    source: 'words',
    url: NUMBERBATCH_PAGE,
    checked: day,
    level: 2,
    text: { ...p },
  });

/** Sets levels by a score kept out of the facts, where higher is better known. */
export function gradeBy(facts: Fact[], score: (f: Fact, i: number) => number): Fact[] {
  for (const g of grade(facts.map((f, i) => ({ f, fame: score(f, i), level: 2 }))))
    g.f.level = g.level;
  return facts;
}

/** New secrets for review, with similar words kept apart. */
export function wordDrafts(facts: Fact[], random: Random): Draft[] {
  const words = facts.filter((f) => f.kind === 'word' && !f.used && f.text?.near);
  return spread(words, (f) => nearOf(f.text as Puzzle), random).map((f) => {
    const { word, near, far, hints } = f.text!;
    return {
      id: f.id,
      content: { word, near, far, hints },
      ask: 'Secret word',
      answer: word,
      detail: `Nearest words: ${
        f.more?.near ??
        nearOf(f.text as Puzzle, 12)
          .map(wordAt)
          .join(', ')
      }`,
      group: f.set,
      level: f.level,
      sources: sourcesOf(f),
    };
  });
}
